using k8s;
using Vela.Server.Audit;
using Vela.Server.Auth;

namespace Vela.Server.Kubernetes.Rbac;

public static class RbacReadEndpoints
{
    public static IEndpointRouteBuilder MapRbacReadEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1").WithTags("RBAC");

        api.MapGet("/namespaces/{ns}/serviceaccounts", ListServiceAccountsAsync);
        api.MapGet("/namespaces/{ns}/serviceaccounts/{name}", GetServiceAccountAsync);

        api.MapGet("/namespaces/{ns}/roles", ListRolesAsync);
        api.MapGet("/namespaces/{ns}/roles/{name}", GetRoleAsync);

        api.MapGet("/namespaces/{ns}/rolebindings", ListRoleBindingsAsync);
        api.MapGet("/namespaces/{ns}/rolebindings/{name}", GetRoleBindingAsync);

        api.MapGet("/clusterroles", ListClusterRolesAsync);
        api.MapGet("/clusterroles/{name}", GetClusterRoleAsync);

        api.MapGet("/clusterrolebindings", ListClusterRoleBindingsAsync);
        api.MapGet("/clusterrolebindings/{name}", GetClusterRoleBindingAsync);

        return endpoints;
    }

    private static async Task<IResult> ListServiceAccountsAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ListNamespacedServiceAccountAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "ServiceAccount", ns, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(RbacMappers.MapServiceAccountSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetServiceAccountAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.CoreV1.ReadNamespacedServiceAccountAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "ServiceAccount", ns, name, ct);

        return Results.Ok(RbacMappers.MapServiceAccountDetail(item));
    }

    private static async Task<IResult> ListRolesAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.RbacAuthorizationV1.ListNamespacedRoleAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "Role", ns, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(RbacMappers.MapRoleSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetRoleAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.RbacAuthorizationV1.ReadNamespacedRoleAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Role", ns, name, ct);

        return Results.Ok(RbacMappers.MapRoleDetail(item));
    }

    private static async Task<IResult> ListRoleBindingsAsync(
        string ns, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.RbacAuthorizationV1.ListNamespacedRoleBindingAsync(
                ns, continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "RoleBinding", ns, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(RbacMappers.MapRoleBindingSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetRoleBindingAsync(
        string ns, string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.RbacAuthorizationV1.ReadNamespacedRoleBindingAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "RoleBinding", ns, name, ct);

        return Results.Ok(RbacMappers.MapRoleBindingDetail(item));
    }

    private static async Task<IResult> ListClusterRolesAsync(
        HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.RbacAuthorizationV1.ListClusterRoleAsync(
                continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "ClusterRole", null, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(RbacMappers.MapClusterRoleSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetClusterRoleAsync(
        string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.RbacAuthorizationV1.ReadClusterRoleAsync(name, cancellationToken: ct),
            httpContext, user, audit, "ClusterRole", null, name, ct);

        return Results.Ok(RbacMappers.MapClusterRoleDetail(item));
    }

    private static async Task<IResult> ListClusterRoleBindingsAsync(
        HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit,
        string? labelSelector, string? q, string? sort, int? limit, string? @continue, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.RbacAuthorizationV1.ListClusterRoleBindingAsync(
                continueParameter: @continue, labelSelector: labelSelector,
                limit: KubernetesEndpointHelpers.ClampLimit(limit), cancellationToken: ct),
            httpContext, user, audit, "ClusterRoleBinding", null, null, ct);

        return Results.Ok(new
        {
            items = KubernetesEndpointHelpers.FilterAndSort(list.Items, q, sort).Select(RbacMappers.MapClusterRoleBindingSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetClusterRoleBindingAsync(
        string name, HttpContext httpContext, IKubernetesClientFactory k8sFactory, IAuditService audit, CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var item = await KubernetesEndpointHelpers.ExecuteReadAsync(
            () => client.RbacAuthorizationV1.ReadClusterRoleBindingAsync(name, cancellationToken: ct),
            httpContext, user, audit, "ClusterRoleBinding", null, name, ct);

        return Results.Ok(RbacMappers.MapClusterRoleBindingDetail(item));
    }
}
