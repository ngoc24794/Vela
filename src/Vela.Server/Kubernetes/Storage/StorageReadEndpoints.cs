using k8s;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;

namespace Vela.Server.Kubernetes.Storage;

public static class StorageReadEndpoints
{
    public static IEndpointRouteBuilder MapStorageReadEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1").WithTags("Storage");

        api.MapGet("/namespaces/{ns}/persistentvolumeclaims", ListPvcsAsync);
        api.MapGet("/namespaces/{ns}/persistentvolumeclaims/{name}", GetPvcAsync);

        api.MapGet("/persistentvolumes", ListPvsAsync);
        api.MapGet("/persistentvolumes/{name}", GetPvAsync);

        api.MapGet("/storageclasses", ListStorageClassesAsync);
        api.MapGet("/storageclasses/{name}", GetStorageClassAsync);

        return endpoints;
    }

    private static async Task<IResult> ListPvcsAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ListNamespacedPersistentVolumeClaimAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "PersistentVolumeClaim", ns, null, ct);

        return Results.Ok(new
        {
            items = FilterAndSort(list.Items, q, sort).Select(StorageMappers.MapPvcSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetPvcAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ReadNamespacedPersistentVolumeClaimAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "PersistentVolumeClaim", ns, name, ct);

        return Results.Ok(StorageMappers.MapPvcDetail(item));
    }

    private static async Task<IResult> ListPvsAsync(
        HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ListPersistentVolumeAsync(
                continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "PersistentVolume", null, null, ct);

        return Results.Ok(new
        {
            items = FilterAndSort(list.Items, q, sort).Select(StorageMappers.MapPvSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetPvAsync(
        string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ReadPersistentVolumeAsync(name, cancellationToken: ct),
            httpContext, user, audit, "PersistentVolume", null, name, ct);

        return Results.Ok(StorageMappers.MapPvDetail(item));
    }

    private static async Task<IResult> ListStorageClassesAsync(
        HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.StorageV1.ListStorageClassAsync(
                continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "StorageClass", null, null, ct);

        return Results.Ok(new
        {
            items = FilterAndSort(list.Items, q, sort).Select(StorageMappers.MapStorageClassSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetStorageClassAsync(
        string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.StorageV1.ReadStorageClassAsync(name, cancellationToken: ct),
            httpContext, user, audit, "StorageClass", null, name, ct);

        return Results.Ok(StorageMappers.MapStorageClassDetail(item));
    }

    private static IEnumerable<T> FilterAndSort<T>(IEnumerable<T> source, string? q, string? sort)
        where T : IKubernetesObject<V1ObjectMeta>
    {
        var filtered = source;
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            filtered = filtered.Where(item =>
                item.Metadata?.Name?.Contains(term, StringComparison.OrdinalIgnoreCase) ?? false);
        }

        return sort?.ToLowerInvariant() switch
        {
            "name_desc" => filtered.OrderByDescending(item => item.Metadata?.Name),
            "created_desc" => filtered.OrderByDescending(item => item.Metadata?.CreationTimestamp),
            _ => filtered.OrderBy(item => item.Metadata?.Name)
        };
    }
}
