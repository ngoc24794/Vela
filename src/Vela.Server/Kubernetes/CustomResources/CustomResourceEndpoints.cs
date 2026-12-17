using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using k8s;
using k8s.Autorest;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;
using Vela.Server.Mutations;
using YamlDotNet.Core;
using YamlDotNet.RepresentationModel;

namespace Vela.Server.Kubernetes.CustomResources;

public static partial class CustomResourceEndpoints
{
    [GeneratedRegex("^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$", RegexOptions.Compiled)]
    private static partial Regex SafeSegmentRegex();

    public static IEndpointRouteBuilder MapCustomResourceEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1").WithTags("CustomResources");

        api.MapGet("/crds", ListCrdsAsync);
        api.MapGet("/crds/{name}", GetCrdAsync);

        api.MapGet("/custom-resources/{group}/{version}/{plural}", ListCustomResourcesAsync);
        api.MapGet("/custom-resources/{group}/{version}/{plural}/{name}", GetCustomResourceAsync);
        api.MapGet("/custom-resources/{group}/{version}/{plural}/{name}/yaml", GetCustomResourceYamlAsync);
        api.MapPut("/custom-resources/{group}/{version}/{plural}/{name}/yaml", ApplyCustomResourceYamlAsync);
        api.MapPost("/custom-resources/{group}/{version}/{plural}/yaml", CreateCustomResourceYamlAsync);
        api.MapDelete("/custom-resources/{group}/{version}/{plural}/{name}", DeleteCustomResourceAsync);

