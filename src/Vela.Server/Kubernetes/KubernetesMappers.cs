using System.Globalization;
using k8s;
using k8s.Models;

namespace Vela.Server.Kubernetes;

public static class KubernetesMappers
{
    public static object MapNamespace(V1Namespace ns) => new
    {
        name = ns.Metadata?.Name ?? string.Empty,
        status = ns.Status?.Phase ?? "Active",
        labels = ns.Metadata?.Labels ?? new Dictionary<string, string>(),
        createdAt = ns.Metadata?.CreationTimestamp,
        resourceVersion = ns.Metadata?.ResourceVersion
    };

    public static object MapNodeSummary(V1Node node)
    {
        var readyCondition = node.Status?.Conditions?.FirstOrDefault(c => c.Type == "Ready");
        var status = readyCondition?.Status switch
        {
            "True" => "Ready",
            "False" => "NotReady",
            _ => "Unknown"
        };

        var roles = (node.Metadata?.Labels ?? new Dictionary<string, string>())
            .Keys
            .Where(k => k.StartsWith("node-role.kubernetes.io/", StringComparison.Ordinal))
            .Select(k => k["node-role.kubernetes.io/".Length..])
            .Where(r => !string.IsNullOrEmpty(r))
            .ToArray();

        var addresses = (node.Status?.Addresses ?? [])
            .Select(a => new { type = a.Type, address = a.Address })
            .ToArray();
        var internalIP = node.Status?.Addresses?
            .FirstOrDefault(a => string.Equals(a.Type, "InternalIP", StringComparison.Ordinal))
            ?.Address;

        return new
        {
            name = node.Metadata?.Name ?? string.Empty,
            status,
            roles = roles.Length == 0 ? ["worker"] : roles,
            internalIP,
            addresses,
            kubeletVersion = node.Status?.NodeInfo?.KubeletVersion ?? string.Empty,
            osImage = node.Status?.NodeInfo?.OsImage ?? string.Empty,
            containerRuntimeVersion = node.Status?.NodeInfo?.ContainerRuntimeVersion ?? string.Empty,
            capacity = new
            {
                cpu = ParseCpuCores(node.Status?.Capacity, "cpu"),
                memoryBytes = ParseMemoryBytes(node.Status?.Capacity, "memory"),
                pods = ParsePodsCount(node.Status?.Capacity, "pods")
            },
            allocatable = new
            {
                cpu = ParseCpuCores(node.Status?.Allocatable, "cpu"),
                memoryBytes = ParseMemoryBytes(node.Status?.Allocatable, "memory"),
                pods = ParsePodsCount(node.Status?.Allocatable, "pods")
            },
            usage = (object?)null, // Metrics server out of MVP scope
            conditions = (node.Status?.Conditions ?? []).Select(c => new
            {
                type = c.Type,
                status = c.Status,
                reason = c.Reason,
                message = c.Message,
                lastTransitionTime = c.LastTransitionTime
            }),
            createdAt = node.Metadata?.CreationTimestamp,
            resourceVersion = node.Metadata?.ResourceVersion
        };
    }

    public static object MapNodeDetail(V1Node node)
    {
        var summary = MapNodeSummary(node);
        return new
        {
            summary,
            addresses = (node.Status?.Addresses ?? []).Select(a => new { type = a.Type, address = a.Address }),
            taints = (node.Spec?.Taints ?? []).Select(t => new { key = t.Key, value = t.Value, effect = t.Effect }),
            labels = node.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = node.Metadata?.Annotations ?? new Dictionary<string, string>(),
            nodeInfo = node.Status?.NodeInfo
        };
    }

    public static object MapEvent(Corev1Event ev) => new
    {
        name = ev.Metadata?.Name ?? string.Empty,
        @namespace = ev.Metadata?.NamespaceProperty ?? string.Empty,
        type = ev.Type ?? "Normal",
        reason = ev.Reason ?? string.Empty,
        message = ev.Message ?? string.Empty,
        count = ev.Count ?? 1,
        involvedObject = new
        {
            kind = ev.InvolvedObject?.Kind,
            name = ev.InvolvedObject?.Name,
            @namespace = ev.InvolvedObject?.NamespaceProperty
        },
        source = ev.Source?.Component ?? ev.ReportingComponent ?? string.Empty,
        firstTimestamp = ev.FirstTimestamp ?? ev.EventTime ?? ev.Metadata?.CreationTimestamp,
        lastTimestamp = ev.LastTimestamp ?? ev.EventTime ?? ev.Metadata?.CreationTimestamp,
        resourceVersion = ev.Metadata?.ResourceVersion
    };

