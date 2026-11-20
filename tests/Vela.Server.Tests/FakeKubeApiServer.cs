using System.Collections.Concurrent;
using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace Vela.Server.Tests;

public sealed class FakeKubeApiServer : IAsyncDisposable
{
    public sealed record RecordedRequest(
        string Method,
        string Path,
        string QueryString,
        string? ImpersonateUser,
        IReadOnlyList<string> ImpersonateGroups);

    private readonly WebApplication _app;
    public ConcurrentQueue<RecordedRequest> Requests { get; } = new();
    public string BaseUrl { get; }
    public string KubeconfigPath { get; }

    private FakeKubeApiServer(WebApplication app, string baseUrl, string kubeconfigPath)
    {
        _app = app;
        BaseUrl = baseUrl;
        KubeconfigPath = kubeconfigPath;
    }

    public static async Task<FakeKubeApiServer> StartAsync()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");

        var app = builder.Build();
        var serverHolder = new FakeHolder();

        app.Map("/{**catchAll}", async context =>
        {
            var req = context.Request;
            var impUser = req.Headers["Impersonate-User"].FirstOrDefault();
            var impGroups = req.Headers["Impersonate-Group"].OfType<string>().ToArray();

            serverHolder.Requests.Enqueue(new RecordedRequest(
                req.Method,
                req.Path.Value ?? "/",
                req.QueryString.Value ?? string.Empty,
                impUser,
                impGroups));

            var path = req.Path.Value ?? "/";
            var isWatch = string.Equals(req.Query["watch"], "true", StringComparison.OrdinalIgnoreCase);

            // Simulate RBAC 403 for restricted user
            if (string.Equals(impUser, "vela:restricted", StringComparison.Ordinal) &&
                (path.Contains("/nodes") || path.Contains("/namespaces")))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Status",
                    apiVersion = "v1",
                    status = "Failure",
                    message = "forbidden",
                    reason = "Forbidden",
                    code = 403
                }));
                return;
            }

            if (path.EndsWith("/pods/missing-pod", StringComparison.Ordinal))
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Status",
                    apiVersion = "v1",
                    status = "Failure",
                    message = "pods \"missing-pod\" not found",
                    reason = "NotFound",
                    code = 404
                }));
                return;
            }

            if (isWatch)
            {
                await HandleWatchAsync(context, path);
                return;
            }

            context.Response.ContentType = "application/json";
            await context.Response.WriteAsync(BuildListOrGetJson(path, req.Query));
        });

        await app.StartAsync();
        var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!;
        var baseUrl = addresses.Addresses.First();

        var kubeconfigPath = Path.Combine(Path.GetTempPath(), $"vela-fake-kube-{Guid.NewGuid():N}.yaml");
        await File.WriteAllTextAsync(kubeconfigPath, $$"""
            apiVersion: v1
            kind: Config
            clusters:
            - name: fake
              cluster:
                server: {{baseUrl}}
            contexts:
            - name: fake-ctx
              context:
                cluster: fake
                user: vela-sa
            current-context: fake-ctx
            users:
            - name: vela-sa
              user:
                token: fake-sa-token-never-leaked
            """);

        var instance = new FakeKubeApiServer(app, baseUrl, kubeconfigPath);
        serverHolder.Requests = instance.Requests;
        return instance;
    }

    private static async Task HandleWatchAsync(HttpContext context, string path)
    {
        var rv = context.Request.Query["resourceVersion"].FirstOrDefault();
        if (string.Equals(rv, "expired", StringComparison.Ordinal))
        {
            context.Response.StatusCode = StatusCodes.Status200OK;
            context.Response.ContentType = "application/json";
            var errLine = JsonSerializer.Serialize(new
            {
                type = "ERROR",
                @object = new { kind = "Status", apiVersion = "v1", status = "Failure", reason = "Expired", code = 410 }
            });
            await context.Response.WriteAsync(errLine + "\n");
            await context.Response.Body.FlushAsync();
            return;
        }

        context.Response.StatusCode = StatusCodes.Status200OK;
        context.Response.ContentType = "application/json";

        var addedLine = JsonSerializer.Serialize(new
        {
            type = "ADDED",
            @object = new
            {
                apiVersion = "v1",
                kind = "Pod",
                metadata = new { name = "api-watch-1", @namespace = "prod", resourceVersion = "101" },
                status = new { phase = "Running" }
            }
        });

        var bookmarkLine = JsonSerializer.Serialize(new
        {
            type = "BOOKMARK",
            @object = new
            {
                apiVersion = "v1",
                kind = "Pod",
                metadata = new { resourceVersion = "102" }
            }
        });

        var modifiedLine = JsonSerializer.Serialize(new
        {
            type = "MODIFIED",
            @object = new
            {
                apiVersion = "v1",
                kind = "Pod",
                metadata = new { name = "api-watch-1", @namespace = "prod", resourceVersion = "103" },
                status = new { phase = "Running" }
            }
        });

        await context.Response.WriteAsync(addedLine + "\n", Encoding.UTF8);
        await context.Response.Body.FlushAsync();
        await context.Response.WriteAsync(bookmarkLine + "\n", Encoding.UTF8);
        await context.Response.Body.FlushAsync();
        await context.Response.WriteAsync(modifiedLine + "\n", Encoding.UTF8);
        await context.Response.Body.FlushAsync();

        try
        {
            await Task.Delay(TimeSpan.FromSeconds(10), context.RequestAborted);
        }
        catch (OperationCanceledException)
        {
        }
    }

    private static string BuildListOrGetJson(string path, IQueryCollection query)
    {
        if (path == "/api/v1/namespaces")
        {
            return JsonSerializer.Serialize(new
            {
                apiVersion = "v1",
                kind = "NamespaceList",
                metadata = new { resourceVersion = "10" },
                items = new[]
                {
                    new { metadata = new { name = "default", resourceVersion = "1" }, status = new { phase = "Active" } },
                    new { metadata = new { name = "prod", resourceVersion = "2" }, status = new { phase = "Active" } }
                }
            });
        }

        if (path == "/api/v1/nodes")
        {
            return JsonSerializer.Serialize(new
            {
                apiVersion = "v1",
                kind = "NodeList",
                metadata = new { resourceVersion = "20" },
                items = new[]
                {
                    BuildNode("node-1", "True", "4", "16Gi"),
                    BuildNode("node-2", "True", "4000m", "8192Mi")
                }
            });
        }

        if (path == "/api/v1/nodes/node-1")
        {
            return JsonSerializer.Serialize(BuildNode("node-1", "True", "4", "16Gi"));
        }

        if (path is "/api/v1/events" or "/api/v1/namespaces/prod/events")
        {
            return JsonSerializer.Serialize(new
            {
                apiVersion = "v1",
                kind = "EventList",
                metadata = new { resourceVersion = "30" },
                items = new[]
                {
                    new
                    {
                        metadata = new { name = "ev-1", @namespace = "prod", resourceVersion = "31" },
                        type = "Warning",
                        reason = "BackOff",
                        message = "Back-off restarting failed container",
                        count = 3,
                        involvedObject = new { kind = "Pod", name = "crash-1", @namespace = "prod" },
                        source = new { component = "kubelet" }
                    }
                }
            });
        }

        if (path is "/api/v1/pods" or "/api/v1/namespaces/prod/pods")
        {
            var labelSel = query["labelSelector"].FirstOrDefault();
            var allPods = new[]
            {
                BuildPod("api-1", "prod", "Running", null, new Dictionary<string, string> { ["app"] = "api" }),
                BuildPod("crash-1", "prod", "Pending", "CrashLoopBackOff", new Dictionary<string, string> { ["app"] = "worker" })
            };
            var filtered = labelSel == "app=api" ? [allPods[0]] : allPods;
            return JsonSerializer.Serialize(new
            {
                apiVersion = "v1",
                kind = "PodList",
                metadata = new { resourceVersion = "100" },
                items = filtered
            });
        }

        if (path == "/api/v1/namespaces/prod/pods/api-1")
        {
            return JsonSerializer.Serialize(BuildPod("api-1", "prod", "Running", null, new Dictionary<string, string> { ["app"] = "api" }));
        }

        if (path is "/apis/apps/v1/deployments" or "/apis/apps/v1/namespaces/prod/deployments")
        {
            return JsonSerializer.Serialize(new
            {
                apiVersion = "apps/v1",
                kind = "DeploymentList",
                metadata = new { resourceVersion = "40" },
                items = new[] { BuildDeployment("api", "prod", 2, 2) }
            });
        }

        if (path == "/apis/apps/v1/namespaces/prod/deployments/api")
        {
            return JsonSerializer.Serialize(BuildDeployment("api", "prod", 2, 2));
        }

        if (path == "/apis/apps/v1/namespaces/prod/replicasets")
        {
            return JsonSerializer.Serialize(new
            {
                apiVersion = "apps/v1",
                kind = "ReplicaSetList",
                metadata = new { resourceVersion = "45" },
                items = new[]
                {
                    new
                    {
                        metadata = new
                        {
                            name = "api-rs-2",
                            @namespace = "prod",
                            annotations = new Dictionary<string, string> { ["deployment.kubernetes.io/revision"] = "2" },
                            ownerReferences = new[] { new { kind = "Deployment", name = "api", uid = "dep-uid-1" } }
                        },
                        spec = new
                        {
                            replicas = 2,
                            template = new { spec = new { containers = new[] { new { name = "api", image = "nginx:1.27" } } } }
                        },
                        status = new { readyReplicas = 2 }
                    }
                }
            });
        }

        if (path is "/api/v1/services" or "/api/v1/namespaces/prod/services")
        {
            return JsonSerializer.Serialize(new
            {
                apiVersion = "v1",
                kind = "ServiceList",
                metadata = new { resourceVersion = "50" },
                items = new[] { BuildService("api-svc", "prod") }
            });
        }

        if (path == "/api/v1/namespaces/prod/services/api-svc")
        {
            return JsonSerializer.Serialize(BuildService("api-svc", "prod"));
        }

        if (path == "/api/v1/namespaces/prod/endpoints/api-svc")
        {
            return JsonSerializer.Serialize(new
            {
                apiVersion = "v1",
                kind = "Endpoints",
                metadata = new { name = "api-svc", @namespace = "prod" },
                subsets = new[] { new { addresses = new[] { new { ip = "10.0.0.12" } } } }
            });
        }

        if (path is "/apis/networking.k8s.io/v1/ingresses" or "/apis/networking.k8s.io/v1/namespaces/prod/ingresses")
        {
            return JsonSerializer.Serialize(new
            {
                apiVersion = "networking.k8s.io/v1",
                kind = "IngressList",
                metadata = new { resourceVersion = "60" },
                items = new[] { BuildIngress("api-ing", "prod") }
            });
        }

        if (path == "/apis/networking.k8s.io/v1/namespaces/prod/ingresses/api-ing")
        {
            return JsonSerializer.Serialize(BuildIngress("api-ing", "prod"));
        }

        return JsonSerializer.Serialize(new { apiVersion = "v1", kind = "List", items = Array.Empty<object>() });
    }

    private static object BuildNode(string name, string ready, string cpu, string mem) => new
    {
        metadata = new
        {
            name,
            resourceVersion = "21",
            labels = new Dictionary<string, string> { ["node-role.kubernetes.io/control-plane"] = "" }
        },
        status = new
        {
            addresses = new[]
            {
                new { type = "InternalIP", address = name == "node-1" ? "10.0.1.10" : "10.0.1.11" },
                new { type = "Hostname", address = name }
            },
            capacity = new Dictionary<string, string> { ["cpu"] = cpu, ["memory"] = mem, ["pods"] = "110" },
            allocatable = new Dictionary<string, string> { ["cpu"] = cpu, ["memory"] = mem, ["pods"] = "105" },
            conditions = new[] { new { type = "Ready", status = ready } },
            nodeInfo = new { kubeletVersion = "v1.30.0", osImage = "Ubuntu 24.04", containerRuntimeVersion = "containerd://1.7" }
        }
    };

    private static object BuildPod(string name, string ns, string phase, string? waitingReason, Dictionary<string, string> labels) => new
    {
        metadata = new
        {
            name,
            @namespace = ns,
            resourceVersion = "100",
            labels,
            ownerReferences = new[]
            {
                new { kind = "ReplicaSet", name = "api-rs-2", uid = "rs-uid-2" }
            },
            managedFields = new[] { new { manager = "kubectl" } }
        },
        spec = new
        {
            nodeName = "node-1",
            containers = new[] { new { name = "app", image = "nginx:1.27" } }
        },
        status = new
        {
            phase,
            podIP = "10.244.0.15",
            startTime = "2026-11-20T00:00:00Z",
            containerStatuses = new[]
            {
                new
                {
                    name = "app",
                    ready = waitingReason is null,
                    restartCount = waitingReason is null ? 0 : 5,
                    image = "nginx:1.27",
                    state = waitingReason is null
                        ? (object)new { running = new { startedAt = "2026-11-20T00:00:00Z" } }
                        : new { waiting = new { reason = waitingReason, message = "Crash loop" } }
                }
            }
        }
    };

    private static object BuildDeployment(string name, string ns, int desired, int ready) => new
    {
        metadata = new
        {
            name,
            @namespace = ns,
            uid = "dep-uid-1",
            resourceVersion = "41",
            annotations = new Dictionary<string, string> { ["deployment.kubernetes.io/revision"] = "2" }
        },
        spec = new
        {
            replicas = desired,
            selector = new { matchLabels = new Dictionary<string, string> { ["app"] = "api" } },
            template = new { spec = new { containers = new[] { new { name = "api", image = "nginx:1.27" } } } }
        },
        status = new { replicas = desired, readyReplicas = ready, availableReplicas = ready, updatedReplicas = ready }
    };

    private static object BuildService(string name, string ns) => new
    {
        metadata = new { name, @namespace = ns, resourceVersion = "51" },
        spec = new
        {
            type = "ClusterIP",
            clusterIP = "10.96.0.10",
            ports = new[] { new { name = "http", port = 80, targetPort = 8080, protocol = "TCP" } }
        }
    };

    private static object BuildIngress(string name, string ns) => new
    {
        metadata = new { name, @namespace = ns, resourceVersion = "61" },
        spec = new
        {
            ingressClassName = "nginx",
            rules = new[] { new { host = "vela.local" } }
        }
    };

    public async ValueTask DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
        if (File.Exists(KubeconfigPath))
        {
            File.Delete(KubeconfigPath);
        }
    }

    private sealed class FakeHolder
    {
        public ConcurrentQueue<RecordedRequest> Requests { get; set; } = new();
    }
}
