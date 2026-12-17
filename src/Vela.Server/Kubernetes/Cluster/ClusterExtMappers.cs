using k8s.Models;

namespace Vela.Server.Kubernetes.Cluster;

public static class ClusterExtMappers
{
    public static object MapPriorityClassSummary(V1PriorityClass pc) => new
    {
        name = pc.Metadata?.Name ?? string.Empty,
        uid = pc.Metadata?.Uid,
        resourceVersion = pc.Metadata?.ResourceVersion,
        creationTimestamp = pc.Metadata?.CreationTimestamp,
        value = pc.Value,
        globalDefault = pc.GlobalDefault ?? false,
        preemptionPolicy = pc.PreemptionPolicy ?? "PreemptLowerPriority",
        description = pc.Description,
        labels = pc.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapPriorityClassDetail(V1PriorityClass pc) => new
    {
        name = pc.Metadata?.Name ?? string.Empty,
        uid = pc.Metadata?.Uid,
        resourceVersion = pc.Metadata?.ResourceVersion,
        creationTimestamp = pc.Metadata?.CreationTimestamp,
        value = pc.Value,
        globalDefault = pc.GlobalDefault ?? false,
        preemptionPolicy = pc.PreemptionPolicy ?? "PreemptLowerPriority",
        description = pc.Description,
        labels = pc.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = pc.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapLeaseSummary(V1Lease lease) => new
    {
        name = lease.Metadata?.Name ?? string.Empty,
        @namespace = lease.Metadata?.NamespaceProperty ?? string.Empty,
        uid = lease.Metadata?.Uid,
        resourceVersion = lease.Metadata?.ResourceVersion,
        creationTimestamp = lease.Metadata?.CreationTimestamp,
        holderIdentity = lease.Spec?.HolderIdentity,
        leaseDurationSeconds = lease.Spec?.LeaseDurationSeconds,
        leaseTransitions = lease.Spec?.LeaseTransitions,
        acquireTime = lease.Spec?.AcquireTime,
        renewTime = lease.Spec?.RenewTime,
        labels = lease.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapLeaseDetail(V1Lease lease) => new
    {
        name = lease.Metadata?.Name ?? string.Empty,
        @namespace = lease.Metadata?.NamespaceProperty ?? string.Empty,
        uid = lease.Metadata?.Uid,
        resourceVersion = lease.Metadata?.ResourceVersion,
        creationTimestamp = lease.Metadata?.CreationTimestamp,
        holderIdentity = lease.Spec?.HolderIdentity,
        leaseDurationSeconds = lease.Spec?.LeaseDurationSeconds,
        leaseTransitions = lease.Spec?.LeaseTransitions,
        acquireTime = lease.Spec?.AcquireTime,
        renewTime = lease.Spec?.RenewTime,
        labels = lease.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = lease.Metadata?.Annotations ?? new Dictionary<string, string>()
    };
}
