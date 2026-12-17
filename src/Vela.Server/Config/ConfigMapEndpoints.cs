using System.Net;
using System.Text;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;
using Vela.Server.Kubernetes;

namespace Vela.Server.Config;

public static class ConfigMapEndpoints
{
    public static IEndpointRouteBuilder MapConfigMapEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1/namespaces/{ns}/configmaps").WithTags("ConfigMaps");

        api.MapGet("/", ListConfigMapsAsync);
        api.MapGet("/{name}", GetConfigMapAsync);
        api.MapPost("/", CreateConfigMapAsync);
        api.MapPut("/{name}", UpdateConfigMapAsync);
        api.MapDelete("/{name}", DeleteConfigMapAsync);

        return endpoints;
    }

    private static async Task<IResult> ListConfigMapsAsync(
        string ns,
        int? limit,
        string? @continue,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        try
        {
            var list = await client.CoreV1.ListNamespacedConfigMapAsync(
                ns,
                continueParameter: @continue,
                limit: Math.Clamp(limit ?? 250, 1, 500),
                cancellationToken: ct);

            var items = list.Items.Select(MapSummary).ToList();
            return Results.Ok(new
            {
                items,
                continueToken = list.Metadata?.ContinueProperty,
                resourceVersion = list.Metadata?.ResourceVersion
            });
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ReadDenied,
                "ConfigMap", ns, null, null, "denied", 403, "Kubernetes RBAC denied.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> GetConfigMapAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        try
        {
            var cm = await client.CoreV1.ReadNamespacedConfigMapAsync(name, ns, cancellationToken: ct);
            return Results.Ok(MapDetail(cm));
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ReadDenied,
                "ConfigMap", ns, name, null, "denied", 403, "Kubernetes RBAC denied.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> CreateConfigMapAsync(
        string ns,
        UpsertConfigMapRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        ConfigValidation.ValidateResourceName(request.Name, "ConfigMap");
        var (data, binaryData, keySizes, totalBytes) = ValidateAndBuildPayload(request.Data, request.BinaryData);

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var body = new V1ConfigMap
        {
            ApiVersion = "v1",
            Kind = "ConfigMap",
            Metadata = new V1ObjectMeta
            {
                Name = request.Name!,
                NamespaceProperty = ns
            },
            Immutable = request.Immutable ? true : null,
            Data = data,
            BinaryData = binaryData
        };

        try
        {
            var created = await client.CoreV1.CreateNamespacedConfigMapAsync(body, ns, cancellationToken: ct);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ConfigMapCreate,
                "ConfigMap", ns, request.Name!,
                new { keys = keySizes.Keys.ToArray(), totalSizeBytes = totalBytes, immutable = request.Immutable },
                "success", StatusCodes.Status201Created, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

            return Results.Created($"/api/v1/namespaces/{ns}/configmaps/{request.Name}", MapDetail(created));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ConfigMapCreate,
                "ConfigMap", ns, request.Name,
                new { keys = keySizes.Keys.ToArray(), totalSizeBytes = totalBytes },
                code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> UpdateConfigMapAsync(
        string ns,
        string name,
        UpsertConfigMapRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var (data, binaryData, keySizes, totalBytes) = ValidateAndBuildPayload(request.Data, request.BinaryData);

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            var existing = await client.CoreV1.ReadNamespacedConfigMapAsync(name, ns, cancellationToken: ct);
            if (existing.Immutable == true)
            {
                throw new VelaException(StatusCodes.Status422UnprocessableEntity, "IMMUTABLE_RESOURCE",
                    $"ConfigMap '{ns}/{name}' is immutable and cannot be updated.");
            }

            if (!string.IsNullOrWhiteSpace(request.ResourceVersion) &&
                !string.Equals(request.ResourceVersion, existing.Metadata?.ResourceVersion, StringComparison.Ordinal))
            {
                await audit.AppendAsync(new AuditEntryRequest(
                    user.UserId, user.Username, user.K8sGroups, AuditActions.ConfigMapUpdate,
                    "ConfigMap", ns, name, new { conflict = true },
                    "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.",
                    httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
                throw new VelaException(StatusCodes.Status409Conflict, "K8S_CONFLICT",
                    "ConfigMap was modified concurrently. Reload before updating.");
            }

            existing.Data = data;
            existing.BinaryData = binaryData;
            if (request.Immutable)
            {
                existing.Immutable = true;
            }

            var updated = await client.CoreV1.ReplaceNamespacedConfigMapAsync(existing, name, ns, cancellationToken: ct);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ConfigMapUpdate,
                "ConfigMap", ns, name,
                new { keys = keySizes.Keys.ToArray(), totalSizeBytes = totalBytes, immutable = updated.Immutable == true },
                "success", StatusCodes.Status200OK, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

            return Results.Ok(MapDetail(updated));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ConfigMapUpdate,
                "ConfigMap", ns, name,
                new { keys = keySizes.Keys.ToArray(), totalSizeBytes = totalBytes },
                code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> DeleteConfigMapAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        try
        {
            await client.CoreV1.DeleteNamespacedConfigMapAsync(name, ns, cancellationToken: ct);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.Delete,
                "ConfigMap", ns, name, null, "success", StatusCodes.Status200OK, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            return Results.Ok(new { kind = "ConfigMap", name, @namespace = ns, status = "Deleted" });
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.Delete,
                "ConfigMap", ns, name, null, code == 403 ? "denied" : "error", code,
                $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static (
        Dictionary<string, string> Data,
        Dictionary<string, byte[]> BinaryData,
        Dictionary<string, int> KeySizes,
        long TotalBytes) ValidateAndBuildPayload(
        Dictionary<string, string>? dataInput,
        Dictionary<string, string>? binaryInput)
    {
        var data = new Dictionary<string, string>(StringComparer.Ordinal);
        var binaryData = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        var keySizes = new Dictionary<string, int>(StringComparer.Ordinal);
        long totalBytes = 0;

        if (dataInput is not null)
        {
            foreach (var (k, v) in dataInput)
            {
                ConfigValidation.ValidateKeyName(k);
                var val = v ?? string.Empty;
                var len = Encoding.UTF8.GetByteCount(val);
                data[k] = val;
                keySizes[k] = len;
                totalBytes += len;
            }
        }

        if (binaryInput is not null)
        {
            foreach (var (k, b64) in binaryInput)
            {
                ConfigValidation.ValidateKeyName(k);
                if (data.ContainsKey(k))
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "DUPLICATE_KEY",
                        $"Key '{k}' cannot appear in both data and binaryData.");
                }

                byte[] bytes;
                try
                {
                    bytes = Convert.FromBase64String(b64 ?? string.Empty);
                }
                catch (FormatException)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_BASE64",
                        $"binaryData key '{k}' is not valid base64.");
                }

                binaryData[k] = bytes;
                keySizes[k] = bytes.Length;
                totalBytes += bytes.Length;
            }
        }

        if (totalBytes > ConfigValidation.MaxTotalBytes)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "CONFIGMAP_TOO_LARGE",
                $"ConfigMap total data size ({totalBytes} bytes) exceeds 1 MiB ({ConfigValidation.MaxTotalBytes} bytes) limit.");
        }

        return (data, binaryData, keySizes, totalBytes);
    }

    internal static ConfigMapSummaryDto MapSummary(V1ConfigMap cm)
    {
        var (keySizes, total) = ComputeSizes(cm);
        var keys = keySizes.Keys.OrderBy(k => k, StringComparer.Ordinal).ToArray();
        return new ConfigMapSummaryDto(
            cm.Metadata?.Name ?? string.Empty,
            cm.Metadata?.NamespaceProperty ?? string.Empty,
            keys.Length,
            keys,
            total,
            cm.Immutable == true,
            cm.Metadata?.CreationTimestamp,
            cm.Metadata?.ResourceVersion);
    }

    private static ConfigMapDetailDto MapDetail(V1ConfigMap cm)
    {
        var (keySizes, total) = ComputeSizes(cm);
        var data = cm.Data is null
            ? new Dictionary<string, string>()
            : new Dictionary<string, string>(cm.Data, StringComparer.Ordinal);
        var bin = cm.BinaryData is null
            ? new Dictionary<string, string>()
            : cm.BinaryData.ToDictionary(kv => kv.Key, kv => Convert.ToBase64String(kv.Value), StringComparer.Ordinal);

        return new ConfigMapDetailDto(
            cm.Metadata?.Name ?? string.Empty,
            cm.Metadata?.NamespaceProperty ?? string.Empty,
            data,
            bin,
            keySizes,
            total,
            cm.Immutable == true,
            cm.Metadata?.Labels is null ? new Dictionary<string, string>() : new Dictionary<string, string>(cm.Metadata.Labels),
            cm.Metadata?.Annotations is null ? new Dictionary<string, string>() : new Dictionary<string, string>(cm.Metadata.Annotations),
            cm.Metadata?.CreationTimestamp,
            cm.Metadata?.ResourceVersion);
    }

    private static (Dictionary<string, int> KeySizes, long TotalBytes) ComputeSizes(V1ConfigMap cm)
    {
        var sizes = new Dictionary<string, int>(StringComparer.Ordinal);
        long total = 0;
        if (cm.Data is not null)
        {
            foreach (var (k, v) in cm.Data)
            {
                var len = Encoding.UTF8.GetByteCount(v ?? string.Empty);
                sizes[k] = len;
                total += len;
            }
        }
        if (cm.BinaryData is not null)
        {
            foreach (var (k, v) in cm.BinaryData)
            {
                var len = v?.Length ?? 0;
                sizes[k] = len;
                total += len;
            }
        }
        return (sizes, total);
    }
}
