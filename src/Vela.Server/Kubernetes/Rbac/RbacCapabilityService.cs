using k8s;
using k8s.Autorest;
using k8s.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Vela.Server.Auth;
using Vela.Server.Data;

namespace Vela.Server.Kubernetes.Rbac;

public static class RbacRuleEvaluator
{
    public static bool Evaluate(
        IEnumerable<V1ResourceRule>? rules,
        string apiGroup,
        string resource,
        string verb,
        string? subresource = null,
        string? resourceName = null)
    {
        if (rules is null)
        {
            return false;
        }

        // Support "pods/exec" passed directly in resource when subresource is omitted.
        if (string.IsNullOrEmpty(subresource))
        {
            var slashIndex = resource.IndexOf('/');
            if (slashIndex >= 0)
            {
                subresource = resource[(slashIndex + 1)..];
                resource = resource[..slashIndex];
            }
        }

        foreach (var rule in rules)
        {
            if (MatchesRule(rule, apiGroup, resource, verb, subresource, resourceName))
            {
                return true;
            }
        }

        return false;
    }

    public static bool MatchesRule(
        V1ResourceRule rule,
        string apiGroup,
        string resource,
        string verb,
        string? subresource = null,
        string? resourceName = null)
    {
        if (!MatchesVerb(rule.Verbs, verb))
        {
            return false;
        }

        if (!MatchesApiGroup(rule.ApiGroups, apiGroup))
        {
            return false;
        }

        if (!MatchesResource(rule.Resources, resource, subresource))
        {
            return false;
        }

        if (!MatchesResourceName(rule.ResourceNames, resourceName))
        {
            return false;
        }

        return true;
    }

