using k8s;
using Vela.Server.Audit;
using Vela.Server.Auth;

namespace Vela.Server.Kubernetes.Cluster;

public static class ClusterExtReadEndpoints
{
    public static IEndpointRouteBuilder MapClusterExtReadEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1").WithTags("ClusterExtensions");

        api.MapGet("/priorityclasses", ListPriorityClassesAsync);
        api.MapGet("/priorityclasses/{name}", GetPriorityClassAsync);

        api.MapGet("/namespaces/{ns}/leases", ListLeasesAsync);
        api.MapGet("/namespaces/{ns}/leases/{name}", GetLeaseAsync);

        return endpoints;
    }

    private static async Task<IResult> ListPriorityClassesAsync(
        HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.SchedulingV1.ListPriorityClassAsync(
                continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "PriorityClass", null, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(ClusterExtMappers.MapPriorityClassSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetPriorityClassAsync(
        string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.SchedulingV1.ReadPriorityClassAsync(name, cancellationToken: ct),
            httpContext, user, audit, "PriorityClass", null, name, ct);

        return Results.Ok(ClusterExtMappers.MapPriorityClassDetail(item));
    }

    private static async Task<IResult> ListLeasesAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoordinationV1.ListNamespacedLeaseAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "Lease", ns, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(ClusterExtMappers.MapLeaseSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetLeaseAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoordinationV1.ReadNamespacedLeaseAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Lease", ns, name, ct);

        return Results.Ok(ClusterExtMappers.MapLeaseDetail(item));
    }
}
