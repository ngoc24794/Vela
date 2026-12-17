using k8s.Models;

namespace Vela.Server.Kubernetes.Networking;

public static class NetworkingMappers
{
    public static object MapNetworkPolicySummary(V1NetworkPolicy np) => new
    {
        name = np.Metadata?.Name ?? string.Empty,
        @namespace = np.Metadata?.NamespaceProperty ?? string.Empty,
        uid = np.Metadata?.Uid,
        resourceVersion = np.Metadata?.ResourceVersion,
        creationTimestamp = np.Metadata?.CreationTimestamp,
        podSelector = np.Spec?.PodSelector?.MatchLabels ?? new Dictionary<string, string>(),
        policyTypes = np.Spec?.PolicyTypes ?? [],
        ingressRuleCount = np.Spec?.Ingress?.Count ?? 0,
        egressRuleCount = np.Spec?.Egress?.Count ?? 0,
        labels = np.Metadata?.Labels ?? new Dictionary<string, string>()
    };

    public static object MapNetworkPolicyDetail(V1NetworkPolicy np) => new
    {
        name = np.Metadata?.Name ?? string.Empty,
        @namespace = np.Metadata?.NamespaceProperty ?? string.Empty,
        uid = np.Metadata?.Uid,
        resourceVersion = np.Metadata?.ResourceVersion,
        creationTimestamp = np.Metadata?.CreationTimestamp,
        podSelector = np.Spec?.PodSelector?.MatchLabels ?? new Dictionary<string, string>(),
        policyTypes = np.Spec?.PolicyTypes ?? [],
        ingressRuleCount = np.Spec?.Ingress?.Count ?? 0,
        egressRuleCount = np.Spec?.Egress?.Count ?? 0,
        ingressRules = np.Spec?.Ingress ?? [],
        egressRules = np.Spec?.Egress ?? [],
        labels = np.Metadata?.Labels ?? new Dictionary<string, string>(),
        annotations = np.Metadata?.Annotations ?? new Dictionary<string, string>()
    };

    public static object MapIngressClassSummary(V1IngressClass ic)
    {
        var annotations = ic.Metadata?.Annotations ?? new Dictionary<string, string>();
        var isDefault = annotations.TryGetValue("ingressclass.kubernetes.io/is-default-class", out var val) &&
                        string.Equals(val, "true", StringComparison.OrdinalIgnoreCase);