    public static object MapPodSummary(V1Pod pod)
    {
        var statuses = pod.Status?.ContainerStatuses ?? [];
        var readyCount = statuses.Count(s => s.Ready);
        var totalCount = pod.Spec?.Containers?.Count ?? statuses.Count;
        var restarts = statuses.Sum(s => s.RestartCount);

        return new
        {
            name = pod.Metadata?.Name ?? string.Empty,
            @namespace = pod.Metadata?.NamespaceProperty ?? string.Empty,
            phase = pod.Status?.Phase ?? "Unknown",
            status = ComputePodStatusReason(pod),
            readyContainers = readyCount,
            totalContainers = totalCount,
            restarts,
            nodeName = pod.Spec?.NodeName,
            podIP = pod.Status?.PodIP,
            labels = pod.Metadata?.Labels ?? new Dictionary<string, string>(),
            createdAt = pod.Metadata?.CreationTimestamp,
            resourceVersion = pod.Metadata?.ResourceVersion
        };
    }

    public static object MapPodDetail(V1Pod pod)
    {
        var summary = MapPodSummary(pod);
        return new
        {
            summary,
            hostIP = pod.Status?.HostIP,
            startTime = pod.Status?.StartTime,
            qosClass = pod.Status?.QosClass,
            serviceAccountName = pod.Spec?.ServiceAccountName,
            ownerReferences = (pod.Metadata?.OwnerReferences ?? []).Select(o => new
            {
                kind = o.Kind,
                name = o.Name,
                uid = o.Uid
            }),
            labels = pod.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = pod.Metadata?.Annotations ?? new Dictionary<string, string>(),
            containers = (pod.Spec?.Containers ?? []).Select(c => new
            {
                name = c.Name,
                image = c.Image,
                ports = (c.Ports ?? []).Select(p => new { p.Name, p.ContainerPort, p.Protocol }),
                resources = c.Resources
            }),
            initContainers = (pod.Spec?.InitContainers ?? []).Select(c => new
            {
                name = c.Name,
                image = c.Image
            }),
            containerStatuses = (pod.Status?.ContainerStatuses ?? []).Select(cs => new
            {
                name = cs.Name,
                ready = cs.Ready,
                restartCount = cs.RestartCount,
                image = cs.Image,
                started = cs.Started,
                state = cs.State?.Running is not null ? "Running"
                    : cs.State?.Waiting is not null ? cs.State.Waiting.Reason ?? "Waiting"
                    : cs.State?.Terminated is not null ? cs.State.Terminated.Reason ?? "Terminated"
                    : "Unknown",
                waitingMessage = cs.State?.Waiting?.Message
            }),
            conditions = (pod.Status?.Conditions ?? []).Select(c => new
            {
                type = c.Type,
                status = c.Status,
                reason = c.Reason,
                message = c.Message,
                lastTransitionTime = c.LastTransitionTime
            }),
            // Only volume names & types (never Secret contents)
            volumes = (pod.Spec?.Volumes ?? []).Select(v => new
            {
                name = v.Name,
                type = v.Secret is not null ? "Secret"
                    : v.ConfigMap is not null ? "ConfigMap"
                    : v.PersistentVolumeClaim is not null ? "PersistentVolumeClaim"
                    : v.EmptyDir is not null ? "EmptyDir"
                    : v.HostPath is not null ? "HostPath"
                    : "Other"
            })
        };
    }

    public static object MapDeploymentSummary(V1Deployment dep)
    {
        var desired = dep.Spec?.Replicas ?? 1;
        var ready = dep.Status?.ReadyReplicas ?? 0;
        var available = dep.Status?.AvailableReplicas ?? 0;
        var updated = dep.Status?.UpdatedReplicas ?? 0;

        var status = ComputeDeploymentStatus(dep);
        var images = (dep.Spec?.Template?.Spec?.Containers ?? [])
            .Select(c => c.Image)
            .Where(i => !string.IsNullOrEmpty(i))
            .ToArray();

