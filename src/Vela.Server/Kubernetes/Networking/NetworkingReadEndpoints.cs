using k8s;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;

namespace Vela.Server.Kubernetes.Networking;

public static class NetworkingReadEndpoints
{
    public static IEndpointRouteBuilder MapNetworkingReadEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1").WithTags("Networking");

        api.MapGet("/namespaces/{ns}/networkpolicies", ListNetworkPoliciesAsync);
        api.MapGet("/namespaces/{ns}/networkpolicies/{name}", GetNetworkPolicyAsync);

        api.MapGet("/ingressclasses", ListIngressClassesAsync);
        api.MapGet("/ingressclasses/{name}", GetIngressClassAsync);

        api.MapGet("/namespaces/{ns}/endpoints", ListEndpointsAsync);
        api.MapGet("/namespaces/{ns}/endpoints/{name}", GetEndpointsAsync);

        api.MapGet("/namespaces/{ns}/endpointslices", ListEndpointSlicesAsync);
        api.MapGet("/namespaces/{ns}/endpointslices/{name}", GetEndpointSliceAsync);

        return endpoints;
    }

    private static async Task<IResult> ListNetworkPoliciesAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.NetworkingV1.ListNamespacedNetworkPolicyAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "NetworkPolicy", ns, null, ct);

        return Results.Ok(new
        {
            items = FilterAndSort(list.Items, q, sort).Select(NetworkingMappers.MapNetworkPolicySummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetNetworkPolicyAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.NetworkingV1.ReadNamespacedNetworkPolicyAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "NetworkPolicy", ns, name, ct);

        return Results.Ok(NetworkingMappers.MapNetworkPolicyDetail(item));
    }

    private static async Task<IResult> ListIngressClassesAsync(
        HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.NetworkingV1.ListIngressClassAsync(
                continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "IngressClass", null, null, ct);

        return Results.Ok(new
        {
            items = FilterAndSort(list.Items, q, sort).Select(NetworkingMappers.MapIngressClassSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetIngressClassAsync(
        string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.NetworkingV1.ReadIngressClassAsync(name, cancellationToken: ct),
            httpContext, user, audit, "IngressClass", null, name, ct);

        return Results.Ok(NetworkingMappers.MapIngressClassDetail(item));
    }

    private static async Task<IResult> ListEndpointsAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ListNamespacedEndpointsAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "Endpoints", ns, null, ct);

        return Results.Ok(new
        {
            items = FilterAndSort(list.Items, q, sort).Select(NetworkingMappers.MapEndpointsSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetEndpointsAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ReadNamespacedEndpointsAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Endpoints", ns, name, ct);

        return Results.Ok(NetworkingMappers.MapEndpointsDetail(item));
    }

    private static async Task<IResult> ListEndpointSlicesAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.DiscoveryV1.ListNamespacedEndpointSliceAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "EndpointSlice", ns, null, ct);

        return Results.Ok(new
        {
            items = FilterAndSort(list.Items, q, sort).Select(NetworkingMappers.MapEndpointSliceSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetEndpointSliceAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.DiscoveryV1.ReadNamespacedEndpointSliceAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "EndpointSlice", ns, name, ct);

        return Results.Ok(NetworkingMappers.MapEndpointSliceDetail(item));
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
