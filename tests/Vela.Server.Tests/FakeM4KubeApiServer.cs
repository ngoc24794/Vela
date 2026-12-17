using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using YamlDotNet.Core;
using YamlDotNet.RepresentationModel;

namespace Vela.Server.Tests;

public sealed class FakeM4KubeApiServer : IAsyncDisposable
{
    public sealed record RecordedRequest(
        string Method,
        string Path,
        string QueryString,
        string? ContentType,
        string? ImpersonateUser,
        IReadOnlyList<string> ImpersonateGroups,
        string Body);

    private readonly WebApplication _app;
    public ConcurrentQueue<RecordedRequest> Requests { get; } = new();
    public string BaseUrl { get; private set; }
    public string KubeconfigPath { get; }

    public int DeploymentReplicas { get; set; } = 2;
    public string DeploymentResourceVersion { get; set; } = "100";
    public long DeploymentGeneration { get; set; } = 2;
    public Dictionary<string, string> DeploymentLabels { get; } = new() { ["app"] = "api", ["remove-me"] = "yes" };
    public Dictionary<string, string> DeploymentEnv { get; } = new() { ["A"] = "1", ["B"] = "2" };
    public List<int> DeploymentContainerPorts { get; } = new() { 80, 9090 };
    public string ServiceResourceVersion { get; set; } = "400";
    public string ServiceClusterIp { get; } = "10.96.0.10";
    public List<(string Name, int Port, int TargetPort, string Protocol)> ServicePorts { get; } = new() { ("http", 80, 80, "TCP") };
    public string ConfigMapResourceVersion { get; set; } = "200";
    public bool ConfigMapImmutable { get; set; }
    public Dictionary<string, string> ConfigMapData { get; } = new() { ["LOG_LEVEL"] = "info", ["DROP_KEY"] = "old" };

    public string SecretResourceVersion { get; set; } = "300";
    public bool SecretImmutable { get; set; }
    public string SecretType { get; set; } = "Opaque";
    public Dictionary<string, string> SecretLabels { get; } = new() { ["app"] = "db" };
    public Dictionary<string, string> SecretAnnotations { get; } = new() { ["owner"] = "platform" };
    public Dictionary<string, string> SecretDataB64 { get; set; } = new()
    {
        ["API_KEY"] = Convert.ToBase64String(Encoding.UTF8.GetBytes("SYNTHETIC_TOP_SECRET_VALUE_XYZ_987"))
    };

    public bool CertManagerInstalled { get; set; } = true;
    public string? LastSavedIngressBody { get; set; }
    public string? CustomIngressJson { get; set; }
    public int CertificateMutationCount { get; set; }

    private FakeM4KubeApiServer(WebApplication app, string baseUrl, string kubeconfigPath)
    {
        _app = app;
        BaseUrl = baseUrl;
        KubeconfigPath = kubeconfigPath;
    }

    public static async Task<FakeM4KubeApiServer> StartAsync()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var app = builder.Build();

        var tempFile = Path.Combine(Path.GetTempPath(), $"vela-m4-kube-{Guid.NewGuid():N}.yaml");
        var instance = new FakeM4KubeApiServer(app, string.Empty, tempFile);