    private static bool MatchesVerb(IList<string>? verbs, string targetVerb)
    {
        if (verbs is null || verbs.Count == 0)
        {
            return false;
        }

        foreach (var v in verbs)
        {
            if (v == "*" || string.Equals(v, targetVerb, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        return false;
    }

    private static bool MatchesApiGroup(IList<string>? apiGroups, string targetGroup)
    {
        if (apiGroups is null || apiGroups.Count == 0)
        {
            return false;
        }

        foreach (var g in apiGroups)
        {
            if (g == "*" || string.Equals(g, targetGroup, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    private static bool MatchesResource(IList<string>? resources, string targetResource, string? targetSubresource)
    {
        if (resources is null || resources.Count == 0)
        {
            return false;
        }

        var hasSubresource = !string.IsNullOrEmpty(targetSubresource);
        var combined = hasSubresource ? $"{targetResource}/{targetSubresource}" : targetResource;

        foreach (var r in resources)
        {
            if (r == "*")
            {
                return true;
            }

            if (!hasSubresource)
            {
                if (string.Equals(r, targetResource, StringComparison.Ordinal))
                {
                    return true;
                }
            }
            else
            {
                if (string.Equals(r, combined, StringComparison.Ordinal) ||
                    string.Equals(r, $"{targetResource}/*", StringComparison.Ordinal) ||
                    string.Equals(r, $"*/{targetSubresource}", StringComparison.Ordinal))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private static bool MatchesResourceName(IList<string>? resourceNames, string? targetName)
    {
        if (resourceNames is null || resourceNames.Count == 0)
        {
            return true;
        }

        if (string.IsNullOrEmpty(targetName))
        {
            return false;
        }

        foreach (var n in resourceNames)
        {
            if (string.Equals(n, targetName, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }
}

public sealed class RbacCapabilityService
{
    private static readonly TimeSpan CacheTtl = TimeSpan.FromSeconds(20);

    private static readonly (string Key, string Group, string Resource, string[] Verbs)[] ClusterSpecs =
    [
        ("nodes", "", "nodes", ["list", "get", "create", "update", "delete"]),
        ("namespaces", "", "namespaces", ["list", "get", "create", "update", "delete"]),
        ("persistentvolumes", "", "persistentvolumes", ["list", "get", "create", "update", "delete"]),
        ("storageclasses", "storage.k8s.io", "storageclasses", ["list", "get", "create", "update", "delete"]),
        ("ingressclasses", "networking.k8s.io", "ingressclasses", ["list", "get", "create", "update", "delete"]),
        ("clusterroles", "rbac.authorization.k8s.io", "clusterroles", ["list", "get", "create", "update", "delete"]),
        ("clusterrolebindings", "rbac.authorization.k8s.io", "clusterrolebindings", ["list", "get", "create", "update", "delete"]),
        ("priorityclasses", "scheduling.k8s.io", "priorityclasses", ["list", "get", "create", "update", "delete"]),
        ("crds", "apiextensions.k8s.io", "customresourcedefinitions", ["list", "get", "create", "update", "delete"]),
    ];

    private static readonly (string Key, string Group, string Resource, string? Subresource, string[] Verbs)[] NamespacedSpecs =
    [
        ("pods", "", "pods", null, ["list", "get", "create", "update", "delete"]),
        ("pods/log", "", "pods", "log", ["get"]),
        ("pods/exec", "", "pods", "exec", ["create"]),
        ("deployments", "apps", "deployments", null, ["list", "get", "create", "update", "patch", "delete"]),
        ("deployments/scale", "apps", "deployments", "scale", ["update", "patch"]),
        ("statefulsets", "apps", "statefulsets", null, ["list", "get", "create", "update", "patch", "delete"]),
        ("statefulsets/scale", "apps", "statefulsets", "scale", ["update", "patch"]),
        ("daemonsets", "apps", "daemonsets", null, ["list", "get", "create", "update", "patch", "delete"]),
        ("replicasets", "apps", "replicasets", null, ["list", "get", "delete"]),
        ("jobs", "batch", "jobs", null, ["list", "get", "create", "update", "delete"]),
        ("cronjobs", "batch", "cronjobs", null, ["list", "get", "create", "update", "patch", "delete"]),
        ("services", "", "services", null, ["list", "get", "create", "update", "delete"]),
        ("ingresses", "networking.k8s.io", "ingresses", null, ["list", "get", "create", "update", "delete"]),
        ("networkpolicies", "networking.k8s.io", "networkpolicies", null, ["list", "get", "create", "update", "delete"]),
        ("endpoints", "", "endpoints", null, ["list", "get"]),
        ("endpointslices", "discovery.k8s.io", "endpointslices", null, ["list", "get"]),
        ("configmaps", "", "configmaps", null, ["list", "get", "create", "update", "delete"]),
        ("secrets", "", "secrets", null, ["list", "get", "create", "update", "delete"]),
        ("persistentvolumeclaims", "", "persistentvolumeclaims", null, ["list", "get", "create", "update", "delete"]),
        ("horizontalpodautoscalers", "autoscaling", "horizontalpodautoscalers", null, ["list", "get", "create", "update", "delete"]),
        ("poddisruptionbudgets", "policy", "poddisruptionbudgets", null, ["list", "get", "create", "update", "delete"]),
        ("resourcequotas", "", "resourcequotas", null, ["list", "get", "create", "update", "delete"]),
        ("limitranges", "", "limitranges", null, ["list", "get", "create", "update", "delete"]),
        ("events", "", "events", null, ["list", "get"]),
        ("serviceaccounts", "", "serviceaccounts", null, ["list", "get", "create", "update", "delete"]),
        ("roles", "rbac.authorization.k8s.io", "roles", null, ["list", "get", "create", "update", "delete"]),
        ("rolebindings", "rbac.authorization.k8s.io", "rolebindings", null, ["list", "get", "create", "update", "delete"]),
        ("leases", "coordination.k8s.io", "leases", null, ["list", "get"]),
    ];

    private readonly IKubernetesClientFactory _k8sFactory;
    private readonly IMemoryCache _cache;
    private readonly VelaDbContext _db;

    public RbacCapabilityService(
        IKubernetesClientFactory k8sFactory,
        IMemoryCache cache,
        VelaDbContext db)
    {
        _k8sFactory = k8sFactory;
        _cache = cache;
        _db = db;
    }

    public async Task<CanIResponse> CheckCanIAsync(
        VelaUserContext user,
        CanIRequest request,
        CancellationToken ct)
    {
        using var client = _k8sFactory.CreateForUser(user);
        var ssar = new V1SelfSubjectAccessReview
        {
            ApiVersion = "authorization.k8s.io/v1",
            Kind = "SelfSubjectAccessReview",
            Spec = new V1SelfSubjectAccessReviewSpec
            {
                ResourceAttributes = new V1ResourceAttributes
                {
                    Verb = request.Verb.Trim(),
                    Resource = request.Resource.Trim(),
                    Group = string.IsNullOrWhiteSpace(request.Group) ? string.Empty : request.Group.Trim(),
                    Subresource = string.IsNullOrWhiteSpace(request.Subresource) ? null : request.Subresource.Trim(),
                    NamespaceProperty = string.IsNullOrWhiteSpace(request.Namespace) ? null : request.Namespace.Trim(),
                    Name = string.IsNullOrWhiteSpace(request.Name) ? null : request.Name.Trim()
                }
            }
        };

        var result = await client.AuthorizationV1.CreateSelfSubjectAccessReviewAsync(ssar, cancellationToken: ct);
        return new CanIResponse(
            Allowed: result.Status?.Allowed ?? false,
            Denied: result.Status?.Denied ?? false,
            Reason: result.Status?.Reason,
            EvaluationError: result.Status?.EvaluationError,
            ImpersonatedUser: user.ImpersonatedUser,
            EffectiveGroups: user.EffectiveImpersonateGroups);
    }

    public async Task<CapabilitiesResponse> GetCapabilitiesAsync(
        VelaUserContext user,
        string? ns,
        CancellationToken ct)
    {
        var effectiveNs = string.IsNullOrWhiteSpace(ns) ? "default" : ns.Trim();
        var groupsKey = string.Join(",", user.EffectiveImpersonateGroups.OrderBy(g => g, StringComparer.Ordinal));
        var cacheKey = $"rbac-cap:{user.UserId}:{groupsKey}:{ns ?? ""}";

        if (_cache.TryGetValue(cacheKey, out CapabilitiesResponse? cached) && cached is not null)
        {
            return cached;
        }

        using var client = _k8sFactory.CreateForUser(user);
        var ssrr = await CreateRulesReviewAsync(client, effectiveNs, ct);
        var rules = ssrr.Status?.ResourceRules ?? [];
        var incomplete = ssrr.Status?.Incomplete ?? false;

        var cluster = new Dictionary<string, Dictionary<string, bool>>(ClusterSpecs.Length, StringComparer.Ordinal);
        foreach (var spec in ClusterSpecs)
        {
            var verbs = new Dictionary<string, bool>(spec.Verbs.Length, StringComparer.Ordinal);
            foreach (var verb in spec.Verbs)
            {
                var allowed = RbacRuleEvaluator.Evaluate(rules, spec.Group, spec.Resource, verb);
                if (!allowed && incomplete)
                {
                    allowed = await FallbackSsarAsync(client, spec.Group, spec.Resource, null, verb, null, ct);
                }

                verbs[verb] = allowed;
            }

            cluster[spec.Key] = verbs;
        }

        var namespaced = new Dictionary<string, Dictionary<string, bool>>(NamespacedSpecs.Length, StringComparer.Ordinal);
        foreach (var spec in NamespacedSpecs)
        {
            var verbs = new Dictionary<string, bool>(spec.Verbs.Length, StringComparer.Ordinal);
            foreach (var verb in spec.Verbs)
            {
                var allowed = RbacRuleEvaluator.Evaluate(rules, spec.Group, spec.Resource, verb, spec.Subresource);
                if (!allowed && incomplete)
                {
                    allowed = await FallbackSsarAsync(client, spec.Group, spec.Resource, spec.Subresource, verb, effectiveNs, ct);
                }

                verbs[verb] = allowed;
            }

            namespaced[spec.Key] = verbs;
        }

        var canListNamespaces = cluster["namespaces"]["list"];
        var isVelaAdmin = string.Equals(user.VelaRole, "vela-admin", StringComparison.Ordinal);
        var canCreateAnyYaml =
            cluster.Values.Concat(namespaced.Values).Any(v =>
                (v.TryGetValue("create", out var canCreate) && canCreate) ||
                (v.TryGetValue("update", out var canUpdate) && canUpdate)) ||
            rules.Any(r => r.Verbs?.Any(v => v == "*" || string.Equals(v, "create", StringComparison.OrdinalIgnoreCase)) == true);

        var response = new CapabilitiesResponse(
            Namespace: effectiveNs,
            ImpersonatedUser: user.ImpersonatedUser,
            EffectiveGroups: user.EffectiveImpersonateGroups,
            VelaRole: user.VelaRole,
            CanListNamespaces: canListNamespaces,
            CanManageUsers: isVelaAdmin,
            CanViewAllAudit: isVelaAdmin,
            Cluster: cluster,
            Namespaced: namespaced,
            CanCreateAnyYaml: canCreateAnyYaml);

        _cache.Set(cacheKey, response, CacheTtl);
        return response;
    }

    public async Task<MyPermissionsResponse> GetMyPermissionsAsync(
        VelaUserContext user,
        string? ns,
        CancellationToken ct)
    {
        var prefDefaultNs = await _db.UserPreferences
            .AsNoTracking()
            .Where(p => p.UserId == user.UserId)
            .Select(p => p.DefaultNamespace)
            .FirstOrDefaultAsync(ct);

        var effectiveNs = !string.IsNullOrWhiteSpace(ns)
            ? ns.Trim()
            : (!string.IsNullOrWhiteSpace(prefDefaultNs) ? prefDefaultNs.Trim() : "default");

        using var client = _k8sFactory.CreateForUser(user);
        var ssrr = await CreateRulesReviewAsync(client, effectiveNs, ct);

        var resourceRules = (ssrr.Status?.ResourceRules ?? [])
            .Select(r => new ResourceRuleDto(
                r.ApiGroups ?? [],
                r.Resources ?? [],
                r.Verbs ?? [],
                r.ResourceNames ?? []))
            .ToList();

        var nonResourceRules = (ssrr.Status?.NonResourceRules ?? [])
            .Select(r => new NonResourceRuleDto(
                r.NonResourceURLs ?? [],
                r.Verbs ?? []))
            .ToList();

        IReadOnlyList<string> accessibleNamespaces;
        try
        {
            var nsList = await client.CoreV1.ListNamespaceAsync(cancellationToken: ct);
            accessibleNamespaces = nsList.Items
                .Select(n => n.Metadata?.Name)
                .Where(n => !string.IsNullOrWhiteSpace(n))
                .Cast<string>()
                .OrderBy(n => n, StringComparer.Ordinal)
                .ToList();
        }
        catch (HttpOperationException ex) when ((int?)ex.Response?.StatusCode == StatusCodes.Status403Forbidden)
        {
            accessibleNamespaces = !string.IsNullOrWhiteSpace(prefDefaultNs)
                ? [prefDefaultNs.Trim()]
                : [];
        }

        return new MyPermissionsResponse(
            ImpersonatedUser: user.ImpersonatedUser,
            EffectiveGroups: user.EffectiveImpersonateGroups,
            VelaRole: user.VelaRole,
            Namespace: effectiveNs,
            Incomplete: ssrr.Status?.Incomplete ?? false,
            ResourceRules: resourceRules,
            NonResourceRules: nonResourceRules,
            AccessibleNamespaces: accessibleNamespaces);
    }

    private static async Task<V1SelfSubjectRulesReview> CreateRulesReviewAsync(
        IKubernetes client,
        string effectiveNs,
        CancellationToken ct)
    {
        var review = new V1SelfSubjectRulesReview
        {
            ApiVersion = "authorization.k8s.io/v1",
            Kind = "SelfSubjectRulesReview",
            Spec = new V1SelfSubjectRulesReviewSpec
            {
                NamespaceProperty = effectiveNs
            }
        };

        return await client.AuthorizationV1.CreateSelfSubjectRulesReviewAsync(review, cancellationToken: ct);
    }

    private static async Task<bool> FallbackSsarAsync(
        IKubernetes client,
        string apiGroup,
        string resource,
        string? subresource,
        string verb,
        string? ns,
        CancellationToken ct)
    {
        var ssar = new V1SelfSubjectAccessReview
        {
            ApiVersion = "authorization.k8s.io/v1",
            Kind = "SelfSubjectAccessReview",
            Spec = new V1SelfSubjectAccessReviewSpec
            {
                ResourceAttributes = new V1ResourceAttributes
                {
                    Group = apiGroup,
                    Resource = resource,
                    Subresource = subresource,
                    Verb = verb,
                    NamespaceProperty = ns
                }
            }
        };

        var result = await client.AuthorizationV1.CreateSelfSubjectAccessReviewAsync(ssar, cancellationToken: ct);
        return result.Status?.Allowed ?? false;
    }
}

public sealed record CanIRequest(
    string Verb,
    string Resource,
    string? Group = null,
    string? Subresource = null,
    string? Namespace = null,
    string? Name = null);

public sealed record CanIResponse(
    bool Allowed,
    bool Denied,
    string? Reason,
    string? EvaluationError,
    string ImpersonatedUser,
    IReadOnlyList<string> EffectiveGroups);

public sealed record CapabilitiesResponse(
    string Namespace,
    string ImpersonatedUser,
    IReadOnlyList<string> EffectiveGroups,
    string VelaRole,
    bool CanListNamespaces,
    bool CanManageUsers,
    bool CanViewAllAudit,
    IReadOnlyDictionary<string, Dictionary<string, bool>> Cluster,
    IReadOnlyDictionary<string, Dictionary<string, bool>> Namespaced,
    bool CanCreateAnyYaml);

public sealed record ResourceRuleDto(
    IList<string> ApiGroups,
    IList<string> Resources,
    IList<string> Verbs,
    IList<string> ResourceNames);

public sealed record NonResourceRuleDto(
    IList<string> NonResourceURLs,
    IList<string> Verbs);

public sealed record MyPermissionsResponse(
    string ImpersonatedUser,
    IReadOnlyList<string> EffectiveGroups,
    string VelaRole,
    string Namespace,
    bool Incomplete,
    IReadOnlyList<ResourceRuleDto> ResourceRules,
    IReadOnlyList<NonResourceRuleDto> NonResourceRules,
    IReadOnlyList<string> AccessibleNamespaces);
