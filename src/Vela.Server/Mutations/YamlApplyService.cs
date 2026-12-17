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

    private sealed record ServerResourceSnapshot(
        V1ObjectMeta? Metadata,
        V1ServiceSpec? ServiceSpec,
        string Yaml,
        string? ResourceVersion,
        long? Generation);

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

        if (!KubernetesResourceRegistry.TryGetByKind(routeKind, out var descriptor) || !descriptor.YamlApplySupported)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND",
                $"Resource kind '{routeKind}' is not supported for YAML apply.");
        }

        var canonicalRouteKind = descriptor.Kind;
        var ns = descriptor.IsClusterScoped ? null : RequireNamespace(routeNamespace, canonicalRouteKind);

        var parsed = ParseAndValidateYaml(request.Yaml, canonicalRouteKind, routeName, ns);

        using var client = _k8sFactory.CreateForUser(user);

        var submittedGeneration = request.Generation ?? TryParseGeneration(parsed.Root);

        // Fetch current server object for resourceVersion precondition & conflict detection
        var snapshot = await ReadServerResourceAsync(client, descriptor, ns, routeName, ct);

        if (!string.IsNullOrWhiteSpace(request.ResourceVersion) &&
            !string.Equals(request.ResourceVersion, snapshot.ResourceVersion, StringComparison.Ordinal))
        {
            if (IsStatusOnlyBump(parsed.Root, submittedGeneration, snapshot.Metadata))
            {
                SetMetadataResourceVersion(parsed.Root, snapshot.ResourceVersion);
            }
            else
            {
                var conflictingFields = ComputeChangedTopLevelPaths(parsed.RootKeys, snapshot.Yaml);
                if (!request.DryRun)
                {
                    await WriteAuditAsync(httpContext, user, canonicalRouteKind, ns, routeName,
                        new { dryRun = false, byteCount, conflict = true, expectedRv = request.ResourceVersion, serverRv = snapshot.ResourceVersion },
                        "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.", ct);
                }

                return Results.Conflict(new YamlConflictDetails(
                    "K8S_CONFLICT",
                    $"Resource '{canonicalRouteKind}/{routeName}' was modified on the server. Reload and merge your changes.",
                    snapshot.ResourceVersion,
                    snapshot.Generation,
                    snapshot.Yaml,
                    conflictingFields));
            }
        }

        var changedPaths = ComputeChangedTopLevelPaths(parsed.RootKeys, snapshot.Yaml);
        var dryRunParam = request.DryRun ? "All" : null;
        var applyJson = BuildReplaceJsonPayload(parsed.Root, descriptor, snapshot);

        try
        {
            var applied = await ExecuteReplaceAsync(
                client, descriptor, ns, routeName, applyJson, dryRunParam, ct);

            return await BuildApplySuccessResultAsync(
                httpContext, user, canonicalRouteKind, ns, routeName,
                request.DryRun, byteCount, changedPaths, applied, ct);
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            if (code == 409)
            {
                var latest = snapshot;
                try
                {
                    latest = await ReadServerResourceAsync(client, descriptor, ns, routeName, ct);
                }
                catch
                {
                }

                if (IsStatusOnlyBump(parsed.Root, submittedGeneration, latest.Metadata))
                {
                    try
                    {
                        var retryJson = BuildReplaceJsonPayload(parsed.Root, descriptor, latest);
                        var retried = await ExecuteReplaceAsync(
                            client, descriptor, ns, routeName, retryJson, dryRunParam, ct);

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
                        new { dryRun = false, byteCount, changedPaths, conflict = true, expectedRv = request.ResourceVersion, serverRv = latest.ResourceVersion },
                        "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.", ct);
                }

                return Results.Conflict(new YamlConflictDetails(
                    "K8S_CONFLICT",
                    "Resource was modified on the server. Reload and merge your changes.",
                    latest.ResourceVersion,
                    latest.Generation,
                    latest.Yaml,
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

    public async Task<IResult> CreateAsync(
        YamlCreateRequest request,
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

        var root = ParseYamlDocument(request.Yaml);
        var kindNode = GetScalar(root, "kind");
        if (string.IsNullOrWhiteSpace(kindNode))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_MISSING_KIND",
                "YAML must include a 'kind' field.");
        }

        if (!KubernetesResourceRegistry.TryGetByKind(kindNode, out var descriptor) || !descriptor.YamlApplySupported)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND",
                $"Resource kind '{kindNode}' is not supported for YAML create.");
        }

        if (!root.Children.TryGetValue(new YamlScalarNode("metadata"), out var metaObj) ||
            metaObj is not YamlMappingNode meta)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_MISSING_METADATA",
                "YAML must include a 'metadata' object.");
        }

        var name = GetScalar(meta, "name");
        if (string.IsNullOrWhiteSpace(name))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_MISSING_NAME",
                "YAML must include 'metadata.name'.");
        }

        string? ns = null;
        if (!descriptor.IsClusterScoped)
        {
            ns = RequireNamespace(GetScalar(meta, "namespace"), descriptor.Kind);
        }

        var createJson = BuildCreateJsonPayload(root, descriptor, ns);
        var collectionPath = descriptor.BuildCollectionPath(ns);
        var query = request.DryRun ? "?fieldManager=vela&dryRun=All" : "?fieldManager=vela";

        using var client = _k8sFactory.CreateForUser(user);
        var concreteClient = (k8s.Kubernetes)client;
        var baseUri = concreteClient.BaseUri.ToString().TrimEnd('/');
        using var req = new HttpRequestMessage(HttpMethod.Post, $"{baseUri}{collectionPath}{query}");
        req.Content = new StringContent(createJson, Encoding.UTF8, "application/json");
        if (concreteClient.Credentials is not null)
        {
            await concreteClient.Credentials.ProcessHttpRequestAsync(req, ct);
        }

        using var resp = await concreteClient.HttpClient.SendAsync(req, ct);
        var respBody = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
        {
            var code = (int)resp.StatusCode;
            var (reason, message) = TryExtractK8sStatus(respBody);
            _logger.LogWarning(
                "Kubernetes POST create failed for {Kind} {Namespace}/{Name} with HTTP {StatusCode}: reason={Reason}, message={Message}",
                descriptor.Kind, ns ?? "<cluster>", name, code, reason ?? "<none>", message ?? "<none>");

            if (!request.DryRun)
            {
                await WriteCreateAuditAsync(httpContext, user, descriptor.Kind, ns, name,
                    new { dryRun = false, byteCount },
                    code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.", ct);
            }

            throw new HttpOperationException($"Kubernetes POST create returned {code}")
            {
                Response = new HttpResponseMessageWrapper(resp, respBody)
            };
        }

        var (createdYaml, createdRv) = FormatResourceResponse(descriptor.Kind, respBody);
        if (!request.DryRun)
        {
            var summary = string.Equals(descriptor.Kind, "Secret", StringComparison.Ordinal)
                ? (object)new { dryRun = false, byteCount }
                : new { dryRun = false, byteCount, resourceVersion = createdRv };

            await WriteCreateAuditAsync(httpContext, user, descriptor.Kind, ns, name,
                summary, "success", StatusCodes.Status201Created, null, ct);
        }

        return Results.Ok(new YamlCreateResponse(
            descriptor.Kind.ToLowerInvariant(),
            name,
            ns,
            createdRv,
            request.DryRun,
            createdYaml));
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

    private static YamlMappingNode ParseYamlDocument(string yaml)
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

        return root;
    }

    private static (YamlMappingNode Root, IReadOnlyList<string> RootKeys) ParseAndValidateYaml(
        string yaml, string expectedKind, string expectedName, string? expectedNs)
    {
        var root = ParseYamlDocument(yaml);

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

    private static bool IsStatusOnlyBump(YamlMappingNode submittedRoot, long? requestGeneration, V1ObjectMeta? serverMeta)
    {
        if (serverMeta is null)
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

    private static string BuildCreateJsonPayload(
        YamlMappingNode root,
        KubernetesResourceDescriptor descriptor,
        string? ns)
    {
        var jsonNode = YamlNodeToJsonNode(root) as JsonObject ?? new JsonObject();
        jsonNode.Remove("status");

        if (IsMissingOrNull(jsonNode, "apiVersion"))
        {
            jsonNode["apiVersion"] = descriptor.ExpectedApiVersion;
        }

        jsonNode["kind"] = descriptor.Kind;

        if (jsonNode["metadata"] is not JsonObject metaObj)
        {
            metaObj = new JsonObject();
            jsonNode["metadata"] = metaObj;
        }

        metaObj.Remove("managedFields");
        metaObj.Remove("generation");
        metaObj.Remove("selfLink");
        metaObj.Remove("uid");
        metaObj.Remove("creationTimestamp");
        metaObj.Remove("resourceVersion");

        if (!descriptor.IsClusterScoped && ns is not null)
        {
            metaObj["namespace"] = ns;
        }

        return jsonNode.ToJsonString();
    }

    private static string BuildReplaceJsonPayload(
        YamlMappingNode root,
        KubernetesResourceDescriptor descriptor,
        ServerResourceSnapshot snapshot)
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

        if (snapshot.Metadata is { } serverMeta)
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

        if (!string.IsNullOrEmpty(snapshot.ResourceVersion))
        {
            metaObj["resourceVersion"] = snapshot.ResourceVersion;
        }
        else
        {
            metaObj.Remove("resourceVersion");
        }

        if (string.Equals(descriptor.Kind, "Service", StringComparison.Ordinal) &&
            snapshot.ServiceSpec is not null &&
            jsonNode["spec"] is JsonObject svcSpec)
        {
            PreserveServiceImmutableFields(svcSpec, snapshot.ServiceSpec);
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

    private static async Task<ServerResourceSnapshot> ReadServerResourceAsync(
        IKubernetes client, KubernetesResourceDescriptor descriptor, string? ns, string name, CancellationToken ct)
    {
        var itemPath = descriptor.BuildItemPath(name, ns);
        var concreteClient = (k8s.Kubernetes)client;
        var baseUri = concreteClient.BaseUri.ToString().TrimEnd('/');
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{baseUri}{itemPath}");
        if (concreteClient.Credentials is not null)
        {
            await concreteClient.Credentials.ProcessHttpRequestAsync(req, ct);
        }

        using var resp = await concreteClient.HttpClient.SendAsync(req, ct);
        var respBody = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new HttpOperationException($"Kubernetes GET returned {(int)resp.StatusCode}")
            {
                Response = new HttpResponseMessageWrapper(resp, respBody)
            };
        }

        V1ObjectMeta? meta = null;
        V1ServiceSpec? serviceSpec = null;
        using (var doc = JsonDocument.Parse(respBody))
        {
            if (doc.RootElement.TryGetProperty("metadata", out var metaEl))
            {
                meta = KubernetesJson.Deserialize<V1ObjectMeta>(metaEl.GetRawText());
            }
        }

        if (string.Equals(descriptor.Kind, "Service", StringComparison.Ordinal))
        {
            serviceSpec = KubernetesJson.Deserialize<V1Service>(respBody).Spec;
        }

        var (yaml, rv) = FormatResourceResponse(descriptor.Kind, respBody);
        return new ServerResourceSnapshot(meta, serviceSpec, yaml, rv, meta?.Generation);
    }

    private async Task<(string Yaml, string? ResourceVersion)> ExecuteReplaceAsync(
        IKubernetes client, KubernetesResourceDescriptor descriptor, string? ns, string name, string jsonPayload, string? dryRun, CancellationToken ct)
    {
        var relativePath = descriptor.BuildItemPath(name, ns);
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
                descriptor.Kind, ns ?? "<cluster>", name, (int)resp.StatusCode, reason ?? "<none>", message ?? "<none>");

            throw new HttpOperationException($"Kubernetes PUT replace returned {(int)resp.StatusCode}")
            {
                Response = new HttpResponseMessageWrapper(resp, respBody)
            };
        }

        return FormatResourceResponse(descriptor.Kind, respBody);
    }

    private static (string Yaml, string? ResourceVersion) FormatResourceResponse(string canonicalKind, string respBody)
    {
        if (string.Equals(canonicalKind, "Secret", StringComparison.Ordinal))
        {
            var secret = KubernetesJson.Deserialize<V1Secret>(respBody);
            var masked = MaskSecretCopy(secret);
            return (KubernetesMappingHelpers.SerializeWithoutManagedFields(masked), secret.Metadata?.ResourceVersion);
        }

        string? rv = null;
        using (var doc = JsonDocument.Parse(respBody))
        {
            if (doc.RootElement.TryGetProperty("metadata", out var metaEl) &&
                metaEl.TryGetProperty("resourceVersion", out var rvEl) &&
                rvEl.ValueKind == JsonValueKind.String)
            {
                rv = rvEl.GetString();
            }
        }

        return (KubernetesMappingHelpers.SerializeRawJsonWithoutManagedFields(respBody), rv);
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

    private Task WriteCreateAuditAsync(
        HttpContext httpContext, VelaUserContext user, string kind, string? ns, string name,
        object summary, string status, int statusCode, string? error, CancellationToken ct)
    {
        return _audit.AppendAsync(new AuditEntryRequest(
            user.UserId, user.Username, user.K8sGroups, AuditActions.YamlCreate,
            kind, ns, name, summary, status, statusCode, error,
            httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
    }
}
