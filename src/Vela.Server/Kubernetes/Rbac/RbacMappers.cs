using k8s.Models;

namespace Vela.Server.Kubernetes.Rbac;

public static class RbacMappers
{
    public static object MapServiceAccountSummary(V1ServiceAccount sa) => new
    {
        name = sa.Metadata?.Name ?? string.Empty,
        @namespace = sa.Metadata?.NamespaceProperty ?? string.Empty,
        uid = sa.Metadata?.Uid,
        resourceVersion = sa.Metadata?.ResourceVersion,
        creationTimestamp = sa.Metadata?.CreationTimestamp,
        secretsCount = sa.Secrets?.Count ?? 0,
        secrets = (sa.Secrets ?? []).Select(s => s.Name).Where(n => !string.IsNullOrEmpty(n)).ToArray(),
        imagePullSecrets = (sa.ImagePullSecrets ?? []).Select(s => s.Name).Where(n => !string.IsNullOrEmpty(n)).ToArray(),
        automountServiceAccountToken = sa.AutomountServiceAccountToken,
        labels = sa.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapServiceAccountDetail(V1ServiceAccount sa) => new
    {
        name = sa.Metadata?.Name ?? string.Empty,
        @namespace = sa.Metadata?.NamespaceProperty ?? string.Empty,
        uid = sa.Metadata?.Uid,
        resourceVersion = sa.Metadata?.ResourceVersion,
        creationTimestamp = sa.Metadata?.CreationTimestamp,
        secretsCount = sa.Secrets?.Count ?? 0,
        secrets = (sa.Secrets ?? []).Select(s => s.Name).Where(n => !string.IsNullOrEmpty(n)).ToArray(),
        imagePullSecrets = (sa.ImagePullSecrets ?? []).Select(s => s.Name).Where(n => !string.IsNullOrEmpty(n)).ToArray(),
        automountServiceAccountToken = sa.AutomountServiceAccountToken,
        labels = sa.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = sa.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapRoleSummary(V1Role role) => new
    {
        name = role.Metadata?.Name ?? string.Empty,
        @namespace = role.Metadata?.NamespaceProperty ?? string.Empty,
        uid = role.Metadata?.Uid,
        resourceVersion = role.Metadata?.ResourceVersion,
        creationTimestamp = role.Metadata?.CreationTimestamp,
        ruleCount = role.Rules?.Count ?? 0,
        labels = role.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapRoleDetail(V1Role role) => new
    {
        name = role.Metadata?.Name ?? string.Empty,
        @namespace = role.Metadata?.NamespaceProperty ?? string.Empty,
        uid = role.Metadata?.Uid,
        resourceVersion = role.Metadata?.ResourceVersion,
        creationTimestamp = role.Metadata?.CreationTimestamp,
        ruleCount = role.Rules?.Count ?? 0,
        rules = MapRules(role.Rules),
        labels = role.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = role.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapRoleBindingSummary(V1RoleBinding rb) => new
    {
        name = rb.Metadata?.Name ?? string.Empty,
        @namespace = rb.Metadata?.NamespaceProperty ?? string.Empty,
        uid = rb.Metadata?.Uid,
        resourceVersion = rb.Metadata?.ResourceVersion,
        creationTimestamp = rb.Metadata?.CreationTimestamp,
        roleRef = MapRoleRef(rb.RoleRef),
        subjectCount = rb.Subjects?.Count ?? 0,
        labels = rb.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapRoleBindingDetail(V1RoleBinding rb) => new
    {
        name = rb.Metadata?.Name ?? string.Empty,
        @namespace = rb.Metadata?.NamespaceProperty ?? string.Empty,
        uid = rb.Metadata?.Uid,
        resourceVersion = rb.Metadata?.ResourceVersion,
        creationTimestamp = rb.Metadata?.CreationTimestamp,
        roleRef = MapRoleRef(rb.RoleRef),
        subjects = MapSubjects(rb.Subjects),
        subjectCount = rb.Subjects?.Count ?? 0,
        labels = rb.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = rb.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapClusterRoleSummary(V1ClusterRole cr) => new
    {
        name = cr.Metadata?.Name ?? string.Empty,
        uid = cr.Metadata?.Uid,
        resourceVersion = cr.Metadata?.ResourceVersion,
        creationTimestamp = cr.Metadata?.CreationTimestamp,
        ruleCount = cr.Rules?.Count ?? 0,
        labels = cr.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapClusterRoleDetail(V1ClusterRole cr) => new
    {
        name = cr.Metadata?.Name ?? string.Empty,
        uid = cr.Metadata?.Uid,
        resourceVersion = cr.Metadata?.ResourceVersion,
        creationTimestamp = cr.Metadata?.CreationTimestamp,
        ruleCount = cr.Rules?.Count ?? 0,
        rules = MapRules(cr.Rules),
        aggregationRule = MapAggregationRule(cr.AggregationRule),
        labels = cr.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = cr.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapClusterRoleBindingSummary(V1ClusterRoleBinding crb) => new
    {
        name = crb.Metadata?.Name ?? string.Empty,
        uid = crb.Metadata?.Uid,
        resourceVersion = crb.Metadata?.ResourceVersion,
        creationTimestamp = crb.Metadata?.CreationTimestamp,
        roleRef = MapRoleRef(crb.RoleRef),
        subjectCount = crb.Subjects?.Count ?? 0,
        labels = crb.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapClusterRoleBindingDetail(V1ClusterRoleBinding crb) => new
    {
        name = crb.Metadata?.Name ?? string.Empty,
        uid = crb.Metadata?.Uid,
        resourceVersion = crb.Metadata?.ResourceVersion,
        creationTimestamp = crb.Metadata?.CreationTimestamp,
        roleRef = MapRoleRef(crb.RoleRef),
        subjects = MapSubjects(crb.Subjects),
        subjectCount = crb.Subjects?.Count ?? 0,
        labels = crb.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = crb.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    private static object[] MapRules(IList<V1PolicyRule>? rules) =>
        (rules ?? []).Select(r => (object)new
        {
            apiGroups = r.ApiGroups ?? [],
            resources = r.Resources ?? [],
            resourceNames = r.ResourceNames ?? [],
            nonResourceURLs = r.NonResourceURLs ?? [],
            verbs = r.Verbs ?? []
        }).ToArray();

    private static object? MapAggregationRule(V1AggregationRule? agg) =>
        agg is null ? null : new
        {
            clusterRoleSelectors = (agg.ClusterRoleSelectors ?? []).Select(s => new
            {
                matchLabels = s.MatchLabels ?? new Dictionary<string, string>(),
                matchExpressions = (s.MatchExpressions ?? []).Select(e => new
                {
                    key = e.Key,
                    @operator = e.OperatorProperty,
                    values = e.Values ?? []
                }).ToArray()
            }).ToArray()
        };

    private static object? MapRoleRef(V1RoleRef? roleRef) =>
        roleRef is null ? null : new
        {
            kind = roleRef.Kind,
            name = roleRef.Name,
            apiGroup = roleRef.ApiGroup
        };

    private static object[] MapSubjects(IList<Rbacv1Subject>? subjects) =>
        (subjects ?? []).Select(s => (object)new
        {
            kind = s.Kind,
            name = s.Name,
            @namespace = s.NamespaceProperty
        }).ToArray();
}
