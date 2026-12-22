using System.Net;
using System.Text.RegularExpressions;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Microsoft.AspNetCore.Mvc;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;

namespace Vela.Server.Kubernetes.Rbac;

public static partial class RbacMutationValidator
{
    [GeneratedRegex(@"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$", RegexOptions.CultureInvariant)]
    private static partial Regex Rfc1123SubdomainRegex();

    public static string ValidateK8sName(string? name, string fieldName = "name")
    {
        var trimmed = name?.Trim() ?? string.Empty;
        if (string.IsNullOrEmpty(trimmed) || trimmed.Length > 253 || !Rfc1123SubdomainRegex().IsMatch(trimmed))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_RESOURCE_NAME",
                $"Field '{fieldName}' must be a valid Kubernetes RFC 1123 subdomain name (lowercase alphanumeric, '-' or '.', max 253 chars).");
        }

        return trimmed;
    }

    public static IList<V1PolicyRule> ValidateAndMapRules(IReadOnlyList<PolicyRuleInput>? rules)
    {
        if (rules is null || rules.Count == 0)
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_RBAC_RULES",
                "At least one policy rule is required.");
        }

        var mapped = new List<V1PolicyRule>(rules.Count);
        foreach (var rule in rules)
        {
            var verbs = CleanList(rule.Verbs);
            if (verbs.Count == 0)
            {
                throw new VelaException(
                    StatusCodes.Status400BadRequest,
                    "INVALID_RBAC_RULES",
                    "Each policy rule must specify at least one verb.");
            }

            var resources = CleanList(rule.Resources);
            var nonResourceUrls = CleanList(rule.NonResourceURLs);
            if (resources.Count == 0 && nonResourceUrls.Count == 0)
            {
                throw new VelaException(
                    StatusCodes.Status400BadRequest,
                    "INVALID_RBAC_RULES",
                    "Each policy rule must specify at least one resource or nonResourceURL.");
            }

            var apiGroups = rule.ApiGroups is null
                ? (resources.Count > 0 ? new List<string> { "" } : null)
                : rule.ApiGroups.Select(g => g?.Trim() ?? string.Empty).Distinct(StringComparer.Ordinal).ToList();

            var resourceNames = CleanList(rule.ResourceNames);

            mapped.Add(new V1PolicyRule
            {
                ApiGroups = apiGroups,
                Resources = resources.Count > 0 ? resources : null,
                ResourceNames = resourceNames.Count > 0 ? resourceNames : null,
                NonResourceURLs = nonResourceUrls.Count > 0 ? nonResourceUrls : null,
                Verbs = verbs
            });
        }

        return mapped;
    }

    public static V1RoleRef ValidateAndMapRoleRef(RoleRefInput? roleRef, bool allowRole)
    {
        if (roleRef is null || string.IsNullOrWhiteSpace(roleRef.Kind) || string.IsNullOrWhiteSpace(roleRef.Name))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_ROLE_REF",
                "roleRef with valid 'kind' and 'name' is required.");
        }

        var kind = roleRef.Kind.Trim();
        var validKind = allowRole
            ? kind is "Role" or "ClusterRole"
            : kind == "ClusterRole";

        if (!validKind)
        {
            var expected = allowRole ? "'Role' or 'ClusterRole'" : "'ClusterRole'";
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_ROLE_REF",
                $"roleRef.kind must be {expected}.");
        }

        return new V1RoleRef
        {
            ApiGroup = "rbac.authorization.k8s.io",
            Kind = kind,
            Name = roleRef.Name.Trim()
        };
    }

    public static IList<Rbacv1Subject> ValidateAndMapSubjects(IReadOnlyList<SubjectInput>? subjects)
    {
        if (subjects is null || subjects.Count == 0)
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_SUBJECTS",
                "At least one subject is required.");
        }

        var mapped = new List<Rbacv1Subject>(subjects.Count);
        foreach (var s in subjects)
        {
            var kind = s.Kind?.Trim() ?? string.Empty;
            var name = s.Name?.Trim() ?? string.Empty;
            var ns = string.IsNullOrWhiteSpace(s.Namespace) ? null : s.Namespace.Trim();

            if (kind is not ("User" or "Group" or "ServiceAccount"))
            {
                throw new VelaException(
                    StatusCodes.Status400BadRequest,
                    "INVALID_SUBJECT",
                    "Subject kind must be 'User', 'Group', or 'ServiceAccount'.");
            }

            if (string.IsNullOrEmpty(name))
            {
                throw new VelaException(
                    StatusCodes.Status400BadRequest,
                    "INVALID_SUBJECT",
                    "Subject name is required.");
            }

            if (kind == "Group" && string.Equals(name, "system:masters", StringComparison.OrdinalIgnoreCase))
            {
                throw new VelaException(
                    StatusCodes.Status400BadRequest,
                    "FORBIDDEN_K8S_GROUP",
                    "Binding to 'system:masters' is forbidden.");
            }

            if (kind == "ServiceAccount" && ns is null)
            {
                throw new VelaException(
                    StatusCodes.Status400BadRequest,
                    "INVALID_SUBJECT",
                    "ServiceAccount subject requires 'namespace'.");
            }

            mapped.Add(new Rbacv1Subject
            {
                ApiGroup = kind == "ServiceAccount" ? "" : "rbac.authorization.k8s.io",
                Kind = kind,
                Name = name,
                NamespaceProperty = kind == "ServiceAccount" ? ns : null
            });
        }

        return mapped;
    }

    private static List<string> CleanList(IReadOnlyList<string>? items) =>
        items is null
            ? []
            : items.Where(x => !string.IsNullOrWhiteSpace(x))
                .Select(x => x.Trim())
                .Distinct(StringComparer.Ordinal)
                .ToList();
}

