using k8s.Models;

namespace Vela.Server.Kubernetes.Storage;

public static class StorageMappers
{
    public static object MapPvcSummary(V1PersistentVolumeClaim pvc) => new
    {
        name = pvc.Metadata?.Name ?? string.Empty,
        @namespace = pvc.Metadata?.NamespaceProperty ?? string.Empty,
        uid = pvc.Metadata?.Uid,
        resourceVersion = pvc.Metadata?.ResourceVersion,
        creationTimestamp = pvc.Metadata?.CreationTimestamp,
        status = pvc.Status?.Phase ?? "Pending",
        volumeName = pvc.Spec?.VolumeName,
        storageClass = pvc.Spec?.StorageClassName,
        accessModes = pvc.Spec?.AccessModes ?? [],
        requestedStorage = pvc.Spec?.Resources?.Requests?.TryGetValue("storage", out var req) == true ? req.ToString() : null,
        capacity = pvc.Status?.Capacity?.TryGetValue("storage", out var cap) == true ? cap.ToString() : null,
        volumeMode = pvc.Spec?.VolumeMode ?? "Filesystem",
        labels = pvc.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapPvcDetail(V1PersistentVolumeClaim pvc) => new
    {
        name = pvc.Metadata?.Name ?? string.Empty,
        @namespace = pvc.Metadata?.NamespaceProperty ?? string.Empty,
        uid = pvc.Metadata?.Uid,
        resourceVersion = pvc.Metadata?.ResourceVersion,
        creationTimestamp = pvc.Metadata?.CreationTimestamp,
        status = pvc.Status?.Phase ?? "Pending",
        volumeName = pvc.Spec?.VolumeName,
        storageClass = pvc.Spec?.StorageClassName,
        accessModes = pvc.Spec?.AccessModes ?? [],
        requestedStorage = pvc.Spec?.Resources?.Requests?.TryGetValue("storage", out var req) == true ? req.ToString() : null,
        capacity = pvc.Status?.Capacity?.TryGetValue("storage", out var cap) == true ? cap.ToString() : null,
        volumeMode = pvc.Spec?.VolumeMode ?? "Filesystem",
        conditions = (pvc.Status?.Conditions ?? []).Select(c => new
        {
            type = c.Type,
            status = c.Status,
            reason = c.Reason,
            message = c.Message,
            lastTransitionTime = c.LastTransitionTime
        }).ToArray(),
        labels = pvc.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = pvc.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapPvSummary(V1PersistentVolume pv) => new
    {
        name = pv.Metadata?.Name ?? string.Empty,
        uid = pv.Metadata?.Uid,
        resourceVersion = pv.Metadata?.ResourceVersion,
        creationTimestamp = pv.Metadata?.CreationTimestamp,
        status = pv.Status?.Phase ?? "Available",
        capacity = pv.Spec?.Capacity?.TryGetValue("storage", out var cap) == true ? cap.ToString() : null,
        accessModes = pv.Spec?.AccessModes ?? [],
        reclaimPolicy = pv.Spec?.PersistentVolumeReclaimPolicy ?? "Retain",
        storageClass = pv.Spec?.StorageClassName,
        volumeMode = pv.Spec?.VolumeMode ?? "Filesystem",
        claimRef = pv.Spec?.ClaimRef is null ? null : new
        {
            @namespace = pv.Spec.ClaimRef.NamespaceProperty,
            name = pv.Spec.ClaimRef.Name
        },
        labels = pv.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapPvDetail(V1PersistentVolume pv) => new
    {
        name = pv.Metadata?.Name ?? string.Empty,
        uid = pv.Metadata?.Uid,
        resourceVersion = pv.Metadata?.ResourceVersion,
        creationTimestamp = pv.Metadata?.CreationTimestamp,
        status = pv.Status?.Phase ?? "Available",
        capacity = pv.Spec?.Capacity?.TryGetValue("storage", out var cap) == true ? cap.ToString() : null,
        accessModes = pv.Spec?.AccessModes ?? [],
        reclaimPolicy = pv.Spec?.PersistentVolumeReclaimPolicy ?? "Retain",
        storageClass = pv.Spec?.StorageClassName,
        volumeMode = pv.Spec?.VolumeMode ?? "Filesystem",
        claimRef = pv.Spec?.ClaimRef is null ? null : new
        {
            @namespace = pv.Spec.ClaimRef.NamespaceProperty,
            name = pv.Spec.ClaimRef.Name
        },
        reason = pv.Status?.Reason,
        sourceType = DetectPvSourceType(pv.Spec),
        labels = pv.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = pv.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapStorageClassSummary(V1StorageClass sc) => new
    {
        name = sc.Metadata?.Name ?? string.Empty,
        uid = sc.Metadata?.Uid,
        resourceVersion = sc.Metadata?.ResourceVersion,
        creationTimestamp = sc.Metadata?.CreationTimestamp,
        provisioner = sc.Provisioner ?? string.Empty,
        reclaimPolicy = sc.ReclaimPolicy ?? "Delete",
        volumeBindingMode = sc.VolumeBindingMode ?? "Immediate",
        allowVolumeExpansion = sc.AllowVolumeExpansion ?? false,
        isDefault = IsDefaultStorageClass(sc.Metadata?.Annotations),
        labels = sc.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapStorageClassDetail(V1StorageClass sc) => new
    {
        name = sc.Metadata?.Name ?? string.Empty,
        uid = sc.Metadata?.Uid,
        resourceVersion = sc.Metadata?.ResourceVersion,
        creationTimestamp = sc.Metadata?.CreationTimestamp,
        provisioner = sc.Provisioner ?? string.Empty,
        reclaimPolicy = sc.ReclaimPolicy ?? "Delete",
        volumeBindingMode = sc.VolumeBindingMode ?? "Immediate",
        allowVolumeExpansion = sc.AllowVolumeExpansion ?? false,
        isDefault = IsDefaultStorageClass(sc.Metadata?.Annotations),
        parameters = sc.Parameters ?? new Dictionary<string, string>(),
        mountOptions = sc.MountOptions ?? [],
        labels = sc.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = sc.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    private static bool IsDefaultStorageClass(IDictionary<string, string>? annotations)
    {
        if (annotations is null) return false;
        return (annotations.TryGetValue("storageclass.kubernetes.io/is-default-class", out var v1) &&
                string.Equals(v1, "true", StringComparison.OrdinalIgnoreCase)) ||
               (annotations.TryGetValue("storageclass.beta.kubernetes.io/is-default-class", out var v2) &&
                string.Equals(v2, "true", StringComparison.OrdinalIgnoreCase));
    }

    private static string DetectPvSourceType(V1PersistentVolumeSpec? spec)
    {
        if (spec is null) return "Unknown";
        if (spec.Csi is not null) return "CSI";
        if (spec.Nfs is not null) return "NFS";
        if (spec.HostPath is not null) return "HostPath";
        if (spec.Local is not null) return "Local";
        if (spec.AwsElasticBlockStore is not null) return "AWSEBS";
        if (spec.GcePersistentDisk is not null) return "GCEPD";
        if (spec.AzureDisk is not null) return "AzureDisk";
        if (spec.AzureFile is not null) return "AzureFile";
        return "Other";
    }
}