        return new
        {
            name = ic.Metadata?.Name ?? string.Empty,
            uid = ic.Metadata?.Uid,
            resourceVersion = ic.Metadata?.ResourceVersion,
            creationTimestamp = ic.Metadata?.CreationTimestamp,
            controller = ic.Spec?.Controller ?? string.Empty,
            isDefault,
            labels = ic.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapIngressClassDetail(V1IngressClass ic)
    {
        var annotations = ic.Metadata?.Annotations ?? new Dictionary<string, string>();
        var isDefault = annotations.TryGetValue("ingressclass.kubernetes.io/is-default-class", out var val) &&
                        string.Equals(val, "true", StringComparison.OrdinalIgnoreCase);

        return new
        {
            name = ic.Metadata?.Name ?? string.Empty,
            uid = ic.Metadata?.Uid,
            resourceVersion = ic.Metadata?.ResourceVersion,
            creationTimestamp = ic.Metadata?.CreationTimestamp,
            controller = ic.Spec?.Controller ?? string.Empty,
            isDefault,
            parameters = ic.Spec?.Parameters,
            labels = ic.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations
        };
    }

    public static object MapEndpointsSummary(V1Endpoints ep)
    {
        var subsets = ep.Subsets ?? [];
        var readyCount = subsets.Sum(s => s.Addresses?.Count ?? 0);
        var notReadyCount = subsets.Sum(s => s.NotReadyAddresses?.Count ?? 0);
        var ports = subsets
            .SelectMany(s => s.Ports ?? [])
            .Select(p => new { name = p.Name, port = p.Port, protocol = p.Protocol ?? "TCP" })
            .Distinct()
            .ToArray();

        return new
        {
            name = ep.Metadata?.Name ?? string.Empty,
            @namespace = ep.Metadata?.NamespaceProperty ?? string.Empty,
            uid = ep.Metadata?.Uid,
            resourceVersion = ep.Metadata?.ResourceVersion,
            creationTimestamp = ep.Metadata?.CreationTimestamp,
            readyAddressCount = readyCount,
            notReadyAddressCount = notReadyCount,
            ports,
            labels = ep.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapEndpointsDetail(V1Endpoints ep)
    {
        var subsets = ep.Subsets ?? [];
        var readyCount = subsets.Sum(s => s.Addresses?.Count ?? 0);
        var notReadyCount = subsets.Sum(s => s.NotReadyAddresses?.Count ?? 0);
        var ports = subsets
            .SelectMany(s => s.Ports ?? [])
            .Select(p => new { name = p.Name, port = p.Port, protocol = p.Protocol ?? "TCP" })
            .Distinct()
            .ToArray();

        return new
        {
            name = ep.Metadata?.Name ?? string.Empty,
            @namespace = ep.Metadata?.NamespaceProperty ?? string.Empty,
            uid = ep.Metadata?.Uid,
            resourceVersion = ep.Metadata?.ResourceVersion,
            creationTimestamp = ep.Metadata?.CreationTimestamp,
            readyAddressCount = readyCount,
            notReadyAddressCount = notReadyCount,
            ports,
            subsets = subsets.Select(s => new
            {
                addresses = (s.Addresses ?? []).Select(a => new
                {
                    ip = a.Ip,
                    nodeName = a.NodeName,
                    targetRef = a.TargetRef is null ? null : new { kind = a.TargetRef.Kind, name = a.TargetRef.Name, @namespace = a.TargetRef.NamespaceProperty }
                }).ToArray(),
                notReadyAddresses = (s.NotReadyAddresses ?? []).Select(a => new
                {
                    ip = a.Ip,
                    nodeName = a.NodeName,
                    targetRef = a.TargetRef is null ? null : new { kind = a.TargetRef.Kind, name = a.TargetRef.Name, @namespace = a.TargetRef.NamespaceProperty }
                }).ToArray(),
                ports = (s.Ports ?? []).Select(p => new { name = p.Name, port = p.Port, protocol = p.Protocol ?? "TCP" }).ToArray()
            }).ToArray(),
            labels = ep.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = ep.Metadata?.Annotations ?? new Dictionary<string, string>()
        };
    }

    public static object MapEndpointSliceSummary(V1EndpointSlice slice)
    {
        var endpoints = slice.Endpoints ?? [];
        var readyCount = endpoints.Count(e => e.Conditions?.Ready == true);
        var notReadyCount = endpoints.Count - readyCount;
        var ports = (slice.Ports ?? [])
            .Select(p => new { name = p.Name, port = p.Port, protocol = p.Protocol ?? "TCP" })
            .ToArray();

        return new
        {
            name = slice.Metadata?.Name ?? string.Empty,
            @namespace = slice.Metadata?.NamespaceProperty ?? string.Empty,
            uid = slice.Metadata?.Uid,
            resourceVersion = slice.Metadata?.ResourceVersion,
            creationTimestamp = slice.Metadata?.CreationTimestamp,
            addressType = slice.AddressType ?? "IPv4",
            readyCount,
            notReadyCount,
            ports,
            labels = slice.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapEndpointSliceDetail(V1EndpointSlice slice)
    {
        var endpoints = slice.Endpoints ?? [];
        var readyCount = endpoints.Count(e => e.Conditions?.Ready == true);
        var notReadyCount = endpoints.Count - readyCount;
        var ports = (slice.Ports ?? [])
            .Select(p => new { name = p.Name, port = p.Port, protocol = p.Protocol ?? "TCP" })
            .ToArray();

        return new
        {
            name = slice.Metadata?.Name ?? string.Empty,
            @namespace = slice.Metadata?.NamespaceProperty ?? string.Empty,
            uid = slice.Metadata?.Uid,
            resourceVersion = slice.Metadata?.ResourceVersion,
            creationTimestamp = slice.Metadata?.CreationTimestamp,
            addressType = slice.AddressType ?? "IPv4",
            readyCount,
            notReadyCount,
            ports,
            endpoints = endpoints.Select(e => new
            {
                addresses = e.Addresses ?? [],
                ready = e.Conditions?.Ready ?? false,
                serving = e.Conditions?.Serving ?? false,
                terminating = e.Conditions?.Terminating ?? false,
                nodeName = e.NodeName,
                targetRef = e.TargetRef is null ? null : new { kind = e.TargetRef.Kind, name = e.TargetRef.Name, @namespace = e.TargetRef.NamespaceProperty }
            }).ToArray(),
            labels = slice.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = slice.Metadata?.Annotations ?? new Dictionary<string, string>()
        };
    }
}