        return endpoints;
    }

    private static async Task<IResult> ListCrdsAsync(
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.ApiextensionsV1.ListCustomResourceDefinitionAsync(
                continueParameter: @continue,
                limit: KubernetesEndpointHelpers.ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "CustomResourceDefinition", null, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(CustomResourceMappers.MapCrdSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetCrdAsync(
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var crd = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.ApiextensionsV1.ReadCustomResourceDefinitionAsync(name, cancellationToken: ct),
            httpContext, user, audit, "CustomResourceDefinition", null, name, ct);

        return Results.Ok(CustomResourceMappers.MapCrdDetail(crd));
    }

    private static async Task<IResult> ListCustomResourcesAsync(
        string group,
        string version,
        string plural,
        string? @namespace,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var basePath = BuildCustomResourceCollectionPath(group, version, plural, @namespace);
        var query = new List<string> { $"limit={KubernetesEndpointHelpers.ClampLimit(limit)}" };
        if (!string.IsNullOrWhiteSpace(@continue))
        {
            query.Add($"continue={Uri.EscapeDataString(@continue)}");
        }

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var rawJson = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => SendK8sRequestAsync(client, HttpMethod.Get, $"{basePath}?{string.Join("&", query)}", null, ct),
            httpContext, user, audit, plural, @namespace, null, ct);

        using var doc = JsonDocument.Parse(rawJson);
        var root = doc.RootElement;
        string? continueToken = null;
        string? rv = null;
        if (root.TryGetProperty("metadata", out var meta) && meta.ValueKind == JsonValueKind.Object)
        {
            if (meta.TryGetProperty("continue", out var contEl) && contEl.ValueKind == JsonValueKind.String)
                continueToken = contEl.GetString();
            if (meta.TryGetProperty("resourceVersion", out var rvEl) && rvEl.ValueKind == JsonValueKind.String)
                rv = rvEl.GetString();
        }

        var itemsList = new List<JsonElement>();
        if (root.TryGetProperty("items", out var itemsEl) && itemsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in itemsEl.EnumerateArray())
            {
                itemsList.Add(item.Clone());
            }
        }

        IEnumerable<JsonElement> filtered = itemsList;
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            filtered = filtered.Where(i => GetItemName(i).Contains(term, StringComparison.OrdinalIgnoreCase));
        }

        filtered = sort?.ToLowerInvariant() switch
        {
            "name_desc" => filtered.OrderByDescending(GetItemName),
            "created_desc" => filtered.OrderByDescending(GetItemCreatedAt),
            _ => filtered.OrderBy(GetItemName)
        };

        return Results.Ok(new
        {
            items = filtered.Select(CustomResourceMappers.MapCustomResourceSummary),
            continueToken,
            resourceVersion = rv
        });
    }

    private static async Task<IResult> GetCustomResourceAsync(
        string group,
        string version,
        string plural,
        string name,
        string? @namespace,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var itemPath = BuildCustomResourceItemPath(group, version, plural, name, @namespace);
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var rawJson = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => SendK8sRequestAsync(client, HttpMethod.Get, itemPath, null, ct),
            httpContext, user, audit, plural, @namespace, name, ct);

        using var doc = JsonDocument.Parse(rawJson);
        return Results.Ok(CustomResourceMappers.MapCustomResourceDetail(doc.RootElement));
    }

    private static async Task<IResult> GetCustomResourceYamlAsync(
        string group,
        string version,
        string plural,
        string name,
        string? @namespace,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var itemPath = BuildCustomResourceItemPath(group, version, plural, name, @namespace);
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var rawJson = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => SendK8sRequestAsync(client, HttpMethod.Get, itemPath, null, ct),
            httpContext, user, audit, plural, @namespace, name, ct);

        using var doc = JsonDocument.Parse(rawJson);
        var root = doc.RootElement;
        var kind = root.TryGetProperty("kind", out var kEl) ? kEl.GetString() ?? plural : plural;
        var rv = root.TryGetProperty("metadata", out var mEl) && mEl.TryGetProperty("resourceVersion", out var rvEl)
            ? rvEl.GetString()
            : null;

        return Results.Ok(new
        {
            kind = kind.ToLowerInvariant(),
            name,
            @namespace,
            resourceVersion = rv,
            yaml = KubernetesMappingHelpers.SerializeRawJsonWithoutManagedFields(rawJson)
        });
    }

    private static async Task<IResult> ApplyCustomResourceYamlAsync(
        string group,
        string version,
        string plural,
        string name,
        string? @namespace,
        YamlApplyRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Yaml))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "YAML_EMPTY", "YAML payload must not be empty.");
        }

        var byteCount = Encoding.UTF8.GetByteCount(request.Yaml);
        if (byteCount > YamlApplyService.MaxYamlBytes)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "YAML_TOO_LARGE",
                $"YAML payload exceeds maximum allowed size of {YamlApplyService.MaxYamlBytes} bytes.");
        }

        var itemPath = BuildCustomResourceItemPath(group, version, plural, name, @namespace);
        var root = ParseYamlDocument(request.Yaml);

        if (!root.Children.TryGetValue(new YamlScalarNode("metadata"), out var metaNode) ||
            metaNode is not YamlMappingNode metaMap)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_MISSING_METADATA",
                "YAML must include a 'metadata' object.");
        }

        var yamlName = GetScalar(metaMap, "name");
        if (!string.Equals(yamlName, name, StringComparison.Ordinal))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "IMMUTABLE_IDENTITY_MISMATCH",
                $"YAML 'metadata.name' ('{yamlName ?? "<missing>"}') must match '{name}'.");
        }

        var yamlKind = GetScalar(root, "kind") ?? plural;
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var serverJson = await SendK8sRequestAsync(client, HttpMethod.Get, itemPath, null, ct);
        var serverYaml = KubernetesMappingHelpers.SerializeRawJsonWithoutManagedFields(serverJson);
        string? serverRv = null;
        string? serverUid = null;
        string? serverCreated = null;
        long? serverGen = null;

        using (var sDoc = JsonDocument.Parse(serverJson))
        {
            if (sDoc.RootElement.TryGetProperty("metadata", out var sMeta))
            {
                if (sMeta.TryGetProperty("resourceVersion", out var rvEl)) serverRv = rvEl.GetString();
                if (sMeta.TryGetProperty("uid", out var uidEl)) serverUid = uidEl.GetString();
                if (sMeta.TryGetProperty("creationTimestamp", out var ctEl)) serverCreated = ctEl.GetString();
                if (sMeta.TryGetProperty("generation", out var genEl) && genEl.TryGetInt64(out var g)) serverGen = g;
            }
        }

        if (!string.IsNullOrWhiteSpace(request.ResourceVersion) &&
            !string.Equals(request.ResourceVersion, serverRv, StringComparison.Ordinal))
        {
            return Results.Conflict(new YamlConflictDetails(
                "K8S_CONFLICT",
                $"Custom resource '{plural}/{name}' was modified on the server. Reload and merge your changes.",
                serverRv,
                serverGen,
                serverYaml,
                []));
        }

        var jsonObj = YamlNodeToJsonNode(root) as JsonObject ?? new JsonObject();
        jsonObj.Remove("status");
        if (jsonObj["metadata"] is not JsonObject metaJson)
        {
            metaJson = new JsonObject();
            jsonObj["metadata"] = metaJson;
        }
        metaJson.Remove("managedFields");
        metaJson.Remove("generation");
        if (!string.IsNullOrEmpty(serverRv)) metaJson["resourceVersion"] = serverRv;
        if (!string.IsNullOrEmpty(serverUid)) metaJson["uid"] = serverUid;
        if (!string.IsNullOrEmpty(serverCreated)) metaJson["creationTimestamp"] = serverCreated;

        var query = request.DryRun ? "?fieldManager=vela&dryRun=All" : "?fieldManager=vela";
        try
        {
            var respBody = await SendK8sRequestAsync(client, HttpMethod.Put, $"{itemPath}{query}", jsonObj.ToJsonString(), ct);
            var appliedYaml = KubernetesMappingHelpers.SerializeRawJsonWithoutManagedFields(respBody);
            string? appliedRv = null;
            using (var rDoc = JsonDocument.Parse(respBody))
            {
                if (rDoc.RootElement.TryGetProperty("metadata", out var rm) && rm.TryGetProperty("resourceVersion", out var rrv))
                {
                    appliedRv = rrv.GetString();
                }
            }

            if (!request.DryRun)
            {
                await audit.AppendAsync(new AuditEntryRequest(
                    user.UserId, user.Username, user.K8sGroups, AuditActions.YamlApply,
                    yamlKind, @namespace, name,
                    new { group, version, plural, dryRun = false, byteCount },
                    "success", StatusCodes.Status200OK, null,
                    httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            }

            return Results.Ok(new YamlApplyResponse(
                yamlKind.ToLowerInvariant(),
                name,
                @namespace,
                appliedRv,
                request.DryRun,
                appliedYaml,
                []));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            if (!request.DryRun)
            {
                await audit.AppendAsync(new AuditEntryRequest(
                    user.UserId, user.Username, user.K8sGroups, AuditActions.YamlApply,
                    yamlKind, @namespace, name,
                    new { group, version, plural, byteCount },
                    code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                    httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            }
            throw;
        }
    }

    private static async Task<IResult> CreateCustomResourceYamlAsync(
        string group,
        string version,
        string plural,
        string? @namespace,
        YamlCreateRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Yaml))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "YAML_EMPTY", "YAML payload must not be empty.");
        }

        var byteCount = Encoding.UTF8.GetByteCount(request.Yaml);
        if (byteCount > YamlApplyService.MaxYamlBytes)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "YAML_TOO_LARGE",
                $"YAML payload exceeds maximum allowed size of {YamlApplyService.MaxYamlBytes} bytes.");
        }

        var root = ParseYamlDocument(request.Yaml);
        if (!root.Children.TryGetValue(new YamlScalarNode("metadata"), out var metaNode) ||
            metaNode is not YamlMappingNode metaMap)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_MISSING_METADATA",
                "YAML must include a 'metadata' object.");
        }

        var name = GetScalar(metaMap, "name");
        if (string.IsNullOrWhiteSpace(name))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "YAML_MISSING_NAME",
                "YAML must include 'metadata.name'.");
        }

        var effectiveNs = string.IsNullOrWhiteSpace(@namespace) ? GetScalar(metaMap, "namespace") : @namespace.Trim();
        var collectionPath = BuildCustomResourceCollectionPath(group, version, plural, effectiveNs);
        var yamlKind = GetScalar(root, "kind") ?? plural;

        var jsonObj = YamlNodeToJsonNode(root) as JsonObject ?? new JsonObject();
        jsonObj.Remove("status");
        if (!jsonObj.ContainsKey("apiVersion"))
        {
            jsonObj["apiVersion"] = $"{group}/{version}";
        }
        if (jsonObj["metadata"] is JsonObject metaJson)
        {
            metaJson.Remove("managedFields");
            metaJson.Remove("resourceVersion");
            metaJson.Remove("uid");
            metaJson.Remove("creationTimestamp");
            metaJson.Remove("generation");
            if (!string.IsNullOrWhiteSpace(effectiveNs))
            {
                metaJson["namespace"] = effectiveNs;
            }
        }

        var query = request.DryRun ? "?fieldManager=vela&dryRun=All" : "?fieldManager=vela";
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            var respBody = await SendK8sRequestAsync(client, HttpMethod.Post, $"{collectionPath}{query}", jsonObj.ToJsonString(), ct);
            var createdYaml = KubernetesMappingHelpers.SerializeRawJsonWithoutManagedFields(respBody);
            string? createdRv = null;
            using (var rDoc = JsonDocument.Parse(respBody))
            {
                if (rDoc.RootElement.TryGetProperty("metadata", out var rm) && rm.TryGetProperty("resourceVersion", out var rrv))
                {
                    createdRv = rrv.GetString();
                }
            }

            if (!request.DryRun)
            {
                await audit.AppendAsync(new AuditEntryRequest(
                    user.UserId, user.Username, user.K8sGroups, AuditActions.YamlCreate,
                    yamlKind, effectiveNs, name,
                    new { group, version, plural, dryRun = false, byteCount, resourceVersion = createdRv },
                    "success", StatusCodes.Status201Created, null,
                    httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            }

            return Results.Ok(new YamlCreateResponse(
                yamlKind.ToLowerInvariant(),
                name,
                effectiveNs,
                createdRv,
                request.DryRun,
                createdYaml));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            if (!request.DryRun)
            {
                await audit.AppendAsync(new AuditEntryRequest(
                    user.UserId, user.Username, user.K8sGroups, AuditActions.YamlCreate,
                    yamlKind, effectiveNs, name,
                    new { group, version, plural, byteCount },
                    code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                    httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            }
            throw;
        }
    }

    private static async Task<IResult> DeleteCustomResourceAsync(
        string group,
        string version,
        string plural,
        string name,
        string? @namespace,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var itemPath = BuildCustomResourceItemPath(group, version, plural, name, @namespace);
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            await SendK8sRequestAsync(client, HttpMethod.Delete, itemPath, null, ct);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.Delete,
                plural, @namespace, name, new { group, version, plural },
                "success", StatusCodes.Status200OK, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

            return Results.Ok(new DeleteResourceResponse(plural, name, @namespace, "Deleted"));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.Delete,
                plural, @namespace, name, new { group, version, plural },
                code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static string BuildCustomResourceCollectionPath(string group, string version, string plural, string? @namespace)
    {
        ValidateSegment(group, nameof(group));
        ValidateSegment(version, nameof(version));
        ValidateSegment(plural, nameof(plural));

        if (!string.IsNullOrWhiteSpace(@namespace))
        {
            var ns = @namespace.Trim();
            ValidateSegment(ns, nameof(@namespace));
            return $"/apis/{group}/{version}/namespaces/{ns}/{plural}";
        }

        return $"/apis/{group}/{version}/{plural}";
    }

    private static string BuildCustomResourceItemPath(string group, string version, string plural, string name, string? @namespace)
    {
        ValidateSegment(name, nameof(name));
        return $"{BuildCustomResourceCollectionPath(group, version, plural, @namespace)}/{name}";
    }

    private static void ValidateSegment(string value, string paramName)
    {
        if (string.IsNullOrWhiteSpace(value) || value.Contains("..", StringComparison.Ordinal) || !SafeSegmentRegex().IsMatch(value))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_RESOURCE_PATH",
                $"Invalid '{paramName}' path segment '{value}'.");
        }
    }

    private static async Task<string> SendK8sRequestAsync(
        IKubernetes client,
        HttpMethod method,
        string relativePathAndQuery,
        string? jsonBody,
        CancellationToken ct)
    {
        var concreteClient = (k8s.Kubernetes)client;
        var baseUri = concreteClient.BaseUri.ToString().TrimEnd('/');
        using var req = new HttpRequestMessage(method, $"{baseUri}{relativePathAndQuery}");
        if (jsonBody is not null)
        {
            req.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
        }
        if (concreteClient.Credentials is not null)
        {
            await concreteClient.Credentials.ProcessHttpRequestAsync(req, ct);
        }

        using var resp = await concreteClient.HttpClient.SendAsync(req, ct);
        var respBody = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new HttpOperationException($"Kubernetes {method} returned {(int)resp.StatusCode}")
            {
                Response = new HttpResponseMessageWrapper(resp, respBody)
            };
        }

        return respBody;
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

    private static string? GetScalar(YamlMappingNode map, string key) =>
        map.Children.TryGetValue(new YamlScalarNode(key), out var node) && node is YamlScalarNode scalar
            ? scalar.Value
            : null;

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
                    if (val is null || val == "null" || val == "~") return null;
                    if (string.Equals(val, "true", StringComparison.Ordinal)) return JsonValue.Create(true);
                    if (string.Equals(val, "false", StringComparison.Ordinal)) return JsonValue.Create(false);
                    if (long.TryParse(val, NumberStyles.Integer, CultureInfo.InvariantCulture, out var l)) return JsonValue.Create(l);
                    if (double.TryParse(val, NumberStyles.Float, CultureInfo.InvariantCulture, out var d)) return JsonValue.Create(d);
                }
                return JsonValue.Create(val ?? string.Empty);
            }
            default:
                return null;
        }
    }

    private static string GetItemName(JsonElement item) =>
        item.TryGetProperty("metadata", out var m) && m.TryGetProperty("name", out var n)
            ? n.GetString() ?? string.Empty
            : string.Empty;

    private static string GetItemCreatedAt(JsonElement item) =>
        item.TryGetProperty("metadata", out var m) && m.TryGetProperty("creationTimestamp", out var c)
            ? c.GetString() ?? string.Empty
            : string.Empty;
}