public static class RbacMutationEndpoints
{
    public static IEndpointRouteBuilder MapRbacMutationEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1").WithTags("RBAC Mutations");

        api.MapPost("/namespaces/{ns}/roles", CreateRoleAsync);
        api.MapPut("/namespaces/{ns}/roles/{name}", ReplaceRoleAsync);

        api.MapPost("/clusterroles", CreateClusterRoleAsync);
        api.MapPut("/clusterroles/{name}", ReplaceClusterRoleAsync);

        api.MapPost("/namespaces/{ns}/rolebindings", CreateRoleBindingAsync);
        api.MapPut("/namespaces/{ns}/rolebindings/{name}", ReplaceRoleBindingAsync);

        api.MapPost("/clusterrolebindings", CreateClusterRoleBindingAsync);
        api.MapPut("/clusterrolebindings/{name}", ReplaceClusterRoleBindingAsync);

        api.MapPost("/rbac/grant", GrantRbacAsync);

        return endpoints;
    }

    private static async Task<IResult> CreateRoleAsync(
        string ns,
        RoleUpsertRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var name = RbacMutationValidator.ValidateK8sName(request.Name);
        var rules = RbacMutationValidator.ValidateAndMapRules(request.Rules);
        var isDryRun = dryRun == true || request.DryRun;

        var body = new V1Role
        {
            ApiVersion = "rbac.authorization.k8s.io/v1",
            Kind = "Role",
            Metadata = new V1ObjectMeta
            {
                Name = name,
                NamespaceProperty = ns,
                Labels = request.Labels is null ? null : new Dictionary<string, string>(request.Labels)
            },
            Rules = rules
        };

        using var client = k8sFactory.CreateForUser(user);
        var created = await client.RbacAuthorizationV1.CreateNamespacedRoleAsync(
            body, ns, dryRun: isDryRun ? "All" : null, cancellationToken: ct);

        await AuditRbacAsync(audit, httpContext, user, AuditActions.RbacCreate, "Role", ns, name, isDryRun, ct);

        return Results.Created($"/api/v1/namespaces/{ns}/roles/{name}", new
        {
            kind = "Role",
            name = created.Metadata?.Name ?? name,
            @namespace = created.Metadata?.NamespaceProperty ?? ns,
            resourceVersion = created.Metadata?.ResourceVersion,
            dryRun = isDryRun
        });
    }

    private static async Task<IResult> ReplaceRoleAsync(
        string ns,
        string name,
        RoleUpsertRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var validName = RbacMutationValidator.ValidateK8sName(name);
        var rules = RbacMutationValidator.ValidateAndMapRules(request.Rules);
        var isDryRun = dryRun == true || request.DryRun;

        var body = new V1Role
        {
            ApiVersion = "rbac.authorization.k8s.io/v1",
            Kind = "Role",
            Metadata = new V1ObjectMeta
            {
                Name = validName,
                NamespaceProperty = ns,
                Labels = request.Labels is null ? null : new Dictionary<string, string>(request.Labels)
            },
            Rules = rules
        };

        using var client = k8sFactory.CreateForUser(user);
        var updated = await client.RbacAuthorizationV1.ReplaceNamespacedRoleAsync(
            body, validName, ns, dryRun: isDryRun ? "All" : null, cancellationToken: ct);

        await AuditRbacAsync(audit, httpContext, user, AuditActions.RbacUpdate, "Role", ns, validName, isDryRun, ct);

        return Results.Ok(new
        {
            kind = "Role",
            name = updated.Metadata?.Name ?? validName,
            @namespace = updated.Metadata?.NamespaceProperty ?? ns,
            resourceVersion = updated.Metadata?.ResourceVersion,
            dryRun = isDryRun
        });
    }

    private static async Task<IResult> CreateClusterRoleAsync(
        RoleUpsertRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var name = RbacMutationValidator.ValidateK8sName(request.Name);
        var rules = RbacMutationValidator.ValidateAndMapRules(request.Rules);
        var isDryRun = dryRun == true || request.DryRun;

        var body = new V1ClusterRole
        {
            ApiVersion = "rbac.authorization.k8s.io/v1",
            Kind = "ClusterRole",
            Metadata = new V1ObjectMeta
            {
                Name = name,
                Labels = request.Labels is null ? null : new Dictionary<string, string>(request.Labels)
            },
            Rules = rules
        };

        using var client = k8sFactory.CreateForUser(user);
        var created = await client.RbacAuthorizationV1.CreateClusterRoleAsync(
            body, dryRun: isDryRun ? "All" : null, cancellationToken: ct);

        await AuditRbacAsync(audit, httpContext, user, AuditActions.RbacCreate, "ClusterRole", null, name, isDryRun, ct);

        return Results.Created($"/api/v1/clusterroles/{name}", new
        {
            kind = "ClusterRole",
            name = created.Metadata?.Name ?? name,
            resourceVersion = created.Metadata?.ResourceVersion,
            dryRun = isDryRun
        });
    }

    private static async Task<IResult> ReplaceClusterRoleAsync(
        string name,
        RoleUpsertRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var validName = RbacMutationValidator.ValidateK8sName(name);
        var rules = RbacMutationValidator.ValidateAndMapRules(request.Rules);
        var isDryRun = dryRun == true || request.DryRun;

        var body = new V1ClusterRole
        {
            ApiVersion = "rbac.authorization.k8s.io/v1",
            Kind = "ClusterRole",
            Metadata = new V1ObjectMeta
            {
                Name = validName,
                Labels = request.Labels is null ? null : new Dictionary<string, string>(request.Labels)
            },
            Rules = rules
        };

        using var client = k8sFactory.CreateForUser(user);
        var updated = await client.RbacAuthorizationV1.ReplaceClusterRoleAsync(
            body, validName, dryRun: isDryRun ? "All" : null, cancellationToken: ct);

        await AuditRbacAsync(audit, httpContext, user, AuditActions.RbacUpdate, "ClusterRole", null, validName, isDryRun, ct);

        return Results.Ok(new
        {
            kind = "ClusterRole",
            name = updated.Metadata?.Name ?? validName,
            resourceVersion = updated.Metadata?.ResourceVersion,
            dryRun = isDryRun
        });
    }

    private static async Task<IResult> CreateRoleBindingAsync(
        string ns,
        BindingUpsertRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var name = RbacMutationValidator.ValidateK8sName(request.Name);
        var roleRef = RbacMutationValidator.ValidateAndMapRoleRef(request.RoleRef, allowRole: true);
        var subjects = RbacMutationValidator.ValidateAndMapSubjects(request.Subjects);
        var isDryRun = dryRun == true || request.DryRun;

        var body = new V1RoleBinding
        {
            ApiVersion = "rbac.authorization.k8s.io/v1",
            Kind = "RoleBinding",
            Metadata = new V1ObjectMeta { Name = name, NamespaceProperty = ns },
            RoleRef = roleRef,
            Subjects = subjects
        };

        using var client = k8sFactory.CreateForUser(user);
        var created = await client.RbacAuthorizationV1.CreateNamespacedRoleBindingAsync(
            body, ns, dryRun: isDryRun ? "All" : null, cancellationToken: ct);

        await AuditRbacAsync(audit, httpContext, user, AuditActions.RbacCreate, "RoleBinding", ns, name, isDryRun, ct);

        return Results.Created($"/api/v1/namespaces/{ns}/rolebindings/{name}", new
        {
            kind = "RoleBinding",
            name = created.Metadata?.Name ?? name,
            @namespace = created.Metadata?.NamespaceProperty ?? ns,
            resourceVersion = created.Metadata?.ResourceVersion,
            dryRun = isDryRun
        });
    }

    private static async Task<IResult> ReplaceRoleBindingAsync(
        string ns,
        string name,
        BindingUpsertRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var validName = RbacMutationValidator.ValidateK8sName(name);
        var roleRef = RbacMutationValidator.ValidateAndMapRoleRef(request.RoleRef, allowRole: true);
        var subjects = RbacMutationValidator.ValidateAndMapSubjects(request.Subjects);
        var isDryRun = dryRun == true || request.DryRun;

        using var client = k8sFactory.CreateForUser(user);
        var existing = await client.RbacAuthorizationV1.ReadNamespacedRoleBindingAsync(validName, ns, cancellationToken: ct);
        if (!string.Equals(existing.RoleRef?.Kind, roleRef.Kind, StringComparison.Ordinal) ||
            !string.Equals(existing.RoleRef?.Name, roleRef.Name, StringComparison.Ordinal))
        {
            throw new VelaException(
                StatusCodes.Status409Conflict,
                "IMMUTABLE_ROLE_REF",
                "RoleBinding roleRef is immutable; delete and recreate the binding to change roleRef.");
        }

        var body = new V1RoleBinding
        {
            ApiVersion = "rbac.authorization.k8s.io/v1",
            Kind = "RoleBinding",
            Metadata = new V1ObjectMeta
            {
                Name = validName,
                NamespaceProperty = ns,
                ResourceVersion = existing.Metadata?.ResourceVersion
            },
            RoleRef = roleRef,
            Subjects = subjects
        };

        var updated = await client.RbacAuthorizationV1.ReplaceNamespacedRoleBindingAsync(
            body, validName, ns, dryRun: isDryRun ? "All" : null, cancellationToken: ct);

        await AuditRbacAsync(audit, httpContext, user, AuditActions.RbacUpdate, "RoleBinding", ns, validName, isDryRun, ct);

        return Results.Ok(new
        {
            kind = "RoleBinding",
            name = updated.Metadata?.Name ?? validName,
            @namespace = updated.Metadata?.NamespaceProperty ?? ns,
            resourceVersion = updated.Metadata?.ResourceVersion,
            dryRun = isDryRun
        });
    }

    private static async Task<IResult> CreateClusterRoleBindingAsync(
        BindingUpsertRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var name = RbacMutationValidator.ValidateK8sName(request.Name);
        var roleRef = RbacMutationValidator.ValidateAndMapRoleRef(request.RoleRef, allowRole: false);
        var subjects = RbacMutationValidator.ValidateAndMapSubjects(request.Subjects);
        var isDryRun = dryRun == true || request.DryRun;

        var body = new V1ClusterRoleBinding
        {
            ApiVersion = "rbac.authorization.k8s.io/v1",
            Kind = "ClusterRoleBinding",
            Metadata = new V1ObjectMeta { Name = name },
            RoleRef = roleRef,
            Subjects = subjects
        };

        using var client = k8sFactory.CreateForUser(user);
        var created = await client.RbacAuthorizationV1.CreateClusterRoleBindingAsync(
            body, dryRun: isDryRun ? "All" : null, cancellationToken: ct);

        await AuditRbacAsync(audit, httpContext, user, AuditActions.RbacCreate, "ClusterRoleBinding", null, name, isDryRun, ct);

        return Results.Created($"/api/v1/clusterrolebindings/{name}", new
        {
            kind = "ClusterRoleBinding",
            name = created.Metadata?.Name ?? name,
            resourceVersion = created.Metadata?.ResourceVersion,
            dryRun = isDryRun
        });
    }

    private static async Task<IResult> ReplaceClusterRoleBindingAsync(
        string name,
        BindingUpsertRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var validName = RbacMutationValidator.ValidateK8sName(name);
        var roleRef = RbacMutationValidator.ValidateAndMapRoleRef(request.RoleRef, allowRole: false);
        var subjects = RbacMutationValidator.ValidateAndMapSubjects(request.Subjects);
        var isDryRun = dryRun == true || request.DryRun;

        using var client = k8sFactory.CreateForUser(user);
        var existing = await client.RbacAuthorizationV1.ReadClusterRoleBindingAsync(validName, cancellationToken: ct);
        if (!string.Equals(existing.RoleRef?.Kind, roleRef.Kind, StringComparison.Ordinal) ||
            !string.Equals(existing.RoleRef?.Name, roleRef.Name, StringComparison.Ordinal))
        {
            throw new VelaException(
                StatusCodes.Status409Conflict,
                "IMMUTABLE_ROLE_REF",
                "ClusterRoleBinding roleRef is immutable; delete and recreate the binding to change roleRef.");
        }

        var body = new V1ClusterRoleBinding
        {
            ApiVersion = "rbac.authorization.k8s.io/v1",
            Kind = "ClusterRoleBinding",
            Metadata = new V1ObjectMeta
            {
                Name = validName,
                ResourceVersion = existing.Metadata?.ResourceVersion
            },
            RoleRef = roleRef,
            Subjects = subjects
        };

        var updated = await client.RbacAuthorizationV1.ReplaceClusterRoleBindingAsync(
            body, validName, dryRun: isDryRun ? "All" : null, cancellationToken: ct);

        await AuditRbacAsync(audit, httpContext, user, AuditActions.RbacUpdate, "ClusterRoleBinding", null, validName, isDryRun, ct);

        return Results.Ok(new
        {
            kind = "ClusterRoleBinding",
            name = updated.Metadata?.Name ?? validName,
            resourceVersion = updated.Metadata?.ResourceVersion,
            dryRun = isDryRun
        });
    }

    private static async Task<IResult> GrantRbacAsync(
        GrantRbacRequest request,
        [FromQuery] bool? dryRun,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var scope = request.Scope?.Trim().ToLowerInvariant();
        if (scope is not ("namespace" or "cluster"))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_SCOPE",
                "Scope must be 'namespace' or 'cluster'.");
        }

        var bindingName = RbacMutationValidator.ValidateK8sName(request.BindingName, "bindingName");
        var roleRef = RbacMutationValidator.ValidateAndMapRoleRef(request.RoleRef, allowRole: scope == "namespace");
        var subjects = RbacMutationValidator.ValidateAndMapSubjects(request.Subjects);
        var isDryRun = dryRun == true || request.DryRun;
        var dryRunParam = isDryRun ? "All" : null;

        var results = new List<GrantResultItem>();
        using var client = k8sFactory.CreateForUser(user);

        if (scope == "cluster")
        {
            try
            {
                var created = await client.RbacAuthorizationV1.CreateClusterRoleBindingAsync(
                    new V1ClusterRoleBinding
                    {
                        ApiVersion = "rbac.authorization.k8s.io/v1",
                        Kind = "ClusterRoleBinding",
                        Metadata = new V1ObjectMeta { Name = bindingName },
                        RoleRef = roleRef,
                        Subjects = subjects
                    },
                    dryRun: dryRunParam,
                    cancellationToken: ct);

                results.Add(new GrantResultItem(null, bindingName, "ClusterRoleBinding", "created", null, created.Metadata?.ResourceVersion));
            }
            catch (HttpOperationException ex)
            {
                results.Add(new GrantResultItem(null, bindingName, "ClusterRoleBinding", "error", FormatK8sError(ex), null));
            }
        }
        else
        {
            var namespaces = (request.Namespaces ?? [])
                .Where(n => !string.IsNullOrWhiteSpace(n))
                .Select(n => n.Trim())
                .Distinct(StringComparer.Ordinal)
                .ToList();

            if (namespaces.Count == 0)
            {
                throw new VelaException(
                    StatusCodes.Status400BadRequest,
                    "NAMESPACE_REQUIRED",
                    "At least one namespace is required when scope is 'namespace'.");
            }

            foreach (var ns in namespaces)
            {
                try
                {
                    var created = await client.RbacAuthorizationV1.CreateNamespacedRoleBindingAsync(
                        new V1RoleBinding
                        {
                            ApiVersion = "rbac.authorization.k8s.io/v1",
                            Kind = "RoleBinding",
                            Metadata = new V1ObjectMeta { Name = bindingName, NamespaceProperty = ns },
                            RoleRef = roleRef,
                            Subjects = subjects
                        },
                        ns,
                        dryRun: dryRunParam,
                        cancellationToken: ct);

                    results.Add(new GrantResultItem(ns, bindingName, "RoleBinding", "created", null, created.Metadata?.ResourceVersion));
                }
                catch (HttpOperationException ex)
                {
                    results.Add(new GrantResultItem(ns, bindingName, "RoleBinding", "error", FormatK8sError(ex), null));
                }
            }
        }

        var createdCount = results.Count(r => r.Status == "created");
        var errorCount = results.Count(r => r.Status == "error");

        await audit.AppendAsync(new AuditEntryRequest(
            user.UserId,
            user.Username,
            user.K8sGroups,
            AuditActions.RbacGrant,
            scope == "cluster" ? "ClusterRoleBinding" : "RoleBinding",
            null,
            bindingName,
            new
            {
                scope,
                roleRef = new { roleRef.Kind, roleRef.Name },
                subjectCount = subjects.Count,
                createdCount,
                errorCount,
                dryRun = isDryRun
            },
            errorCount == 0 ? "success" : (createdCount > 0 ? "partial" : "error"),
            null,
            null,
            httpContext.Connection.RemoteIpAddress?.ToString(),
            httpContext.TraceIdentifier), ct);

        return Results.Ok(new { dryRun = isDryRun, results });
    }

    private static string FormatK8sError(HttpOperationException ex)
    {
        var status = (int?)ex.Response?.StatusCode ?? 500;
        if (status == (int)HttpStatusCode.Forbidden)
        {
            var denial = GlobalExceptionHandler.TryParseK8sDenial(ex.Response?.Content);
            return denial is not null
                ? $"Forbidden: cannot {denial.Verb} {denial.Resource}"
                : "Forbidden (403)";
        }

        if (status == (int)HttpStatusCode.Conflict)
        {
            return "Already exists (409)";
        }

        return $"Kubernetes API returned HTTP {status}";
    }

    private static Task AuditRbacAsync(
        IAuditService audit,
        HttpContext httpContext,
        VelaUserContext user,
        string action,
        string kind,
        string? ns,
        string name,
        bool isDryRun,
        CancellationToken ct) =>
        audit.AppendAsync(new AuditEntryRequest(
            user.UserId,
            user.Username,
            user.K8sGroups,
            action,
            kind,
            ns,
            name,
            new { dryRun = isDryRun },
            "success",
            null,
            null,
            httpContext.Connection.RemoteIpAddress?.ToString(),
            httpContext.TraceIdentifier), ct);
}

public sealed record PolicyRuleInput(
    IReadOnlyList<string>? ApiGroups,
    IReadOnlyList<string>? Resources,
    IReadOnlyList<string>? Verbs,
    IReadOnlyList<string>? ResourceNames = null,
    IReadOnlyList<string>? NonResourceURLs = null);

public sealed record RoleUpsertRequest(
    string Name,
    IReadOnlyDictionary<string, string>? Labels = null,
    IReadOnlyList<PolicyRuleInput>? Rules = null,
    bool DryRun = false);

public sealed record RoleRefInput(string Kind, string Name);

public sealed record SubjectInput(string Kind, string Name, string? Namespace = null);

public sealed record BindingUpsertRequest(
    string Name,
    RoleRefInput RoleRef,
    IReadOnlyList<SubjectInput> Subjects,
    bool DryRun = false);

public sealed record GrantRbacRequest(
    string Scope,
    IReadOnlyList<string>? Namespaces,
    string BindingName,
    RoleRefInput RoleRef,
    IReadOnlyList<SubjectInput> Subjects,
    bool DryRun = false);

public sealed record GrantResultItem(
    string? Namespace,
    string Name,
    string Kind,
    string Status,
    string? Error,
    string? ResourceVersion);
