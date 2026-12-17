namespace Vela.Server.Kubernetes;

public sealed record KubernetesResourceDescriptor(
    string Kind,
    string ApiGroup,
    string ApiVersion,
    string Plural,
    bool IsClusterScoped,
    bool RequiresDeleteConfirmation,
    bool WatchSupported,
    bool YamlApplySupported)
{
    public string ExpectedApiVersion => string.IsNullOrEmpty(ApiGroup)
        ? ApiVersion
        : $"{ApiGroup}/{ApiVersion}";

    public string BuildCollectionPath(string? @namespace = null)
    {
        var basePrefix = string.IsNullOrEmpty(ApiGroup)
            ? $"/api/{ApiVersion}"
            : $"/apis/{ApiGroup}/{ApiVersion}";

        if (IsClusterScoped || string.IsNullOrWhiteSpace(@namespace))
        {
            return $"{basePrefix}/{Plural}";
        }

        return $"{basePrefix}/namespaces/{Uri.EscapeDataString(@namespace.Trim())}/{Plural}";
    }

    public string BuildItemPath(string name, string? @namespace = null)
        => $"{BuildCollectionPath(@namespace)}/{Uri.EscapeDataString(name)}";

    public string BuildWatchPath(string? @namespace = null)
        => BuildCollectionPath(@namespace);
}

public static class KubernetesResourceRegistry
{
    private static readonly IReadOnlyList<KubernetesResourceDescriptor> AllDescriptors =
    [
        // Existing core resources
        new("Namespace", "", "v1", "namespaces", IsClusterScoped: true, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),
        new("Node", "", "v1", "nodes", IsClusterScoped: true, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),
        new("Event", "", "v1", "events", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: false),
        new("Pod", "", "v1", "pods", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("Deployment", "apps", "v1", "deployments", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("Service", "", "v1", "services", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("Ingress", "networking.k8s.io", "v1", "ingresses", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("ConfigMap", "", "v1", "configmaps", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("Secret", "", "v1", "secrets", IsClusterScoped: false, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),

        // Wave 1: Workloads
        new("StatefulSet", "apps", "v1", "statefulsets", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("DaemonSet", "apps", "v1", "daemonsets", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("ReplicaSet", "apps", "v1", "replicasets", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("Job", "batch", "v1", "jobs", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("CronJob", "batch", "v1", "cronjobs", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),

        // Wave 2: Networking & Storage
        new("NetworkPolicy", "networking.k8s.io", "v1", "networkpolicies", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("IngressClass", "networking.k8s.io", "v1", "ingressclasses", IsClusterScoped: true, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("Endpoints", "", "v1", "endpoints", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("EndpointSlice", "discovery.k8s.io", "v1", "endpointslices", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("PersistentVolumeClaim", "", "v1", "persistentvolumeclaims", IsClusterScoped: false, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),
        new("PersistentVolume", "", "v1", "persistentvolumes", IsClusterScoped: true, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),
        new("StorageClass", "storage.k8s.io", "v1", "storageclasses", IsClusterScoped: true, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),

        // Wave 3: Policy, Scaling, Cluster & RBAC
        new("HorizontalPodAutoscaler", "autoscaling", "v2", "horizontalpodautoscalers", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("PodDisruptionBudget", "policy", "v1", "poddisruptionbudgets", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("ResourceQuota", "", "v1", "resourcequotas", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("LimitRange", "", "v1", "limitranges", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("ServiceAccount", "", "v1", "serviceaccounts", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("Role", "rbac.authorization.k8s.io", "v1", "roles", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("RoleBinding", "rbac.authorization.k8s.io", "v1", "rolebindings", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("ClusterRole", "rbac.authorization.k8s.io", "v1", "clusterroles", IsClusterScoped: true, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),
        new("ClusterRoleBinding", "rbac.authorization.k8s.io", "v1", "clusterrolebindings", IsClusterScoped: true, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),
        new("PriorityClass", "scheduling.k8s.io", "v1", "priorityclasses", IsClusterScoped: true, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),
        new("Lease", "coordination.k8s.io", "v1", "leases", IsClusterScoped: false, RequiresDeleteConfirmation: false, WatchSupported: true, YamlApplySupported: true),

        // Wave 4: Custom Resource Definitions
        new("CustomResourceDefinition", "apiextensions.k8s.io", "v1", "customresourcedefinitions", IsClusterScoped: true, RequiresDeleteConfirmation: true, WatchSupported: true, YamlApplySupported: true),
    ];

    private static readonly Dictionary<string, KubernetesResourceDescriptor> ByKind =
        AllDescriptors.ToDictionary(d => d.Kind, StringComparer.OrdinalIgnoreCase);

    private static readonly Dictionary<string, KubernetesResourceDescriptor> ByPlural =
        AllDescriptors.ToDictionary(d => d.Plural, StringComparer.OrdinalIgnoreCase);

    public static IReadOnlyList<KubernetesResourceDescriptor> GetAll() => AllDescriptors;

    public static bool TryGetByKind(string? kind, out KubernetesResourceDescriptor descriptor)
    {
        if (string.IsNullOrWhiteSpace(kind))
        {
            descriptor = null!;
            return false;
        }

        return ByKind.TryGetValue(kind.Trim(), out descriptor!);
    }

    public static bool TryGetByPlural(string? plural, out KubernetesResourceDescriptor descriptor)
    {
        if (string.IsNullOrWhiteSpace(plural))
        {
            descriptor = null!;
            return false;
        }

        return ByPlural.TryGetValue(plural.Trim(), out descriptor!);
    }
}
