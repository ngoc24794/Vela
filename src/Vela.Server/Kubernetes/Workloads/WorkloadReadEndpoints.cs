using k8s;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;

namespace Vela.Server.Kubernetes.Workloads;

public static class WorkloadReadEndpoints
{
    public static IEndpointRouteBuilder MapWorkloadReadEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1/namespaces/{ns}").WithTags("Workloads");

        api.MapGet("/statefulsets", ListStatefulSetsAsync);
        api.MapGet("/statefulsets/{name}", GetStatefulSetAsync);

        api.MapGet("/daemonsets", ListDaemonSetsAsync);
        api.MapGet("/daemonsets/{name}", GetDaemonSetAsync);

        api.MapGet("/replicasets", ListReplicaSetsAsync);
        api.MapGet("/replicasets/{name}", GetReplicaSetAsync);

        api.MapGet("/jobs", ListJobsAsync);
        api.MapGet("/jobs/{name}", GetJobAsync);

        api.MapGet("/cronjobs", ListCronJobsAsync);
        api.MapGet("/cronjobs/{name}", GetCronJobAsync);

        return endpoints;
    }

    private static async Task<IResult> ListStatefulSetsAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.AppsV1.ListNamespacedStatefulSetAsync(
                ns,
                continueParameter: @continue,
                labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "StatefulSet", ns, null, ct);

        var items = FilterAndSort(list.Items, q, sort);
        return Results.Ok(new
        {
            items = items.Select(WorkloadMappers.MapStatefulSetSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetStatefulSetAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var sts = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.AppsV1.ReadNamespacedStatefulSetAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "StatefulSet", ns, name, ct);

        return Results.Ok(WorkloadMappers.MapStatefulSetDetail(sts));
    }

    private static async Task<IResult> ListDaemonSetsAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.AppsV1.ListNamespacedDaemonSetAsync(
                ns,
                continueParameter: @continue,
                labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "DaemonSet", ns, null, ct);

        var items = FilterAndSort(list.Items, q, sort);
        return Results.Ok(new
        {
            items = items.Select(WorkloadMappers.MapDaemonSetSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetDaemonSetAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var ds = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.AppsV1.ReadNamespacedDaemonSetAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "DaemonSet", ns, name, ct);

        return Results.Ok(WorkloadMappers.MapDaemonSetDetail(ds));
    }

    private static async Task<IResult> ListReplicaSetsAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.AppsV1.ListNamespacedReplicaSetAsync(
                ns,
                continueParameter: @continue,
                labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "ReplicaSet", ns, null, ct);

        var items = FilterAndSort(list.Items, q, sort);
        return Results.Ok(new
        {
            items = items.Select(WorkloadMappers.MapReplicaSetSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetReplicaSetAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var rs = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.AppsV1.ReadNamespacedReplicaSetAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "ReplicaSet", ns, name, ct);

        return Results.Ok(WorkloadMappers.MapReplicaSetDetail(rs));
    }

    private static async Task<IResult> ListJobsAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.BatchV1.ListNamespacedJobAsync(
                ns,
                continueParameter: @continue,
                labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "Job", ns, null, ct);

        var items = FilterAndSort(list.Items, q, sort);
        return Results.Ok(new
        {
            items = items.Select(WorkloadMappers.MapJobSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetJobAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var job = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.BatchV1.ReadNamespacedJobAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Job", ns, name, ct);

        return Results.Ok(WorkloadMappers.MapJobDetail(job));
    }

    private static async Task<IResult> ListCronJobsAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.BatchV1.ListNamespacedCronJobAsync(
                ns,
                continueParameter: @continue,
                labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "CronJob", ns, null, ct);

        var items = FilterAndSort(list.Items, q, sort);
        return Results.Ok(new
        {
            items = items.Select(WorkloadMappers.MapCronJobSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetCronJobAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var cj = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.BatchV1.ReadNamespacedCronJobAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "CronJob", ns, name, ct);

        return Results.Ok(WorkloadMappers.MapCronJobDetail(cj));
    }

    private static IEnumerable<T> FilterAndSort<T>(
        IEnumerable<T> source,
        string? q,
        string? sort) where T : k8s.IKubernetesObject<V1ObjectMeta>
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