        return new
        {
            name = dep.Metadata?.Name ?? string.Empty,
            @namespace = dep.Metadata?.NamespaceProperty ?? string.Empty,
            replicas = desired,
            readyReplicas = ready,
            availableReplicas = available,
            updatedReplicas = updated,
            status,
            images,
            labels = dep.Metadata?.Labels ?? new Dictionary<string, string>(),
            createdAt = dep.Metadata?.CreationTimestamp,
            resourceVersion = dep.Metadata?.ResourceVersion,
            generation = dep.Metadata?.Generation
        };
    }

    public static object MapDeploymentDetail(V1Deployment dep)
    {
        var summary = MapDeploymentSummary(dep);
        return new
        {
            summary,
            generation = dep.Metadata?.Generation,
            strategy = dep.Spec?.Strategy?.Type ?? "RollingUpdate",
            selector = dep.Spec?.Selector?.MatchLabels ?? new Dictionary<string, string>(),
            templateLabels = dep.Spec?.Template?.Metadata?.Labels ?? new Dictionary<string, string>(),
            labels = dep.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = dep.Metadata?.Annotations ?? new Dictionary<string, string>(),
            containers = (dep.Spec?.Template?.Spec?.Containers ?? []).Select(c => new
            {
                name = c.Name,
                image = c.Image,
                ports = (c.Ports ?? []).Select(p => new { p.Name, p.ContainerPort, p.Protocol })
            }),
            conditions = (dep.Status?.Conditions ?? []).Select(c => new
            {
                type = c.Type,
                status = c.Status,
                reason = c.Reason,
                message = c.Message,
                lastTransitionTime = c.LastTransitionTime
            })
        };
    }

    public static object MapServiceSummary(V1Service svc) => new
    {
        name = svc.Metadata?.Name ?? string.Empty,
        @namespace = svc.Metadata?.NamespaceProperty ?? string.Empty,
        type = svc.Spec?.Type ?? "ClusterIP",
        clusterIP = svc.Spec?.ClusterIP,
        externalIPs = svc.Spec?.ExternalIPs ?? [],
        loadBalancerIPs = (svc.Status?.LoadBalancer?.Ingress ?? [])
            .Select(i => i.Ip ?? i.Hostname)
            .Where(x => !string.IsNullOrEmpty(x))
            .ToArray(),
        ports = (svc.Spec?.Ports ?? []).Select(p => new
        {
            name = p.Name,
            port = p.Port,
            targetPort = p.TargetPort?.Value,
            nodePort = p.NodePort,
            protocol = p.Protocol ?? "TCP"
        }),
        selector = svc.Spec?.Selector ?? new Dictionary<string, string>(),
        labels = svc.Metadata?.Labels ?? new Dictionary<string, string>(),
        createdAt = svc.Metadata?.CreationTimestamp,
        resourceVersion = svc.Metadata?.ResourceVersion
    };

    public static object MapIngressSummary(V1Ingress ing)
    {
        var hosts = (ing.Spec?.Rules ?? [])
            .Select(r => r.Host)
            .Where(h => !string.IsNullOrEmpty(h))
            .Distinct(StringComparer.Ordinal)
            .ToArray();

        return new
        {
            name = ing.Metadata?.Name ?? string.Empty,
            @namespace = ing.Metadata?.NamespaceProperty ?? string.Empty,
            ingressClassName = ing.Spec?.IngressClassName,
            hosts,
            rules = (ing.Spec?.Rules ?? []).Select(r => new
            {
                host = r.Host,
                paths = (r.Http?.Paths ?? []).Select(p => new
                {
                    path = p.Path,
                    pathType = p.PathType,
                    serviceName = p.Backend?.Service?.Name,
                    servicePort = p.Backend?.Service?.Port?.Number?.ToString(CultureInfo.InvariantCulture)
                                  ?? p.Backend?.Service?.Port?.Name
                })
            }),
            tls = (ing.Spec?.Tls ?? []).Select(t => new
            {
                hosts = t.Hosts ?? [],
                secretName = t.SecretName
            }),
            loadBalancerIPs = (ing.Status?.LoadBalancer?.Ingress ?? [])
                .Select(i => i.Ip ?? i.Hostname)
                .Where(x => !string.IsNullOrEmpty(x))
                .ToArray(),
            labels = ing.Metadata?.Labels ?? new Dictionary<string, string>(),
            createdAt = ing.Metadata?.CreationTimestamp,
            resourceVersion = ing.Metadata?.ResourceVersion
        };
    }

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
