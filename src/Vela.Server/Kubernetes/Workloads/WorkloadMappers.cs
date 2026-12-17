using k8s.Models;

namespace Vela.Server.Kubernetes.Workloads;

public static class WorkloadMappers
{
    public static object MapStatefulSetSummary(V1StatefulSet sts)
    {
        var images = (sts.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = sts.Metadata?.Name ?? string.Empty,
            @namespace = sts.Metadata?.NamespaceProperty ?? string.Empty,
            uid = sts.Metadata?.Uid,
            resourceVersion = sts.Metadata?.ResourceVersion,
            creationTimestamp = sts.Metadata?.CreationTimestamp,
            replicas = sts.Spec?.Replicas ?? 1,
            readyReplicas = sts.Status?.ReadyReplicas ?? 0,
            currentReplicas = sts.Status?.CurrentReplicas ?? 0,
            updatedReplicas = sts.Status?.UpdatedReplicas ?? 0,
            serviceName = sts.Spec?.ServiceName ?? string.Empty,
            updateStrategy = sts.Spec?.UpdateStrategy?.Type ?? "RollingUpdate",
            images,
            labels = sts.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapStatefulSetDetail(V1StatefulSet sts)
    {
        var images = (sts.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = sts.Metadata?.Name ?? string.Empty,
            @namespace = sts.Metadata?.NamespaceProperty ?? string.Empty,
            uid = sts.Metadata?.Uid,
            resourceVersion = sts.Metadata?.ResourceVersion,
            creationTimestamp = sts.Metadata?.CreationTimestamp,
            replicas = sts.Spec?.Replicas ?? 1,
            readyReplicas = sts.Status?.ReadyReplicas ?? 0,
            currentReplicas = sts.Status?.CurrentReplicas ?? 0,
            updatedReplicas = sts.Status?.UpdatedReplicas ?? 0,
            serviceName = sts.Spec?.ServiceName ?? string.Empty,
            updateStrategy = sts.Spec?.UpdateStrategy?.Type ?? "RollingUpdate",
            images,
            selector = sts.Spec?.Selector?.MatchLabels ?? new Dictionary<string, string>(),
            labels = sts.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = sts.Metadata?.Annotations ?? new Dictionary<string, string>(),
            conditions = MapConditions(sts.Status?.Conditions?.Select(c => (c.Type, c.Status, c.Reason, c.Message, c.LastTransitionTime))),
            volumeClaimTemplates = (sts.Spec?.VolumeClaimTemplates ?? []).Select(pvc => new
            {
                name = pvc.Metadata?.Name ?? string.Empty,
                storageClass = pvc.Spec?.StorageClassName,
                accessModes = pvc.Spec?.AccessModes ?? [],
                storage = pvc.Spec?.Resources?.Requests?.TryGetValue("storage", out var st) == true ? st.ToString() : null
            }).ToArray()
        };
    }

    public static object MapDaemonSetSummary(V1DaemonSet ds)
    {
        var images = (ds.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = ds.Metadata?.Name ?? string.Empty,
            @namespace = ds.Metadata?.NamespaceProperty ?? string.Empty,
            uid = ds.Metadata?.Uid,
            resourceVersion = ds.Metadata?.ResourceVersion,
            creationTimestamp = ds.Metadata?.CreationTimestamp,
            desiredNumberScheduled = ds.Status?.DesiredNumberScheduled ?? 0,
            currentNumberScheduled = ds.Status?.CurrentNumberScheduled ?? 0,
            numberReady = ds.Status?.NumberReady ?? 0,
            updatedNumberScheduled = ds.Status?.UpdatedNumberScheduled ?? 0,
            numberAvailable = ds.Status?.NumberAvailable ?? 0,
            updateStrategy = ds.Spec?.UpdateStrategy?.Type ?? "RollingUpdate",
            nodeSelector = ds.Spec?.Template?.Spec?.NodeSelector ?? new Dictionary<string, string>(),
            images,
            labels = ds.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapDaemonSetDetail(V1DaemonSet ds)
    {
        var images = (ds.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = ds.Metadata?.Name ?? string.Empty,
            @namespace = ds.Metadata?.NamespaceProperty ?? string.Empty,
            uid = ds.Metadata?.Uid,
            resourceVersion = ds.Metadata?.ResourceVersion,
            creationTimestamp = ds.Metadata?.CreationTimestamp,
            desiredNumberScheduled = ds.Status?.DesiredNumberScheduled ?? 0,
            currentNumberScheduled = ds.Status?.CurrentNumberScheduled ?? 0,
            numberReady = ds.Status?.NumberReady ?? 0,
            updatedNumberScheduled = ds.Status?.UpdatedNumberScheduled ?? 0,
            numberAvailable = ds.Status?.NumberAvailable ?? 0,
            updateStrategy = ds.Spec?.UpdateStrategy?.Type ?? "RollingUpdate",
            nodeSelector = ds.Spec?.Template?.Spec?.NodeSelector ?? new Dictionary<string, string>(),
            images,
            selector = ds.Spec?.Selector?.MatchLabels ?? new Dictionary<string, string>(),
            labels = ds.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = ds.Metadata?.Annotations ?? new Dictionary<string, string>(),
            conditions = MapConditions(ds.Status?.Conditions?.Select(c => (c.Type, c.Status, c.Reason, c.Message, c.LastTransitionTime)))
        };
    }

    public static object MapReplicaSetSummary(V1ReplicaSet rs)
    {
        var images = (rs.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = rs.Metadata?.Name ?? string.Empty,
            @namespace = rs.Metadata?.NamespaceProperty ?? string.Empty,
            uid = rs.Metadata?.Uid,
            resourceVersion = rs.Metadata?.ResourceVersion,
            creationTimestamp = rs.Metadata?.CreationTimestamp,
            replicas = rs.Spec?.Replicas ?? 0,
            readyReplicas = rs.Status?.ReadyReplicas ?? 0,
            availableReplicas = rs.Status?.AvailableReplicas ?? 0,
            ownerReferences = MapOwnerReferences(rs.Metadata?.OwnerReferences),
            images,
            labels = rs.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapReplicaSetDetail(V1ReplicaSet rs)
    {
        var images = (rs.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = rs.Metadata?.Name ?? string.Empty,
            @namespace = rs.Metadata?.NamespaceProperty ?? string.Empty,
            uid = rs.Metadata?.Uid,
            resourceVersion = rs.Metadata?.ResourceVersion,
            creationTimestamp = rs.Metadata?.CreationTimestamp,
            replicas = rs.Spec?.Replicas ?? 0,
            readyReplicas = rs.Status?.ReadyReplicas ?? 0,
            availableReplicas = rs.Status?.AvailableReplicas ?? 0,
            ownerReferences = MapOwnerReferences(rs.Metadata?.OwnerReferences),
            images,
            selector = rs.Spec?.Selector?.MatchLabels ?? new Dictionary<string, string>(),
            labels = rs.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = rs.Metadata?.Annotations ?? new Dictionary<string, string>(),
            conditions = MapConditions(rs.Status?.Conditions?.Select(c => (c.Type, c.Status, c.Reason, c.Message, c.LastTransitionTime)))
        };
    }

    public static object MapJobSummary(V1Job job)
    {
        var images = (job.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        var (status, durationSeconds) = ComputeJobStatusAndDuration(job);

        return new
        {
            name = job.Metadata?.Name ?? string.Empty,
            @namespace = job.Metadata?.NamespaceProperty ?? string.Empty,
            uid = job.Metadata?.Uid,
            resourceVersion = job.Metadata?.ResourceVersion,
            creationTimestamp = job.Metadata?.CreationTimestamp,
            completions = job.Spec?.Completions ?? 1,
            parallelism = job.Spec?.Parallelism ?? 1,
            active = job.Status?.Active ?? 0,
            succeeded = job.Status?.Succeeded ?? 0,
            failed = job.Status?.Failed ?? 0,
            status,
            startTime = job.Status?.StartTime,
            completionTime = job.Status?.CompletionTime,
            durationSeconds,
            ownerReferences = MapOwnerReferences(job.Metadata?.OwnerReferences),
            images,
            labels = job.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapJobDetail(V1Job job)
    {
        var images = (job.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        var (status, durationSeconds) = ComputeJobStatusAndDuration(job);

        return new
        {
            name = job.Metadata?.Name ?? string.Empty,
            @namespace = job.Metadata?.NamespaceProperty ?? string.Empty,
            uid = job.Metadata?.Uid,
            resourceVersion = job.Metadata?.ResourceVersion,
            creationTimestamp = job.Metadata?.CreationTimestamp,
            completions = job.Spec?.Completions ?? 1,
            parallelism = job.Spec?.Parallelism ?? 1,
            active = job.Status?.Active ?? 0,
            succeeded = job.Status?.Succeeded ?? 0,
            failed = job.Status?.Failed ?? 0,
            status,
            startTime = job.Status?.StartTime,
            completionTime = job.Status?.CompletionTime,
            durationSeconds,
            ownerReferences = MapOwnerReferences(job.Metadata?.OwnerReferences),
            images,
            selector = job.Spec?.Selector?.MatchLabels ?? new Dictionary<string, string>(),
            labels = job.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = job.Metadata?.Annotations ?? new Dictionary<string, string>(),
            conditions = MapConditions(job.Status?.Conditions?.Select(c => (c.Type, c.Status, c.Reason, c.Message, c.LastTransitionTime)))
        };
    }

    public static object MapCronJobSummary(V1CronJob cj)
    {
        var images = (cj.Spec?.JobTemplate?.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = cj.Metadata?.Name ?? string.Empty,
            @namespace = cj.Metadata?.NamespaceProperty ?? string.Empty,
            uid = cj.Metadata?.Uid,
            resourceVersion = cj.Metadata?.ResourceVersion,
            creationTimestamp = cj.Metadata?.CreationTimestamp,
            schedule = cj.Spec?.Schedule ?? string.Empty,
            suspend = cj.Spec?.Suspend ?? false,
            concurrencyPolicy = cj.Spec?.ConcurrencyPolicy ?? "Allow",
            activeCount = cj.Status?.Active?.Count ?? 0,
            lastScheduleTime = cj.Status?.LastScheduleTime,
            lastSuccessfulTime = cj.Status?.LastSuccessfulTime,
            images,
            labels = cj.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapCronJobDetail(V1CronJob cj)
    {
        var images = (cj.Spec?.JobTemplate?.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = cj.Metadata?.Name ?? string.Empty,
            @namespace = cj.Metadata?.NamespaceProperty ?? string.Empty,
            uid = cj.Metadata?.Uid,
            resourceVersion = cj.Metadata?.ResourceVersion,
            creationTimestamp = cj.Metadata?.CreationTimestamp,
            schedule = cj.Spec?.Schedule ?? string.Empty,
            suspend = cj.Spec?.Suspend ?? false,
            concurrencyPolicy = cj.Spec?.ConcurrencyPolicy ?? "Allow",
            activeCount = cj.Status?.Active?.Count ?? 0,
            lastScheduleTime = cj.Status?.LastScheduleTime,
            lastSuccessfulTime = cj.Status?.LastSuccessfulTime,
            startingDeadlineSeconds = cj.Spec?.StartingDeadlineSeconds,
            successfulJobsHistoryLimit = cj.Spec?.SuccessfulJobsHistoryLimit,
            failedJobsHistoryLimit = cj.Spec?.FailedJobsHistoryLimit,
            activeJobs = (cj.Status?.Active ?? []).Select(a => new
            {
                name = a.Name ?? string.Empty,
                @namespace = a.NamespaceProperty ?? cj.Metadata?.NamespaceProperty ?? string.Empty,
                uid = a.Uid
            }).ToArray(),
            images,
            labels = cj.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = cj.Metadata?.Annotations ?? new Dictionary<string, string>()
        };
    }

    private static (string Status, long? DurationSeconds) ComputeJobStatusAndDuration(V1Job job)
    {
        var conds = job.Status?.Conditions ?? [];
        var status = conds.Any(c => string.Equals(c.Type, "Complete", StringComparison.Ordinal) && string.Equals(c.Status, "True", StringComparison.OrdinalIgnoreCase))
            ? "Complete"
            : conds.Any(c => string.Equals(c.Type, "Failed", StringComparison.Ordinal) && string.Equals(c.Status, "True", StringComparison.OrdinalIgnoreCase))
                ? "Failed"
                : (job.Status?.Active ?? 0) > 0
                    ? "Active"
                    : "Pending";

        long? durationSeconds = null;
        if (job.Status?.StartTime is DateTime start)
        {
            var end = job.Status.CompletionTime ?? DateTime.UtcNow;
            durationSeconds = Math.Max(0, (long)(end - start).TotalSeconds);
        }

        return (status, durationSeconds);
    }

    private static object[] MapOwnerReferences(IList<V1OwnerReference>? owners) =>
        (owners ?? []).Select(o => (object)new
        {
            kind = o.Kind,
            name = o.Name,
            uid = o.Uid,
            controller = o.Controller ?? false
        }).ToArray();

    private static object[] MapConditions(IEnumerable<(string Type, string Status, string Reason, string Message, DateTime? LastTransitionTime)>? conds) =>
        (conds ?? []).Select(c => (object)new
        {
            type = c.Type,
            status = c.Status,
            reason = c.Reason,
            message = c.Message,
            lastTransitionTime = c.LastTransitionTime
        }).ToArray();
}
