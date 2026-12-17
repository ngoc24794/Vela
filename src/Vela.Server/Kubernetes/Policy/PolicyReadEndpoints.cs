using k8s;
using Vela.Server.Audit;
using Vela.Server.Auth;

namespace Vela.Server.Kubernetes.Policy;

public static class PolicyReadEndpoints
{
    public static IEndpointRouteBuilder MapPolicyReadEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1/namespaces/{ns}").WithTags("Policy");

        api.MapGet("/horizontalpodautoscalers", ListHpasAsync);
        api.MapGet("/horizontalpodautoscalers/{name}", GetHpaAsync);

        api.MapGet("/poddisruptionbudgets", ListPdbsAsync);
        api.MapGet("/poddisruptionbudgets/{name}", GetPdbAsync);

        api.MapGet("/resourcequotas", ListResourceQuotasAsync);
        api.MapGet("/resourcequotas/{name}", GetResourceQuotaAsync);

        api.MapGet("/limitranges", ListLimitRangesAsync);
        api.MapGet("/limitranges/{name}", GetLimitRangeAsync);

        return endpoints;
    }

    private static async Task<IResult> ListHpasAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.AutoscalingV2.ListNamespacedHorizontalPodAutoscalerAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "HorizontalPodAutoscaler", ns, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(PolicyMappers.MapHpaSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetHpaAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.AutoscalingV2.ReadNamespacedHorizontalPodAutoscalerAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "HorizontalPodAutoscaler", ns, name, ct);

        return Results.Ok(PolicyMappers.MapHpaDetail(item));
    }

    private static async Task<IResult> ListPdbsAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.PolicyV1.ListNamespacedPodDisruptionBudgetAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "PodDisruptionBudget", ns, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(PolicyMappers.MapPdbSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetPdbAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.PolicyV1.ReadNamespacedPodDisruptionBudgetAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "PodDisruptionBudget", ns, name, ct);

        return Results.Ok(PolicyMappers.MapPdbDetail(item));
    }

    private static async Task<IResult> ListResourceQuotasAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ListNamespacedResourceQuotaAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "ResourceQuota", ns, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(PolicyMappers.MapResourceQuotaSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetResourceQuotaAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ReadNamespacedResourceQuotaAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "ResourceQuota", ns, name, ct);

        return Results.Ok(PolicyMappers.MapResourceQuotaDetail(item));
    }

    private static async Task<IResult> ListLimitRangesAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ListNamespacedLimitRangeAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "LimitRange", ns, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(PolicyMappers.MapLimitRangeSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetLimitRangeAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ReadNamespacedLimitRangeAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "LimitRange", ns, name, ct);

        return Results.Ok(PolicyMappers.MapLimitRangeDetail(item));
    }
}
