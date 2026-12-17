using System.Globalization;
using System.Text.Json.Nodes;
using k8s;
using k8s.Models;

namespace Vela.Server.Kubernetes;

public static class KubernetesMappingHelpers
{
    public static string ComputePodStatusReason(V1Pod pod)
    {
        if (pod.Metadata?.DeletionTimestamp is not null)
        {
            return "Terminating";
        }

        foreach (var cs in pod.Status?.InitContainerStatuses ?? [])
        {
            if (cs.State?.Waiting?.Reason is { Length: > 0 } initWait)
            {
                return $"Init:{initWait}";
            }
        }

        foreach (var cs in pod.Status?.ContainerStatuses ?? [])
        {
            if (cs.State?.Waiting?.Reason is { Length: > 0 } waitReason)
            {
                return waitReason;
            }
            if (cs.State?.Terminated?.Reason is { Length: > 0 } termReason && cs.State.Terminated.ExitCode != 0)
            {
                return termReason;
            }
        }

        return pod.Status?.Phase ?? "Unknown";
    }

    public static string ComputeDeploymentStatus(V1Deployment dep)
    {
        var desired = dep.Spec?.Replicas ?? 1;
        if (desired == 0)
        {
            return "ScaledToZero";
        }

        var available = dep.Status?.AvailableReplicas ?? 0;
        var ready = dep.Status?.ReadyReplicas ?? 0;
        if (available >= desired && ready >= desired)
        {
            return "Healthy";
        }

        var unavailableCond = dep.Status?.Conditions?.FirstOrDefault(c =>
            c.Type == "Available" && c.Status == "False");
        if (unavailableCond is not null && dep.Status?.UpdatedReplicas == desired && ready < desired)
        {
            return "Degraded";
        }

        return ready == 0 ? "Degraded" : "Progressing";
    }

    public static string SerializeWithoutManagedFields<T>(T resource) where T : IMetadata<V1ObjectMeta>
    {
        if (resource.Metadata is not null)
        {
            resource.Metadata.ManagedFields = null;
        }
        return KubernetesYaml.Serialize(resource);
    }

    public static string SerializeRawJsonWithoutManagedFields(string rawJson)
    {
        var node = JsonNode.Parse(rawJson) as JsonObject ?? new JsonObject();
        if (node["metadata"] is JsonObject meta)
        {
            meta.Remove("managedFields");
        }

        var plainObj = JsonNodeToPlainObject(node);
        return KubernetesYaml.Serialize(plainObj!);
    }

    private static object? JsonNodeToPlainObject(JsonNode? node)
    {
        switch (node)
        {
            case null:
                return null;
            case JsonObject obj:
            {
                var dict = new Dictionary<string, object?>(StringComparer.Ordinal);
                foreach (var kv in obj)
                {
                    dict[kv.Key] = JsonNodeToPlainObject(kv.Value);
                }
                return dict;
            }
            case JsonArray arr:
            {
                var list = new List<object?>(arr.Count);
                foreach (var item in arr)
                {
                    list.Add(JsonNodeToPlainObject(item));
                }
                return list;
            }
            case JsonValue val:
            {
                if (val.TryGetValue<bool>(out var b))
                {
                    return b;
                }
                if (val.TryGetValue<long>(out var l))
                {
                    return l;
                }
                if (val.TryGetValue<double>(out var d))
                {
                    return d;
                }
                if (val.TryGetValue<string>(out var s))
                {
                    return s;
                }
                return val.ToString();
            }
            default:
                return node.ToJsonString();
        }
    }

    public static double ParseCpuCores(IDictionary<string, ResourceQuantity>? map, string key)
    {
        if (map is null || !map.TryGetValue(key, out var qty))
        {
            return 0;
        }

        var s = qty.ToString().Trim();
        if (string.IsNullOrEmpty(s))
        {
            return 0;
        }
        if (s.EndsWith('m') && double.TryParse(s[..^1], NumberStyles.Float, CultureInfo.InvariantCulture, out var millis))
        {
            return Math.Round(millis / 1000.0, 3);
        }

        return double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out var cores) ? cores : 0;
    }

    public static long ParseMemoryBytes(IDictionary<string, ResourceQuantity>? map, string key)
    {
        if (map is null || !map.TryGetValue(key, out var qty))
        {
            return 0;
        }

        var s = qty.ToString().Trim();
        if (string.IsNullOrEmpty(s))
        {
            return 0;
        }
        (string Suffix, long Mult)[] suffixes =
        [
            ("Ki", 1024L),
            ("Mi", 1024L * 1024L),
            ("Gi", 1024L * 1024L * 1024L),
            ("Ti", 1024L * 1024L * 1024L * 1024L),
            ("K", 1000L),
            ("M", 1000L * 1000L),
            ("G", 1000L * 1000L * 1000L),
            ("T", 1000L * 1000L * 1000L * 1000L)
        ];

        foreach (var (suffix, mult) in suffixes)
        {
            if (s.EndsWith(suffix, StringComparison.Ordinal) &&
                double.TryParse(s[..^suffix.Length], NumberStyles.Float, CultureInfo.InvariantCulture, out var val))
            {
                return (long)(val * mult);
            }
        }

        return long.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var raw) ? raw : 0;
    }

    public static int? ParsePodsCount(IDictionary<string, ResourceQuantity>? map, string key = "pods")
    {
        if (map is null || !map.TryGetValue(key, out var qty))
        {
            return null;
        }

        var s = qty.ToString().Trim();
        if (string.IsNullOrEmpty(s))
        {
            return null;
        }

        return int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var count) ? count : null;
    }
}
