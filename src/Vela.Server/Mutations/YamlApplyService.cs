using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Microsoft.Extensions.Logging.Abstractions;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;
using Vela.Server.Kubernetes;
using YamlDotNet.Core;
using YamlDotNet.RepresentationModel;

namespace Vela.Server.Mutations;

public sealed class YamlApplyService
{
    public const int MaxYamlBytes = 1024 * 1024; // 1 MiB

    private static readonly HashSet<string> SupportedKinds = new(StringComparer.OrdinalIgnoreCase)
    {
        "Namespace", "Node", "Pod", "Deployment", "Service", "Ingress", "ConfigMap", "Secret"
    };

    private static readonly HashSet<string> ClusterScopedKinds = new(StringComparer.OrdinalIgnoreCase)
    {
        "Namespace", "Node"
    };

    private readonly IKubernetesClientFactory _k8sFactory;
    private readonly IAuditService _audit;
    private readonly ILogger<YamlApplyService> _logger;

    public YamlApplyService(
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        ILogger<YamlApplyService>? logger = null)
    {
        _k8sFactory = k8sFactory;
        _audit = audit;
        _logger = logger ?? NullLogger<YamlApplyService>.Instance;
    }

    public async Task<IResult> ApplyAsync(
        string routeKind,
        string routeName,
        string? routeNamespace,
        YamlApplyRequest request,
        HttpContext httpContext,
        VelaUserContext user,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Yaml))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "YAML_EMPTY", "YAML payload must not be empty.");
        }

        var byteCount = Encoding.UTF8.GetByteCount(request.Yaml);
        if (byteCount > MaxYamlBytes)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "YAML_TOO_LARGE",
                $"YAML payload exceeds maximum allowed size of {MaxYamlBytes} bytes.");
        }

        var canonicalRouteKind = SupportedKinds.FirstOrDefault(k =>
            string.Equals(k, routeKind.Trim(), StringComparison.OrdinalIgnoreCase));
        if (canonicalRouteKind is null)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND",
                $"Resource kind '{routeKind}' is not supported for YAML apply.");
        }

        var isClusterScoped = ClusterScopedKinds.Contains(canonicalRouteKind);
        var ns = isClusterScoped ? null : RequireNamespace(routeNamespace, canonicalRouteKind);

        var parsed = ParseAndValidateYaml(request.Yaml, canonicalRouteKind, routeName, ns);

        using var client = _k8sFactory.CreateForUser(user);

        var submittedGeneration = request.Generation ?? TryParseGeneration(parsed.Root);

        // Fetch current server object for resourceVersion precondition & conflict detection
        var (serverObj, serverYaml, serverRv) = await ReadServerResourceAsync(client, canonicalRouteKind, ns, routeName, ct);

        if (!string.IsNullOrWhiteSpace(request.ResourceVersion) &&
            !string.Equals(request.ResourceVersion, serverRv, StringComparison.Ordinal))
        {
            if (IsStatusOnlyBump(parsed.Root, submittedGeneration, serverObj))
            {
                SetMetadataResourceVersion(parsed.Root, serverRv);
            }
            else
            {
                var conflictingFields = ComputeChangedTopLevelPaths(parsed.RootKeys, serverYaml);
                if (!request.DryRun)
                {
                    await WriteAuditAsync(httpContext, user, canonicalRouteKind, ns, routeName,
                        new { dryRun = false, byteCount, conflict = true, expectedRv = request.ResourceVersion, serverRv },
                        "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.", ct);
                }

                return Results.Conflict(new YamlConflictDetails(
                    "K8S_CONFLICT",
                    $"Resource '{canonicalRouteKind}/{routeName}' was modified on the server. Reload and merge your changes.",
                    serverRv,
                    GetServerGeneration(serverObj),
                    serverYaml,
                    conflictingFields));
            }
        }

        var changedPaths = ComputeChangedTopLevelPaths(parsed.RootKeys, serverYaml);
        var dryRunParam = request.DryRun ? "All" : null;
        var applyJson = BuildReplaceJsonPayload(parsed.Root, canonicalRouteKind, serverObj, serverRv);

        try
        {
            var applied = await ExecuteReplaceAsync(
                client, canonicalRouteKind, ns, routeName, applyJson, dryRunParam, ct);

            return await BuildApplySuccessResultAsync(
                httpContext, user, canonicalRouteKind, ns, routeName,
                request.DryRun, byteCount, changedPaths, applied, ct);
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            if (code == 409)
            {
                var latestObj = serverObj;
                var latestRv = serverRv;
                var latestYaml = serverYaml;
                try
                {
                    (latestObj, latestYaml, latestRv) = await ReadServerResourceAsync(client, canonicalRouteKind, ns, routeName, ct);
                }
                catch
                {
                }

                if (IsStatusOnlyBump(parsed.Root, submittedGeneration, latestObj))
                {
                    try
                    {
                        var retryJson = BuildReplaceJsonPayload(parsed.Root, canonicalRouteKind, latestObj, latestRv);
                        var retried = await ExecuteReplaceAsync(
                            client, canonicalRouteKind, ns, routeName, retryJson, dryRunParam, ct);

                        return await BuildApplySuccessResultAsync(
                            httpContext, user, canonicalRouteKind, ns, routeName,
                            request.DryRun, byteCount, changedPaths, retried, ct);
                    }
                    catch (HttpOperationException retryEx)
                    {
                        code = (int)(retryEx.Response?.StatusCode ?? HttpStatusCode.BadGateway);
                        if (code != 409)
                        {
                            var retryStatus = code == 403 ? "denied" : "error";
                            if (!request.DryRun)
                            {
                                await WriteAuditAsync(httpContext, user, canonicalRouteKind, ns, routeName,
                                    new { dryRun = false, byteCount, changedPaths },
                                    retryStatus, code, $"Kubernetes API returned HTTP {code}.", ct);
                            }
                            throw;
                        }
                    }
                }

                if (!request.DryRun)
                {
                    await WriteAuditAsync(httpContext, user, canonicalRouteKind, ns, routeName,
                        new { dryRun = false, byteCount, changedPaths, conflict = true, expectedRv = request.ResourceVersion, serverRv = latestRv },
                        "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.", ct);
                }

                return Results.Conflict(new YamlConflictDetails(
                    "K8S_CONFLICT",
                    "Resource was modified on the server. Reload and merge your changes.",
                    latestRv,
                    GetServerGeneration(latestObj),
                    latestYaml,
                    changedPaths));
            }

            var status = code == 403 ? "denied" : "error";
            if (!request.DryRun)
            {
                await WriteAuditAsync(httpContext, user, canonicalRouteKind, ns, routeName,
                    new { dryRun = false, byteCount, changedPaths },
                    status, code, $"Kubernetes API returned HTTP {code}.", ct);
            }

            throw;
        }
    }

    private static string RequireNamespace(string? ns, string kind)
    {
        if (string.IsNullOrWhiteSpace(ns))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "NAMESPACE_REQUIRED",
                $"Query parameter 'namespace' is required for kind '{kind}'.");
        }
        return ns.Trim();
    }

    private static (YamlMappingNode Root, IReadOnlyList<string> RootKeys) ParseAndValidateYaml(
        string yaml, string expectedKind, string expectedName, string? expectedNs)
    {
        YamlStream stream;
        try
        {
            stream = new YamlStream();
            using var reader = new StringReader(yaml);
            stream.Load(reader);
        }
        catch (Exception ex)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_PARSE_ERROR",
                $"Invalid YAML syntax: {ex.Message}");
        }

        if (stream.Documents.Count != 1 || stream.Documents[0].RootNode is not YamlMappingNode root)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_INVALID_DOCUMENT",
                "YAML must contain exactly one mapping document.");
        }

        var kindNode = GetScalar(root, "kind");
        if (!string.Equals(kindNode, expectedKind, StringComparison.OrdinalIgnoreCase))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "IMMUTABLE_IDENTITY_MISMATCH",
                $"YAML 'kind' ('{kindNode ?? "<missing>"}') must match route kind '{expectedKind}'.");
        }

        if (!root.Children.TryGetValue(new YamlScalarNode("metadata"), out var metaObj) ||
            metaObj is not YamlMappingNode meta)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_MISSING_METADATA",
                "YAML must include a 'metadata' object.");
        }

        var nameNode = GetScalar(meta, "name");
        if (!string.Equals(nameNode, expectedName, StringComparison.Ordinal))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "IMMUTABLE_IDENTITY_MISMATCH",
                $"YAML 'metadata.name' ('{nameNode ?? "<missing>"}') cannot be changed and must match '{expectedName}'.");
        }

        var nsNode = GetScalar(meta, "namespace");
        if (expectedNs is not null && !string.IsNullOrEmpty(nsNode) &&
            !string.Equals(nsNode, expectedNs, StringComparison.Ordinal))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "IMMUTABLE_IDENTITY_MISMATCH",
                $"YAML 'metadata.namespace' ('{nsNode}') cannot be changed and must match '{expectedNs}'.");
        }

        var keys = root.Children.Keys
            .OfType<YamlScalarNode>()
            .Select(k => k.Value ?? string.Empty)
            .Where(k => !string.IsNullOrEmpty(k))
            .ToList();

        return (root, keys);
    }

    private static string? GetScalar(YamlMappingNode map, string key)
    {
        return map.Children.TryGetValue(new YamlScalarNode(key), out var node) && node is YamlScalarNode scalar
            ? scalar.Value
            : null;
    }

    private static readonly HashSet<string> ServerManagedAnnotations = new(StringComparer.Ordinal)
    {
        "deployment.kubernetes.io/revision",
        "deployment.kubernetes.io/desired-replicas",
        "deployment.kubernetes.io/max-replicas",
        "kubectl.kubernetes.io/last-applied-configuration"
    };

    private async Task<IResult> BuildApplySuccessResultAsync(
        HttpContext httpContext,
        VelaUserContext user,
        string canonicalRouteKind,
        string? ns,
        string routeName,
        bool dryRun,
        int byteCount,
        IReadOnlyList<string> changedPaths,
        (string Yaml, string? ResourceVersion) applied,
        CancellationToken ct)
    {
        if (!dryRun)
        {
            var summary = string.Equals(canonicalRouteKind, "Secret", StringComparison.Ordinal)
                ? (object)new { dryRun = false, byteCount, changedPaths }
                : new { dryRun = false, byteCount, changedPaths, resourceVersion = applied.ResourceVersion };

            await WriteAuditAsync(httpContext, user, canonicalRouteKind, ns, routeName,
                summary, "success", StatusCodes.Status200OK, null, ct);
        }

        return Results.Ok(new YamlApplyResponse(
            canonicalRouteKind.ToLowerInvariant(),
            routeName,
            ns,
            applied.ResourceVersion,
            dryRun,
            applied.Yaml,
            changedPaths));
    }

    private static bool IsStatusOnlyBump(YamlMappingNode submittedRoot, long? requestGeneration, object serverObj)
    {
        if (serverObj is not IMetadata<V1ObjectMeta> metaHolder || metaHolder.Metadata is not { } serverMeta)
        {
            return false;
        }

        var submittedGen = requestGeneration ?? TryParseGeneration(submittedRoot);
        if (!serverMeta.Generation.HasValue || !submittedGen.HasValue || serverMeta.Generation.Value != submittedGen.Value)
        {
            return false;
        }

        var submittedLabels = ExtractMetadataMap(submittedRoot, "labels");
        if (!MapsEqual(submittedLabels, serverMeta.Labels))
        {
            return false;
        }

        var submittedAnnotations = FilterServerManagedAnnotations(ExtractMetadataMap(submittedRoot, "annotations"));
        var serverAnnotations = FilterServerManagedAnnotations(serverMeta.Annotations);
        return MapsEqual(submittedAnnotations, serverAnnotations);
    }

    private static long? TryParseGeneration(YamlMappingNode root)
    {
        if (!root.Children.TryGetValue(new YamlScalarNode("metadata"), out var metaNode) ||
            metaNode is not YamlMappingNode metaMap)
        {
            return null;
        }

        var genStr = GetScalar(metaMap, "generation");
        return long.TryParse(genStr, System.Globalization.NumberStyles.Integer,
            System.Globalization.CultureInfo.InvariantCulture, out var gen)
            ? gen
            : null;
    }

    private static Dictionary<string, string> ExtractMetadataMap(YamlMappingNode root, string key)
    {
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        if (!root.Children.TryGetValue(new YamlScalarNode("metadata"), out var metaNode) ||
            metaNode is not YamlMappingNode metaMap ||
            !metaMap.Children.TryGetValue(new YamlScalarNode(key), out var mapNode) ||
            mapNode is not YamlMappingNode map)
        {
            return result;
        }

        foreach (var kv in map.Children)
        {
            if (kv.Key is YamlScalarNode k && k.Value is not null &&
                kv.Value is YamlScalarNode v && v.Value is not null)
            {
                result[k.Value] = v.Value;
            }
        }
        return result;
    }

    private static Dictionary<string, string> FilterServerManagedAnnotations(IDictionary<string, string>? source)
    {
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        if (source is null)
        {
            return result;
        }

        foreach (var kv in source)
        {
            if (!ServerManagedAnnotations.Contains(kv.Key))
            {
                result[kv.Key] = kv.Value;
            }
        }
        return result;
    }

    private static bool MapsEqual(IDictionary<string, string>? a, IDictionary<string, string>? b)
    {
        var countA = a?.Count ?? 0;
        var countB = b?.Count ?? 0;
        if (countA != countB)
        {
            return false;
        }
        if (countA == 0)
        {
            return true;
        }

        foreach (var kv in a!)
        {
            if (!b!.TryGetValue(kv.Key, out var val) || !string.Equals(kv.Value, val, StringComparison.Ordinal))
            {
                return false;
            }
        }
        return true;
    }

    private static void SetMetadataResourceVersion(YamlMappingNode root, string? rv)
    {
        if (string.IsNullOrEmpty(rv))
        {
            return;
        }

        if (root.Children.TryGetValue(new YamlScalarNode("metadata"), out var metaNode) &&
            metaNode is YamlMappingNode metaMap &&
            metaMap.Children.ContainsKey(new YamlScalarNode("resourceVersion")))
        {
            metaMap.Children[new YamlScalarNode("resourceVersion")] = new YamlScalarNode(rv)
            {
                Style = ScalarStyle.DoubleQuoted
            };
        }
    }

    private static long? GetServerGeneration(object serverObj)
        => serverObj is IMetadata<V1ObjectMeta> metaHolder ? metaHolder.Metadata?.Generation : null;

    private static string BuildReplaceJsonPayload(
        YamlMappingNode root,
        string canonicalKind,
        object serverObj,
        string? serverRv)
    {
        var jsonNode = YamlNodeToJsonNode(root) as JsonObject ?? new JsonObject();
        jsonNode.Remove("status");

        if (jsonNode["metadata"] is not JsonObject metaObj)
        {
            metaObj = new JsonObject();
            jsonNode["metadata"] = metaObj;
        }

        metaObj.Remove("managedFields");
        metaObj.Remove("generation");
        metaObj.Remove("selfLink");

        if (serverObj is IMetadata<V1ObjectMeta> metaHolder && metaHolder.Metadata is { } serverMeta)
        {
            if (!string.IsNullOrEmpty(serverMeta.Uid))
            {
                metaObj["uid"] = serverMeta.Uid;
            }
            else
            {
                metaObj.Remove("uid");
            }

            if (serverMeta.CreationTimestamp.HasValue)
            {
                metaObj["creationTimestamp"] = serverMeta.CreationTimestamp.Value
                    .ToUniversalTime()
                    .ToString("O", CultureInfo.InvariantCulture);
            }
            else
            {
                metaObj.Remove("creationTimestamp");
            }
        }
        else
        {
            metaObj.Remove("uid");
            metaObj.Remove("creationTimestamp");
        }

        if (!string.IsNullOrEmpty(serverRv))
        {
            metaObj["resourceVersion"] = serverRv;
        }
        else
        {
            metaObj.Remove("resourceVersion");
        }

        if (string.Equals(canonicalKind, "Service", StringComparison.Ordinal) &&
            serverObj is V1Service liveSvc &&
            liveSvc.Spec is not null &&
            jsonNode["spec"] is JsonObject svcSpec)
        {
            PreserveServiceImmutableFields(svcSpec, liveSvc.Spec);
        }

        return jsonNode.ToJsonString();
    }

    private static void PreserveServiceImmutableFields(JsonObject svcSpec, V1ServiceSpec liveSpec)
    {
        if (IsMissingOrNull(svcSpec, "clusterIP") && !string.IsNullOrEmpty(liveSpec.ClusterIP))
        {
            svcSpec["clusterIP"] = liveSpec.ClusterIP;
        }

        if (IsMissingOrNull(svcSpec, "clusterIPs") && liveSpec.ClusterIPs is { Count: > 0 })
        {
            svcSpec["clusterIPs"] = new JsonArray(liveSpec.ClusterIPs.Select(ip => JsonValue.Create(ip)!).ToArray());
        }

        if (IsMissingOrNull(svcSpec, "ipFamilies") && liveSpec.IpFamilies is { Count: > 0 })
        {
            svcSpec["ipFamilies"] = new JsonArray(liveSpec.IpFamilies.Select(f => JsonValue.Create(f)!).ToArray());
        }

        if (IsMissingOrNull(svcSpec, "ipFamilyPolicy") && !string.IsNullOrEmpty(liveSpec.IpFamilyPolicy))
        {
            svcSpec["ipFamilyPolicy"] = liveSpec.IpFamilyPolicy;
        }

        if (liveSpec.Ports is { Count: > 0 } &&
            svcSpec["ports"] is JsonArray portsArr &&
            (string.Equals(liveSpec.Type, "NodePort", StringComparison.Ordinal) ||
             string.Equals(liveSpec.Type, "LoadBalancer", StringComparison.Ordinal)))
        {
            foreach (var item in portsArr)
            {
                if (item is not JsonObject portObj || !IsMissingOrNull(portObj, "nodePort"))
                {
                    continue;
                }

                var portNum = portObj["port"]?.GetValue<int?>();
                var proto = portObj["protocol"]?.GetValue<string?>() ?? "TCP";
                var portName = portObj["name"]?.GetValue<string?>();
                var match = liveSpec.Ports.FirstOrDefault(p =>
                    (portNum.HasValue && p.Port == portNum.Value &&
                     string.Equals(p.Protocol ?? "TCP", proto, StringComparison.OrdinalIgnoreCase)) ||
                    (!string.IsNullOrEmpty(portName) && string.Equals(p.Name, portName, StringComparison.Ordinal)));

                if (match?.NodePort is > 0)
                {
                    portObj["nodePort"] = match.NodePort.Value;
                }
            }
        }
    }

    private static bool IsMissingOrNull(JsonObject obj, string key)
        => !obj.TryGetPropertyValue(key, out var val) || val is null;

    private static JsonNode? YamlNodeToJsonNode(YamlNode node)
    {
        switch (node)
        {
            case YamlMappingNode map:
            {
                var obj = new JsonObject();
                foreach (var kv in map.Children)
                {
                    if (kv.Key is YamlScalarNode keyScalar && keyScalar.Value is not null)
                    {
                        obj[keyScalar.Value] = YamlNodeToJsonNode(kv.Value);
                    }
                }
                return obj;
            }
            case YamlSequenceNode seq:
            {
                var arr = new JsonArray();
                foreach (var item in seq.Children)
                {
                    arr.Add(YamlNodeToJsonNode(item));
                }
                return arr;
            }
            case YamlScalarNode scalar:
            {
                var val = scalar.Value;
                if (scalar.Style == ScalarStyle.Plain)
                {
                    if (val is null || val == "null" || val == "~")
                    {
                        return null;
                    }
                    if (string.Equals(val, "true", StringComparison.Ordinal))
                    {
                        return JsonValue.Create(true);
                    }
                    if (string.Equals(val, "false", StringComparison.Ordinal))
                    {
                        return JsonValue.Create(false);
                    }
                    if (long.TryParse(val, NumberStyles.Integer, CultureInfo.InvariantCulture, out var l))
                    {
                        return JsonValue.Create(l);
                    }
                    if (double.TryParse(val, NumberStyles.Float, CultureInfo.InvariantCulture, out var d))
                    {
                        return JsonValue.Create(d);
                    }
                }
                return JsonValue.Create(val ?? string.Empty);
            }
            default:
                return null;
        }
    }

    private static IReadOnlyList<string> ComputeChangedTopLevelPaths(IReadOnlyList<string> rootKeys, string serverYaml)
    {
        var ignored = new HashSet<string>(StringComparer.Ordinal) { "apiVersion", "kind", "status" };
        return rootKeys.Where(k => !ignored.Contains(k)).Distinct(StringComparer.Ordinal).ToList();
    }

    private static async Task<(object Obj, string Yaml, string? ResourceVersion)> ReadServerResourceAsync(
        IKubernetes client, string kind, string? ns, string name, CancellationToken ct)
    {
        return kind switch
        {
            "Namespace" => Serialize(await client.CoreV1.ReadNamespaceAsync(name, cancellationToken: ct)),
            "Node" => Serialize(await client.CoreV1.ReadNodeAsync(name, cancellationToken: ct)),
            "Pod" => Serialize(await client.CoreV1.ReadNamespacedPodAsync(name, ns!, cancellationToken: ct)),
            "Deployment" => Serialize(await client.AppsV1.ReadNamespacedDeploymentAsync(name, ns!, cancellationToken: ct)),
            "Service" => Serialize(await client.CoreV1.ReadNamespacedServiceAsync(name, ns!, cancellationToken: ct)),
            "Ingress" => Serialize(await client.NetworkingV1.ReadNamespacedIngressAsync(name, ns!, cancellationToken: ct)),
            "ConfigMap" => Serialize(await client.CoreV1.ReadNamespacedConfigMapAsync(name, ns!, cancellationToken: ct)),
            "Secret" => SerializeMaskedSecret(await client.CoreV1.ReadNamespacedSecretAsync(name, ns!, cancellationToken: ct)),
            _ => throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND", $"Unsupported kind '{kind}'.")
        };

        static (object, string, string?) Serialize<T>(T obj) where T : IMetadata<V1ObjectMeta>
            => (obj, KubernetesMappers.SerializeWithoutManagedFields(obj), obj.Metadata?.ResourceVersion);

        static (object, string, string?) SerializeMaskedSecret(V1Secret secret)
        {
            var masked = MaskSecretCopy(secret);
            return (masked, KubernetesMappers.SerializeWithoutManagedFields(masked), secret.Metadata?.ResourceVersion);
        }
    }

    private async Task<(string Yaml, string? ResourceVersion)> ExecuteReplaceAsync(
        IKubernetes client, string kind, string? ns, string name, string jsonPayload, string? dryRun, CancellationToken ct)
    {
        var relativePath = kind switch
        {
            "Namespace" => $"/api/v1/namespaces/{Uri.EscapeDataString(name)}",
            "Node" => $"/api/v1/nodes/{Uri.EscapeDataString(name)}",
            "Pod" => $"/api/v1/namespaces/{Uri.EscapeDataString(ns!)}/pods/{Uri.EscapeDataString(name)}",
            "Deployment" => $"/apis/apps/v1/namespaces/{Uri.EscapeDataString(ns!)}/deployments/{Uri.EscapeDataString(name)}",
            "Service" => $"/api/v1/namespaces/{Uri.EscapeDataString(ns!)}/services/{Uri.EscapeDataString(name)}",
            "Ingress" => $"/apis/networking.k8s.io/v1/namespaces/{Uri.EscapeDataString(ns!)}/ingresses/{Uri.EscapeDataString(name)}",
            "ConfigMap" => $"/api/v1/namespaces/{Uri.EscapeDataString(ns!)}/configmaps/{Uri.EscapeDataString(name)}",
            "Secret" => $"/api/v1/namespaces/{Uri.EscapeDataString(ns!)}/secrets/{Uri.EscapeDataString(name)}",
            _ => throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND", $"Unsupported kind '{kind}'.")
        };

        var query = dryRun is not null
            ? $"?fieldManager=vela&dryRun={Uri.EscapeDataString(dryRun)}"
            : "?fieldManager=vela";

        var baseUri = client.BaseUri.ToString().TrimEnd('/');
        using var req = new HttpRequestMessage(HttpMethod.Put, $"{baseUri}{relativePath}{query}");
        req.Content = new StringContent(jsonPayload, Encoding.UTF8, "application/json");

        var concreteClient = (k8s.Kubernetes)client;
        if (concreteClient.Credentials is not null)
        {
            await concreteClient.Credentials.ProcessHttpRequestAsync(req, ct);
        }

        using var resp = await concreteClient.HttpClient.SendAsync(req, ct);
        var respBody = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
        {
            var (reason, message) = TryExtractK8sStatus(respBody);
            _logger.LogWarning(
                "Kubernetes PUT replace failed for {Kind} {Namespace}/{Name} with HTTP {StatusCode}: reason={Reason}, message={Message}",
                kind, ns ?? "<cluster>", name, (int)resp.StatusCode, reason ?? "<none>", message ?? "<none>");

            throw new HttpOperationException($"Kubernetes PUT replace returned {(int)resp.StatusCode}")
            {
                Response = new HttpResponseMessageWrapper(resp, respBody)
            };
        }

        return kind switch
        {
            "Namespace" => Finish(KubernetesJson.Deserialize<V1Namespace>(respBody)),
            "Node" => Finish(KubernetesJson.Deserialize<V1Node>(respBody)),
            "Pod" => Finish(KubernetesJson.Deserialize<V1Pod>(respBody)),
            "Deployment" => Finish(KubernetesJson.Deserialize<V1Deployment>(respBody)),
            "Service" => Finish(KubernetesJson.Deserialize<V1Service>(respBody)),
            "Ingress" => Finish(KubernetesJson.Deserialize<V1Ingress>(respBody)),
            "ConfigMap" => Finish(KubernetesJson.Deserialize<V1ConfigMap>(respBody)),
            "Secret" => FinishMaskedSecret(KubernetesJson.Deserialize<V1Secret>(respBody)),
            _ => throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND", $"Unsupported kind '{kind}'.")
        };

        static (string, string?) Finish<T>(T obj) where T : IMetadata<V1ObjectMeta>
            => (KubernetesMappers.SerializeWithoutManagedFields(obj), obj.Metadata?.ResourceVersion);

        static (string, string?) FinishMaskedSecret(V1Secret secret)
        {
            var masked = MaskSecretCopy(secret);
            return (KubernetesMappers.SerializeWithoutManagedFields(masked), secret.Metadata?.ResourceVersion);
        }
    }

    public static V1Secret MaskSecretCopy(V1Secret secret)
    {
        var maskedData = secret.Data?.Keys.ToDictionary(k => k, _ => Encoding.UTF8.GetBytes("********"));
        return new V1Secret
        {
            ApiVersion = secret.ApiVersion,
            Kind = secret.Kind,
            Metadata = secret.Metadata is null
                ? null
                : new V1ObjectMeta
                {
                    Name = secret.Metadata.Name,
                    NamespaceProperty = secret.Metadata.NamespaceProperty,
                    Labels = secret.Metadata.Labels,
                    Annotations = secret.Metadata.Annotations,
                    ResourceVersion = secret.Metadata.ResourceVersion,
                    CreationTimestamp = secret.Metadata.CreationTimestamp,
                    Uid = secret.Metadata.Uid
                },
            Type = secret.Type,
            Immutable = secret.Immutable,
            Data = maskedData
        };
    }

    private static (string? Reason, string? Message) TryExtractK8sStatus(string respBody)
    {
        if (string.IsNullOrWhiteSpace(respBody))
        {
            return (null, null);
        }

        try
        {
            using var doc = JsonDocument.Parse(respBody);
            var root = doc.RootElement;
            var reason = root.TryGetProperty("reason", out var r) ? r.GetString() : null;
            var message = root.TryGetProperty("message", out var m) ? m.GetString() : null;
            return (reason, message);
        }
        catch
        {
            return (null, null);
        }
    }

    private Task WriteAuditAsync(
        HttpContext httpContext, VelaUserContext user, string kind, string? ns, string name,
        object summary, string status, int statusCode, string? error, CancellationToken ct)
    {
        return _audit.AppendAsync(new AuditEntryRequest(
            user.UserId, user.Username, user.K8sGroups, AuditActions.YamlApply,
            kind, ns, name, summary, status, statusCode, error,
            httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
    }
}