        app.Map("/{**catchAll}", async context =>
        {
            var req = context.Request;
            using var reader = new StreamReader(req.Body, Encoding.UTF8);
            var body = await reader.ReadToEndAsync();
            var impUser = req.Headers["Impersonate-User"].FirstOrDefault();
            var impGroups = req.Headers["Impersonate-Group"].OfType<string>().ToArray();

            instance.Requests.Enqueue(new RecordedRequest(
                req.Method,
                req.Path.Value ?? "/",
                req.QueryString.Value ?? string.Empty,
                req.ContentType,
                impUser,
                impGroups,
                body));

            var path = req.Path.Value ?? "/";

            // RBAC 403 for restricted user
            if (string.Equals(impUser, "vela:restricted", StringComparison.Ordinal))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Status", apiVersion = "v1", status = "Failure",
                    message = "forbidden", reason = "Forbidden", code = 403
                }));
                return;
            }

            if (path.EndsWith("/deployments/missing", StringComparison.Ordinal))
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Status", apiVersion = "v1", status = "Failure",
                    message = "not found", reason = "NotFound", code = 404
                }));
                return;
            }

            // Deployment scale GET / PATCH
            if (path == "/apis/apps/v1/namespaces/prod/deployments/api/scale")
            {
                if (req.Method == "PATCH")
                {
                    using var doc = JsonDocument.Parse(body);
                    if (doc.RootElement.TryGetProperty("spec", out var sp) &&
                        sp.TryGetProperty("replicas", out var rep))
                    {
                        instance.DeploymentReplicas = rep.GetInt32();
                        instance.DeploymentResourceVersion = "101";
                    }
                }
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Scale", apiVersion = "autoscaling/v1",
                    metadata = new { name = "api", @namespace = "prod", resourceVersion = instance.DeploymentResourceVersion },
                    spec = new { replicas = instance.DeploymentReplicas }
                }));
                return;
            }

            // Deployment GET / PUT / PATCH (restart, rollback, replace)
            if (path == "/apis/apps/v1/namespaces/prod/deployments/api")
            {
                if (req.Method == "PUT")
                {
                    var (errStatus, errMsg) = ValidatePutJsonPayload(body, instance.DeploymentResourceVersion);
                    if (errStatus is not null)
                    {
                        context.Response.StatusCode = errStatus.Value;
                        context.Response.ContentType = "application/json";
                        await context.Response.WriteAsync(JsonSerializer.Serialize(new
                        {
                            kind = "Status", apiVersion = "v1", status = "Failure",
                            reason = errStatus.Value == 409 ? "Conflict" : "Invalid",
                            message = errMsg,
                            code = errStatus.Value
                        }));
                        return;
                    }

                    if (req.Query["dryRun"] != "All")
                    {
                        using var doc = JsonDocument.Parse(body);
                        var rootEl = doc.RootElement;
                        if (rootEl.TryGetProperty("metadata", out var metaEl) &&
                            metaEl.TryGetProperty("labels", out var labelsEl) &&
                            labelsEl.ValueKind == JsonValueKind.Object)
                        {
                            instance.DeploymentLabels.Clear();
                            foreach (var p in labelsEl.EnumerateObject())
                            {
                                instance.DeploymentLabels[p.Name] = p.Value.GetString() ?? string.Empty;
                            }
                        }

                        if (rootEl.TryGetProperty("spec", out var specEl))
                        {
                            if (specEl.TryGetProperty("replicas", out var repEl) && repEl.ValueKind == JsonValueKind.Number)
                            {
                                instance.DeploymentReplicas = repEl.GetInt32();
                            }

                            if (specEl.TryGetProperty("template", out var tplEl) &&
                                tplEl.TryGetProperty("spec", out var podSpecEl) &&
                                podSpecEl.TryGetProperty("containers", out var containersEl) &&
                                containersEl.ValueKind == JsonValueKind.Array &&
                                containersEl.GetArrayLength() > 0)
                            {
                                var c0 = containersEl[0];
                                if (c0.TryGetProperty("env", out var envEl) && envEl.ValueKind == JsonValueKind.Array)
                                {
                                    instance.DeploymentEnv.Clear();
                                    foreach (var ev in envEl.EnumerateArray())
                                    {
                                        var k = ev.GetProperty("name").GetString()!;
                                        var v = ev.TryGetProperty("value", out var vv) ? vv.GetString() ?? "" : "";
                                        instance.DeploymentEnv[k] = v;
                                    }
                                }
                                if (c0.TryGetProperty("ports", out var portsEl) && portsEl.ValueKind == JsonValueKind.Array)
                                {
                                    instance.DeploymentContainerPorts.Clear();
                                    foreach (var pt in portsEl.EnumerateArray())
                                    {
                                        instance.DeploymentContainerPorts.Add(pt.GetProperty("containerPort").GetInt32());
                                    }
                                }
                            }
                        }
                        instance.DeploymentResourceVersion = "102";
                    }
                }
                else if (req.Method == "PATCH")
                {
                    if (req.Query["dryRun"] != "All")
                    {
                        instance.DeploymentResourceVersion = "102";
                    }
                }
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Deployment", apiVersion = "apps/v1",
                    metadata = new
                    {
                        name = "api",
                        @namespace = "prod",
                        uid = "dep-uid-1",
                        creationTimestamp = "2026-11-20T09:00:00Z",
                        resourceVersion = instance.DeploymentResourceVersion,
                        generation = instance.DeploymentGeneration,
                        labels = instance.DeploymentLabels,
                        annotations = new Dictionary<string, string> { ["deployment.kubernetes.io/revision"] = "2" }
                    },
                    spec = new
                    {
                        replicas = instance.DeploymentReplicas,
                        template = new
                        {
                            metadata = new { labels = new Dictionary<string, string> { ["app"] = "api" } },
                            spec = new
                            {
                                containers = new[]
                                {
                                    new
                                    {
                                        name = "api",
                                        image = "nginx:1.27",
                                        env = instance.DeploymentEnv.Select(kv => new { name = kv.Key, value = kv.Value }).ToArray(),
                                        ports = instance.DeploymentContainerPorts.Select(p => new { containerPort = p }).ToArray()
                                    }
                                }
                            }
                        }
                    },
                    status = new
                    {
                        replicas = instance.DeploymentReplicas,
                        updatedReplicas = instance.DeploymentReplicas,
                        availableReplicas = instance.DeploymentReplicas
                    }
                }));
                return;
            }

            // Service GET / PUT
            if (path == "/api/v1/namespaces/prod/services/api")
            {
                if (req.Method == "PUT")
                {
                    var (errStatus, errMsg) = ValidatePutJsonPayload(body, instance.ServiceResourceVersion);
                    if (errStatus is not null)
                    {
                        context.Response.StatusCode = errStatus.Value;
                        context.Response.ContentType = "application/json";
                        await context.Response.WriteAsync(JsonSerializer.Serialize(new
                        {
                            kind = "Status", apiVersion = "v1", status = "Failure",
                            reason = errStatus.Value == 409 ? "Conflict" : "Invalid",
                            message = errMsg,
                            code = errStatus.Value
                        }));
                        return;
                    }

                    using var doc = JsonDocument.Parse(body);
                    var specEl = doc.RootElement.GetProperty("spec");
                    var submittedClusterIp = specEl.TryGetProperty("clusterIP", out var cipEl) ? cipEl.GetString() : null;
                    if (!string.Equals(submittedClusterIp, instance.ServiceClusterIp, StringComparison.Ordinal))
                    {
                        context.Response.StatusCode = StatusCodes.Status422UnprocessableEntity;
                        context.Response.ContentType = "application/json";
                        await context.Response.WriteAsync(JsonSerializer.Serialize(new
                        {
                            kind = "Status", apiVersion = "v1", status = "Failure",
                            reason = "Invalid",
                            message = "spec.clusterIP: Invalid value: field is immutable",
                            code = 422
                        }));
                        return;
                    }

                    if (specEl.TryGetProperty("ports", out var portsEl) && portsEl.ValueKind == JsonValueKind.Array)
                    {
                        var nextPorts = new List<(string Name, int Port, int TargetPort, string Protocol)>();
                        var seenNames = new HashSet<string>(StringComparer.Ordinal);
                        foreach (var p in portsEl.EnumerateArray())
                        {
                            var pName = p.TryGetProperty("name", out var pn) ? pn.GetString() ?? "" : "";
                            if (!string.IsNullOrEmpty(pName) && !seenNames.Add(pName))
                            {
                                context.Response.StatusCode = StatusCodes.Status422UnprocessableEntity;
                                context.Response.ContentType = "application/json";
                                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                                {
                                    kind = "Status", apiVersion = "v1", status = "Failure",
                                    reason = "Invalid",
                                    message = "spec.ports[1].name: Duplicate value",
                                    code = 422
                                }));
                                return;
                            }
                            var portVal = p.GetProperty("port").GetInt32();
                            var tpVal = p.TryGetProperty("targetPort", out var tp) && tp.ValueKind == JsonValueKind.Number ? tp.GetInt32() : portVal;
                            var proto = p.TryGetProperty("protocol", out var pr) ? pr.GetString() ?? "TCP" : "TCP";
                            nextPorts.Add((pName, portVal, tpVal, proto));
                        }

                        if (req.Query["dryRun"] != "All")
                        {
                            instance.ServicePorts.Clear();
                            instance.ServicePorts.AddRange(nextPorts);
                            instance.ServiceResourceVersion = "401";
                        }
                    }
                }

                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Service", apiVersion = "v1",
                    metadata = new
                    {
                        name = "api", @namespace = "prod", uid = "svc-uid-1",
                        creationTimestamp = "2026-11-20T09:00:00Z",
                        resourceVersion = instance.ServiceResourceVersion
                    },
                    spec = new
                    {
                        type = "ClusterIP",
                        clusterIP = instance.ServiceClusterIp,
                        clusterIPs = new[] { instance.ServiceClusterIp },
                        ports = instance.ServicePorts.Select(p => new { name = p.Name, port = p.Port, targetPort = p.TargetPort, protocol = p.Protocol }).ToArray()
                    }
                }));
                return;
            }

            // ReplicaSets for rollback
            if (path == "/apis/apps/v1/namespaces/prod/replicasets")
            {
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "ReplicaSetList", apiVersion = "apps/v1",
                    items = new object[]
                    {
                        new
                        {
                            metadata = new
                            {
                                name = "api-rs-1", @namespace = "prod",
                                ownerReferences = new[] { new { kind = "Deployment", name = "api", uid = "dep-uid-1" } },
                                annotations = new Dictionary<string, string> { ["deployment.kubernetes.io/revision"] = "1" }
                            },
                            spec = new
                            {
                                replicas = 2,
                                template = new
                                {
                                    metadata = new { labels = new Dictionary<string, string> { ["app"] = "api", ["pod-template-hash"] = "abc123" } },
                                    spec = new { containers = new[] { new { name = "api", image = "nginx:1.25" } } }
                                }
                            }
                        },
                        new
                        {
                            metadata = new
                            {
                                name = "api-rs-2", @namespace = "prod",
                                ownerReferences = new[] { new { kind = "Deployment", name = "api", uid = "dep-uid-1" } },
                                annotations = new Dictionary<string, string> { ["deployment.kubernetes.io/revision"] = "2" }
                            },
                            spec = new
                            {
                                replicas = 2,
                                template = new
                                {
                                    metadata = new { labels = new Dictionary<string, string> { ["app"] = "api", ["pod-template-hash"] = "def456" } },
                                    spec = new { containers = new[] { new { name = "api", image = "nginx:1.27" } } }
                                }
                            }
                        }
                    }
                }));
                return;
            }

            // ConfigMaps
            if (path == "/api/v1/namespaces/prod/configmaps")
            {
                context.Response.ContentType = "application/json";
                if (req.Method == "POST")
                {
                    context.Response.StatusCode = 201;
                    await context.Response.WriteAsync(body);
                    return;
                }
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "ConfigMapList", apiVersion = "v1",
                    metadata = new { resourceVersion = "200" },
                    items = new[]
                    {
                        new
                        {
                            kind = "ConfigMap", apiVersion = "v1",
                            metadata = new { name = "app-cfg", @namespace = "prod", resourceVersion = instance.ConfigMapResourceVersion },
                            immutable = instance.ConfigMapImmutable,
                            data = instance.ConfigMapData
                        }
                    }
                }));
                return;
            }

            if (path == "/api/v1/namespaces/prod/configmaps/app-cfg")
            {
                context.Response.ContentType = "application/json";
                if (req.Method == "DELETE")
                {
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new { kind = "Status", status = "Success" }));
                    return;
                }
                if (req.Method == "PUT")
                {
                    var (errStatus, errMsg) = ValidatePutJsonPayload(body, instance.ConfigMapResourceVersion);
                    if (errStatus is not null)
                    {
                        context.Response.StatusCode = errStatus.Value;
                        await context.Response.WriteAsync(JsonSerializer.Serialize(new
                        {
                            kind = "Status", apiVersion = "v1", status = "Failure",
                            reason = errStatus.Value == 409 ? "Conflict" : "Invalid",
                            message = errMsg, code = errStatus.Value
                        }));
                        return;
                    }

                    if (req.Query["dryRun"] != "All")
                    {
                        using var doc = JsonDocument.Parse(body);
                        if (doc.RootElement.TryGetProperty("data", out var dataEl) && dataEl.ValueKind == JsonValueKind.Object)
                        {
                            instance.ConfigMapData.Clear();
                            foreach (var p in dataEl.EnumerateObject())
                            {
                                instance.ConfigMapData[p.Name] = p.Value.GetString() ?? string.Empty;
                            }
                        }
                        instance.ConfigMapResourceVersion = "201";
                    }
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new
                    {
                        kind = "ConfigMap", apiVersion = "v1",
                        metadata = new { name = "app-cfg", @namespace = "prod", resourceVersion = instance.ConfigMapResourceVersion },
                        immutable = instance.ConfigMapImmutable,
                        data = instance.ConfigMapData
                    }));
                    return;
                }
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "ConfigMap", apiVersion = "v1",
                    metadata = new { name = "app-cfg", @namespace = "prod", resourceVersion = instance.ConfigMapResourceVersion },
                    immutable = instance.ConfigMapImmutable,
                    data = instance.ConfigMapData
                }));
                return;
            }

            // Secrets
            if (path == "/api/v1/namespaces/prod/secrets")
            {
                context.Response.ContentType = "application/json";
                if (req.Method == "POST")
                {
                    context.Response.StatusCode = 201;
                    await context.Response.WriteAsync(body);
                    return;
                }
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "SecretList", apiVersion = "v1",
                    metadata = new { resourceVersion = "300" },
                    items = new[]
                    {
                        new
                        {
                            kind = "Secret", apiVersion = "v1",
                            metadata = new { name = "db-secret", @namespace = "prod", resourceVersion = instance.SecretResourceVersion },
                            type = instance.SecretType,
                            immutable = instance.SecretImmutable,
                            data = instance.SecretDataB64
                        }
                    }
                }));
                return;
            }

            if (path == "/api/v1/namespaces/prod/secrets/db-secret")
            {
                context.Response.ContentType = "application/json";
                if (req.Method == "DELETE")
                {
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new { kind = "Status", status = "Success" }));
                    return;
                }
                if (req.Method == "PUT")
                {
                    instance.SecretResourceVersion = "301";
                    await context.Response.WriteAsync(body);
                    return;
                }
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Secret", apiVersion = "v1",
                    metadata = new
                    {
                        name = "db-secret",
                        @namespace = "prod",
                        resourceVersion = instance.SecretResourceVersion,
                        labels = instance.SecretLabels,
                        annotations = instance.SecretAnnotations
                    },
                    type = instance.SecretType,
                    immutable = instance.SecretImmutable,
                    data = instance.SecretDataB64
                }));
                return;
            }

            // cert-manager.io/v1 & acme.cert-manager.io/v1
            if (path.StartsWith("/apis/cert-manager.io/v1/", StringComparison.Ordinal) ||
                path.StartsWith("/apis/acme.cert-manager.io/v1/", StringComparison.Ordinal))
            {
                context.Response.ContentType = "application/json";
                if (!instance.CertManagerInstalled)
                {
                    context.Response.StatusCode = StatusCodes.Status404NotFound;
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new
                    {
                        kind = "Status", apiVersion = "v1", status = "Failure", reason = "NotFound", code = 404
                    }));
                    return;
                }

                if (path == "/apis/cert-manager.io/v1/clusterissuers")
                {
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new
                    {
                        apiVersion = "cert-manager.io/v1",
                        kind = "ClusterIssuerList",
                        items = new[]
                        {
                            new
                            {
                                metadata = new { name = "letsencrypt-prod" },
                                status = new
                                {
                                    conditions = new[] { new { type = "Ready", status = "True", message = "ACME account registered" } }
                                }
                            }
                        }
                    }));
                    return;
                }

                if (path == "/apis/cert-manager.io/v1/namespaces/prod/issuers")
                {
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new
                    {
                        apiVersion = "cert-manager.io/v1",
                        kind = "IssuerList",
                        items = new[]
                        {
                            new
                            {
                                metadata = new { name = "prod-issuer", @namespace = "prod" },
                                status = new
                                {
                                    conditions = new[] { new { type = "Ready", status = "True", message = "Ready" } }
                                }
                            }
                        }
                    }));
                    return;
                }

                if (path is "/apis/cert-manager.io/v1/certificates" or "/apis/cert-manager.io/v1/namespaces/prod/certificates")
                {
                    if (req.Method == "POST")
                    {
                        instance.CertificateMutationCount++;
                        context.Response.StatusCode = StatusCodes.Status201Created;
                        await context.Response.WriteAsync(body);
                        return;
                    }

                    await context.Response.WriteAsync(JsonSerializer.Serialize(new
                    {
                        apiVersion = "cert-manager.io/v1",
                        kind = "CertificateList",
                        items = new[]
                        {
                            new
                            {
                                metadata = new { name = "api-cert", @namespace = "prod", resourceVersion = "10" },
                                spec = new
                                {
                                    secretName = "api-tls",
                                    dnsNames = new[] { "api.vela.test" },
                                    issuerRef = new { name = "letsencrypt-prod", kind = "ClusterIssuer" }
                                },
                                status = new
                                {
                                    notAfter = "2027-02-01T00:00:00Z",
                                    renewalTime = "2027-01-01T00:00:00Z",
                                    conditions = new[] { new { type = "Ready", status = "False", message = "Issuing certificate" } }
                                }
                            }
                        }
                    }));
                    return;
                }

                if (path.StartsWith("/apis/cert-manager.io/v1/namespaces/prod/certificates/", StringComparison.Ordinal))
                {
                    if (req.Method == "PUT")
                    {
                        instance.CertificateMutationCount++;
                        await context.Response.WriteAsync(body);
                        return;
                    }

                    context.Response.StatusCode = StatusCodes.Status404NotFound;
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new { kind = "Status", reason = "NotFound", code = 404 }));
                    return;
                }

                if (path is "/apis/acme.cert-manager.io/v1/challenges" or "/apis/acme.cert-manager.io/v1/namespaces/prod/challenges")
                {
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new
                    {
                        apiVersion = "acme.cert-manager.io/v1",
                        kind = "ChallengeList",
                        items = new[]
                        {
                            new
                            {
                                metadata = new { name = "ch-1", @namespace = "prod" },
                                spec = new { dnsName = "api.vela.test" },
                                status = new { state = "pending", reason = "Waiting for HTTP-01 challenge propagation" }
                            }
                        }
                    }));
                    return;
                }
            }

            if (path == "/apis/networking.k8s.io/v1/namespaces/prod/ingresses/api-ing")
            {
                context.Response.ContentType = "application/json";
                if (req.Method == "PUT")
                {
                    instance.LastSavedIngressBody = body;
                    await context.Response.WriteAsync(body);
                    return;
                }

                if (!string.IsNullOrEmpty(instance.CustomIngressJson))
                {
                    await context.Response.WriteAsync(instance.CustomIngressJson);
                    return;
                }

                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    apiVersion = "networking.k8s.io/v1",
                    kind = "Ingress",
                    metadata = new { name = "api-ing", @namespace = "prod", resourceVersion = "61" },
                    spec = new
                    {
                        ingressClassName = "nginx",
                        rules = new[] { new { host = "api.vela.test" } }
                    }
                }));
                return;
            }

            // Pod DELETE
            if (path == "/api/v1/namespaces/prod/pods/api-1" && req.Method == "DELETE")
            {
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Pod", apiVersion = "v1",
                    metadata = new { name = "api-1", @namespace = "prod" }
                }));
                return;
            }

            context.Response.StatusCode = StatusCodes.Status404NotFound;
        });

        await app.StartAsync();
        var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses;
        var baseUrl = addresses.First().TrimEnd('/');

        var kubeconfig = $"""
apiVersion: v1
kind: Config
clusters:
- cluster:
    server: {baseUrl}
  name: fake
contexts:
- context:
    cluster: fake
    user: fake
  name: fake
current-context: fake
users:
- name: fake
  user:
    token: fake-sa-token
""";
        await File.WriteAllTextAsync(tempFile, kubeconfig);
        instance.BaseUrl = baseUrl;
        return instance;
    }

    private static (int? StatusCode, string? Message) ValidatePutJsonPayload(string body, string expectedRv)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                return (500, "PUT body must be a JSON object.");
            }
            if (!root.TryGetProperty("apiVersion", out _) || !root.TryGetProperty("kind", out _))
            {
                return (500, "PUT body missing apiVersion or kind.");
            }
            if (root.TryGetProperty("status", out _))
            {
                return (500, "PUT body must not include status.");
            }
            if (!root.TryGetProperty("metadata", out var meta) || meta.ValueKind != JsonValueKind.Object)
            {
                return (500, "PUT body missing metadata.");
            }
            if (meta.TryGetProperty("resourceVersion", out var rvEl))
            {
                if (rvEl.ValueKind != JsonValueKind.String)
                {
                    return (500, "json: cannot unmarshal number into Go struct field ObjectMeta.metadata.resourceVersion of type string");
                }
                if (!string.Equals(rvEl.GetString(), expectedRv, StringComparison.Ordinal))
                {
                    return (409, "Operation cannot be fulfilled: the object has been modified");
                }
            }
            if (meta.TryGetProperty("creationTimestamp", out var ctEl) && ctEl.ValueKind == JsonValueKind.Null)
            {
                return (500, "metadata.creationTimestamp must not be null.");
            }
            return (null, null);
        }
        catch (Exception ex)
        {
            return (500, $"Invalid JSON: {ex.Message}");
        }
    }

    public async ValueTask DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
        if (File.Exists(KubeconfigPath))
        {
            File.Delete(KubeconfigPath);
        }
    }
}
