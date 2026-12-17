using k8s.Models;

namespace Vela.Server.Kubernetes.Policy;

public static class PolicyMappers
{
    public static object MapHpaSummary(V2HorizontalPodAutoscaler hpa) => new
    {
        name = hpa.Metadata?.Name ?? string.Empty,
        @namespace = hpa.Metadata?.NamespaceProperty ?? string.Empty,
        uid = hpa.Metadata?.Uid,
        resourceVersion = hpa.Metadata?.ResourceVersion,
        creationTimestamp = hpa.Metadata?.CreationTimestamp,
        scaleTargetRef = hpa.Spec?.ScaleTargetRef is null ? null : new
        {
            kind = hpa.Spec.ScaleTargetRef.Kind,
            name = hpa.Spec.ScaleTargetRef.Name,
            apiVersion = hpa.Spec.ScaleTargetRef.ApiVersion
        },
        minReplicas = hpa.Spec?.MinReplicas ?? 1,
        maxReplicas = hpa.Spec?.MaxReplicas ?? 1,
        currentReplicas = hpa.Status?.CurrentReplicas ?? 0,
        desiredReplicas = hpa.Status?.DesiredReplicas ?? 0,
        metrics = MapHpaMetrics(hpa),
        labels = hpa.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapHpaDetail(V2HorizontalPodAutoscaler hpa) => new
    {
        name = hpa.Metadata?.Name ?? string.Empty,
        @namespace = hpa.Metadata?.NamespaceProperty ?? string.Empty,
        uid = hpa.Metadata?.Uid,
        resourceVersion = hpa.Metadata?.ResourceVersion,
        creationTimestamp = hpa.Metadata?.CreationTimestamp,
        scaleTargetRef = hpa.Spec?.ScaleTargetRef is null ? null : new
        {
            kind = hpa.Spec.ScaleTargetRef.Kind,
            name = hpa.Spec.ScaleTargetRef.Name,
            apiVersion = hpa.Spec.ScaleTargetRef.ApiVersion
        },
        minReplicas = hpa.Spec?.MinReplicas ?? 1,
        maxReplicas = hpa.Spec?.MaxReplicas ?? 1,
        currentReplicas = hpa.Status?.CurrentReplicas ?? 0,
        desiredReplicas = hpa.Status?.DesiredReplicas ?? 0,
        metrics = MapHpaMetrics(hpa),
        conditions = (hpa.Status?.Conditions ?? []).Select(c => new
        {
            type = c.Type,
            status = c.Status,
            reason = c.Reason,
            message = c.Message,
            lastTransitionTime = c.LastTransitionTime
        }).ToArray(),
        labels = hpa.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = hpa.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    private static object[] MapHpaMetrics(V2HorizontalPodAutoscaler hpa)
    {
        var specs = hpa.Spec?.Metrics ?? [];
        var currents = hpa.Status?.CurrentMetrics ?? [];
        var list = new List<object>(specs.Count);

        for (var i = 0; i < specs.Count; i++)
        {
            var m = specs[i];
            var cur = i < currents.Count ? currents[i] : null;
            var (name, target) = m.Type switch
            {
                "Resource" => (m.Resource?.Name ?? "resource", FormatMetricTarget(m.Resource?.Target)),
                "Pods" => (m.Pods?.Metric?.Name ?? "pods", FormatMetricTarget(m.Pods?.Target)),
                "Object" => (m.ObjectProperty?.Metric?.Name ?? "object", FormatMetricTarget(m.ObjectProperty?.Target)),
                "External" => (m.External?.Metric?.Name ?? "external", FormatMetricTarget(m.External?.Target)),
                "ContainerResource" => (m.ContainerResource?.Name ?? "containerResource", FormatMetricTarget(m.ContainerResource?.Target)),
                _ => (m.Type ?? "unknown", null)
            };

            var currentVal = cur?.Type switch
            {
                "Resource" => FormatMetricStatus(cur.Resource?.Current),
                "Pods" => FormatMetricStatus(cur.Pods?.Current),
                "Object" => FormatMetricStatus(cur.ObjectProperty?.Current),
                "External" => FormatMetricStatus(cur.External?.Current),
                "ContainerResource" => FormatMetricStatus(cur.ContainerResource?.Current),
                _ => null
            };

            list.Add(new { type = m.Type, name, target, current = currentVal });
        }

        return list.ToArray();
    }

    private static string? FormatMetricTarget(V2MetricTarget? target)
    {
        if (target is null) return null;
        if (target.AverageUtilization is int pct) return $"{pct}%";
        if (target.AverageValue is not null) return target.AverageValue.ToString();
        if (target.Value is not null) return target.Value.ToString();
        return target.Type;
    }

    private static string? FormatMetricStatus(V2MetricValueStatus? cur)
    {
        if (cur is null) return null;
        if (cur.AverageUtilization is int pct) return $"{pct}%";
        if (cur.AverageValue is not null) return cur.AverageValue.ToString();
        if (cur.Value is not null) return cur.Value.ToString();
        return null;
    }

    public static object MapPdbSummary(V1PodDisruptionBudget pdb) => new
    {
        name = pdb.Metadata?.Name ?? string.Empty,
        @namespace = pdb.Metadata?.NamespaceProperty ?? string.Empty,
        uid = pdb.Metadata?.Uid,
        resourceVersion = pdb.Metadata?.ResourceVersion,
        creationTimestamp = pdb.Metadata?.CreationTimestamp,
        minAvailable = pdb.Spec?.MinAvailable?.ToString(),
        maxUnavailable = pdb.Spec?.MaxUnavailable?.ToString(),
        currentHealthy = pdb.Status?.CurrentHealthy ?? 0,
        desiredHealthy = pdb.Status?.DesiredHealthy ?? 0,
        disruptionsAllowed = pdb.Status?.DisruptionsAllowed ?? 0,
        expectedPods = pdb.Status?.ExpectedPods ?? 0,
        labels = pdb.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapPdbDetail(V1PodDisruptionBudget pdb) => new
    {
        name = pdb.Metadata?.Name ?? string.Empty,
        @namespace = pdb.Metadata?.NamespaceProperty ?? string.Empty,
        uid = pdb.Metadata?.Uid,
        resourceVersion = pdb.Metadata?.ResourceVersion,
        creationTimestamp = pdb.Metadata?.CreationTimestamp,
        minAvailable = pdb.Spec?.MinAvailable?.ToString(),
        maxUnavailable = pdb.Spec?.MaxUnavailable?.ToString(),
        currentHealthy = pdb.Status?.CurrentHealthy ?? 0,
        desiredHealthy = pdb.Status?.DesiredHealthy ?? 0,
        disruptionsAllowed = pdb.Status?.DisruptionsAllowed ?? 0,
        expectedPods = pdb.Status?.ExpectedPods ?? 0,
        selector = pdb.Spec?.Selector?.MatchLabels ?? new Dictionary<string, string>(),
        conditions = (pdb.Status?.Conditions ?? []).Select(c => new
        {
            type = c.Type,
            status = c.Status,
            reason = c.Reason,
            message = c.Message,
            lastTransitionTime = c.LastTransitionTime
        }).ToArray(),
        labels = pdb.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = pdb.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapResourceQuotaSummary(V1ResourceQuota rq) => new
    {
        name = rq.Metadata?.Name ?? string.Empty,
        @namespace = rq.Metadata?.NamespaceProperty ?? string.Empty,
        uid = rq.Metadata?.Uid,
        resourceVersion = rq.Metadata?.ResourceVersion,
        creationTimestamp = rq.Metadata?.CreationTimestamp,
        hard = (rq.Status?.Hard ?? rq.Spec?.Hard ?? new Dictionary<string, ResourceQuantity>())
            .ToDictionary(kv => kv.Key, kv => kv.Value.ToString(), StringComparer.Ordinal),
        used = (rq.Status?.Used ?? new Dictionary<string, ResourceQuantity>())
            .ToDictionary(kv => kv.Key, kv => kv.Value.ToString(), StringComparer.Ordinal),
        scopes = rq.Spec?.Scopes ?? [],
        labels = rq.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapResourceQuotaDetail(V1ResourceQuota rq) => new
    {
        name = rq.Metadata?.Name ?? string.Empty,
        @namespace = rq.Metadata?.NamespaceProperty ?? string.Empty,
        uid = rq.Metadata?.Uid,
        resourceVersion = rq.Metadata?.ResourceVersion,
        creationTimestamp = rq.Metadata?.CreationTimestamp,
        hard = (rq.Status?.Hard ?? rq.Spec?.Hard ?? new Dictionary<string, ResourceQuantity>())
            .ToDictionary(kv => kv.Key, kv => kv.Value.ToString(), StringComparer.Ordinal),
        used = (rq.Status?.Used ?? new Dictionary<string, ResourceQuantity>())
            .ToDictionary(kv => kv.Key, kv => kv.Value.ToString(), StringComparer.Ordinal),
        scopes = rq.Spec?.Scopes ?? [],
        labels = rq.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = rq.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapLimitRangeSummary(V1LimitRange lr) => new
    {
        name = lr.Metadata?.Name ?? string.Empty,
        @namespace = lr.Metadata?.NamespaceProperty ?? string.Empty,
        uid = lr.Metadata?.Uid,
        resourceVersion = lr.Metadata?.ResourceVersion,
        creationTimestamp = lr.Metadata?.CreationTimestamp,
        limits = MapLimits(lr),
        labels = lr.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapLimitRangeDetail(V1LimitRange lr) => new
    {
        name = lr.Metadata?.Name ?? string.Empty,
        @namespace = lr.Metadata?.NamespaceProperty ?? string.Empty,
        uid = lr.Metadata?.Uid,
        resourceVersion = lr.Metadata?.ResourceVersion,
        creationTimestamp = lr.Metadata?.CreationTimestamp,
        limits = MapLimits(lr),
        labels = lr.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = lr.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    private static object[] MapLimits(V1LimitRange lr) =>
        (lr.Spec?.Limits ?? []).Select(l => (object)new
        {
            type = l.Type,
            min = ToQtyDict(l.Min),
            max = ToQtyDict(l.Max),
            @default = ToQtyDict(l.DefaultProperty),
            defaultRequest = ToQtyDict(l.DefaultRequest),
            maxLimitRequestRatio = ToQtyDict(l.MaxLimitRequestRatio)
        }).ToArray();

    private static Dictionary<string, string> ToQtyDict(IDictionary<string, ResourceQuantity>? src) =>
        src is null
            ? new Dictionary<string, string>(StringComparer.Ordinal)
            : src.ToDictionary(kv => kv.Key, kv => kv.Value.ToString(), StringComparer.Ordinal);
}
