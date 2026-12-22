using k8s;
using k8s.Models;
using Microsoft.AspNetCore.Mvc;
using Vela.Server.Auth;
using Vela.Server.Errors;

namespace Vela.Server.Kubernetes.Rbac;

public static class RbacLookupFilter
{
    public static bool MatchesRoleRef(V1RoleRef? roleRef, string kind, string name) =>
        roleRef is not null &&
        string.Equals(roleRef.Kind, kind, StringComparison.Ordinal) &&
        string.Equals(roleRef.Name, name, StringComparison.Ordinal);

    public static bool MatchesSubject(IList<Rbacv1Subject>? subjects, string kind, string name, string? ns = null)
    {
        if (subjects is null || subjects.Count == 0)
        {
            return false;
        }

        foreach (var s in subjects)
        {
            if (!string.Equals(s.Kind, kind, StringComparison.Ordinal) ||
                !string.Equals(s.Name, name, StringComparison.Ordinal))
            {
                continue;
            }

            if (kind == "ServiceAccount" && !string.IsNullOrWhiteSpace(ns))
            {
                if (!string.Equals(s.NamespaceProperty, ns.Trim(), StringComparison.Ordinal))
                {
                    continue;
                }
            }

            return true;
        }

        return false;
    }
}

public static class RbacLookupEndpoints
{
    public static IEndpointRouteBuilder MapRbacLookupEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1/rbac").WithTags("RBAC Lookup");

        api.MapGet("/bindings-by-role", GetBindingsByRoleAsync);
        api.MapGet("/subject-access", GetSubjectAccessAsync);

        return endpoints;
    }

    private static async Task<IResult> GetBindingsByRoleAsync(
        [FromQuery] string? kind,
        [FromQuery] string? name,
        [FromQuery(Name = "namespace")] string? ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        CancellationToken ct)
    {
        var roleKind = kind?.Trim() ?? string.Empty;
        var roleName = name?.Trim() ?? string.Empty;

        if (roleKind is not ("Role" or "ClusterRole"))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_ROLE_KIND",
                "Query parameter 'kind' must be 'Role' or 'ClusterRole'.");
        }

        if (string.IsNullOrEmpty(roleName))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_RESOURCE_NAME",
                "Query parameter 'name' is required.");
        }

        if (roleKind == "Role" && string.IsNullOrWhiteSpace(ns))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "NAMESPACE_REQUIRED",
                "Query parameter 'namespace' is required when kind is 'Role'.");
        }

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var partialAccess = false;
        var clusterRoleBindings = new List<object>();
        if (roleKind == "ClusterRole")
        {
            var (_, denied, crbList) = await KubernetesEndpointHelpers.TryReadSectionAsync(
                () => client.RbacAuthorizationV1.ListClusterRoleBindingAsync(cancellationToken: ct));

            if (denied)
            {
                partialAccess = true;
            }
            else if (crbList?.Items is not null)
            {
                clusterRoleBindings.AddRange(crbList.Items
                    .Where(b => RbacLookupFilter.MatchesRoleRef(b.RoleRef, roleKind, roleName))
                    .Select(MapClusterRoleBindingLookup));
            }
        }

        var roleBindings = new List<object>();
        var (_, rbDenied, rbList) = await KubernetesEndpointHelpers.TryReadSectionAsync(
            () => !string.IsNullOrWhiteSpace(ns)
                ? client.RbacAuthorizationV1.ListNamespacedRoleBindingAsync(ns.Trim(), cancellationToken: ct)
                : client.RbacAuthorizationV1.ListRoleBindingForAllNamespacesAsync(cancellationToken: ct));

        if (rbDenied)
        {
            partialAccess = true;
        }
        else if (rbList?.Items is not null)
        {
            roleBindings.AddRange(rbList.Items
                .Where(b => RbacLookupFilter.MatchesRoleRef(b.RoleRef, roleKind, roleName))
                .Select(MapRoleBindingLookup));
        }

        return Results.Ok(new
        {
            roleBindings,
            clusterRoleBindings,
            partialAccess
        });
    }

    private static async Task<IResult> GetSubjectAccessAsync(
        [FromQuery] string? kind,
        [FromQuery] string? name,
        [FromQuery(Name = "namespace")] string? ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        CancellationToken ct)
    {
        var subjectKind = kind?.Trim() ?? string.Empty;
        var subjectName = name?.Trim() ?? string.Empty;

        if (subjectKind is not ("User" or "Group" or "ServiceAccount"))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_SUBJECT_KIND",
                "Query parameter 'kind' must be 'User', 'Group', or 'ServiceAccount'.");
        }

        if (string.IsNullOrEmpty(subjectName))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_SUBJECT",
                "Query parameter 'name' is required.");
        }

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var partialAccess = false;
        var (_, crbDenied, crbList) = await KubernetesEndpointHelpers.TryReadSectionAsync(
            () => client.RbacAuthorizationV1.ListClusterRoleBindingAsync(cancellationToken: ct));

        var clusterRoleBindings = new List<object>();
        if (crbDenied)
        {
            partialAccess = true;
        }
        else if (crbList?.Items is not null)
        {
            clusterRoleBindings.AddRange(crbList.Items
                .Where(b => RbacLookupFilter.MatchesSubject(b.Subjects, subjectKind, subjectName, ns))
                .Select(MapClusterRoleBindingLookup));
        }

        var (_, rbDenied, rbList) = await KubernetesEndpointHelpers.TryReadSectionAsync(
            () => !string.IsNullOrWhiteSpace(ns) && subjectKind != "ServiceAccount"
                ? client.RbacAuthorizationV1.ListNamespacedRoleBindingAsync(ns.Trim(), cancellationToken: ct)
                : client.RbacAuthorizationV1.ListRoleBindingForAllNamespacesAsync(cancellationToken: ct));

        var roleBindings = new List<object>();
        if (rbDenied)
        {
            partialAccess = true;
        }
        else if (rbList?.Items is not null)
        {
            roleBindings.AddRange(rbList.Items
                .Where(b => RbacLookupFilter.MatchesSubject(b.Subjects, subjectKind, subjectName, ns))
                .Select(MapRoleBindingLookup));
        }

        return Results.Ok(new
        {
            roleBindings,
            clusterRoleBindings,
            partialAccess
        });
    }

    private static object MapRoleBindingLookup(V1RoleBinding rb) => new
    {
        name = rb.Metadata?.Name ?? string.Empty,
        @namespace = rb.Metadata?.NamespaceProperty ?? string.Empty,
        roleRef = new
        {
            kind = rb.RoleRef?.Kind,
            name = rb.RoleRef?.Name,
            apiGroup = rb.RoleRef?.ApiGroup
        },
        subjects = (rb.Subjects ?? []).Select(s => new
        {
            kind = s.Kind,
            name = s.Name,
            @namespace = s.NamespaceProperty
        }).ToArray(),
        createdAt = rb.Metadata?.CreationTimestamp
    };

    private static object MapClusterRoleBindingLookup(V1ClusterRoleBinding crb) => new
    {
        name = crb.Metadata?.Name ?? string.Empty,
        roleRef = new
        {
            kind = crb.RoleRef?.Kind,
            name = crb.RoleRef?.Name,
            apiGroup = crb.RoleRef?.ApiGroup
        },
        subjects = (crb.Subjects ?? []).Select(s => new
        {
            kind = s.Kind,
            name = s.Name,
            @namespace = s.NamespaceProperty
        }).ToArray(),
        createdAt = crb.Metadata?.CreationTimestamp
    };
}
