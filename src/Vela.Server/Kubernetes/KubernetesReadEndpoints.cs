using System.Globalization;
using System.Net;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;

namespace Vela.Server.Kubernetes;

public static class KubernetesReadEndpoints
{
    public static IEndpointRouteBuilder MapKubernetesReadEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1").WithTags("KubernetesRead");

        api.MapGet("/overview", GetOverviewAsync);
        api.MapGet("/namespaces", ListNamespacesAsync);
        api.MapGet("/namespaces/{name}", GetNamespaceAsync);
        api.MapGet("/nodes", ListNodesAsync);
        api.MapGet("/nodes/{name}", GetNodeAsync);
        api.MapGet("/events", ListEventsAsync);

        api.MapGet("/namespaces/{ns}/pods", ListPodsAsync);
        api.MapGet("/namespaces/{ns}/pods/{name}", GetPodAsync);

        api.MapGet("/namespaces/{ns}/deployments", ListDeploymentsAsync);
        api.MapGet("/namespaces/{ns}/deployments/{name}", GetDeploymentAsync);
        api.MapGet("/namespaces/{ns}/deployments/{name}/revisions", GetDeploymentRevisionsAsync);

        api.MapGet("/namespaces/{ns}/services", ListServicesAsync);
        api.MapGet("/namespaces/{ns}/services/{name}", GetServiceAsync);

        api.MapGet("/namespaces/{ns}/ingresses", ListIngressesAsync);
        api.MapGet("/namespaces/{ns}/ingresses/{name}", GetIngressAsync);

        api.MapGet("/resources/{kind}/{name}/yaml", GetResourceYamlAsync);

        return endpoints;
    }

    private static async Task<IResult> ListNamespacesAsync(
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await ExecuteReadAsync(
            () => client.CoreV1.ListNamespaceAsync(
                continueParameter: @continue,
                limit: ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "Namespace", null, null, ct);

        return Results.Ok(new
        {
            items = list.Items.Select(KubernetesMappers.MapNamespace),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetNamespaceAsync(
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var ns = await ExecuteReadAsync(
            () => client.CoreV1.ReadNamespaceAsync(name, cancellationToken: ct),
            httpContext, user, audit, "Namespace", null, name, ct);

        return Results.Ok(new
        {
            name = ns.Metadata?.Name ?? string.Empty,
            uid = ns.Metadata?.Uid,
            resourceVersion = ns.Metadata?.ResourceVersion,
            creationTimestamp = ns.Metadata?.CreationTimestamp,
            status = ns.Status?.Phase ?? "Active",
            labels = ns.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = ns.Metadata?.Annotations ?? new Dictionary<string, string>(),
            finalizers = ns.Spec?.Finalizers ?? []
        });
    }

    private static async Task<IResult> ListNodesAsync(
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        int? limit,
        string? @continue,
        string? sort,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await ExecuteReadAsync(
            () => client.CoreV1.ListNodeAsync(
                continueParameter: @continue,
                limit: ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "Node", null, null, ct);

        var items = string.Equals(sort, "name_desc", StringComparison.OrdinalIgnoreCase)
            ? list.Items.OrderByDescending(n => n.Metadata?.Name)
            : list.Items.OrderBy(n => n.Metadata?.Name);

        return Results.Ok(new
        {
            items = items.Select(KubernetesMappers.MapNodeSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetNodeAsync(
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var node = await ExecuteReadAsync(
            () => client.CoreV1.ReadNodeAsync(name, cancellationToken: ct),
            httpContext, user, audit, "Node", null, name, ct);

        return Results.Ok(KubernetesMappers.MapNodeDetail(node));
    }

    private static async Task<IResult> ListEventsAsync(
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? @namespace,
        string? involvedObjectName,
        string? type,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var fieldParts = new List<string>();
        if (!string.IsNullOrWhiteSpace(involvedObjectName))
        {
            fieldParts.Add($"involvedObject.name={involvedObjectName.Trim()}");
        }
        if (!string.IsNullOrWhiteSpace(type))
        {
            fieldParts.Add($"type={type.Trim()}");
        }
        var fieldSelector = fieldParts.Count > 0 ? string.Join(",", fieldParts) : null;

        var list = await ExecuteReadAsync(
            () => string.IsNullOrWhiteSpace(@namespace)
                ? client.CoreV1.ListEventForAllNamespacesAsync(
                    continueParameter: @continue,
                    fieldSelector: fieldSelector,
                    limit: ClampLimit(limit),
                    cancellationToken: ct)
                : client.CoreV1.ListNamespacedEventAsync(
                    @namespace.Trim(),
                    continueParameter: @continue,
                    fieldSelector: fieldSelector,
                    limit: ClampLimit(limit),
                    cancellationToken: ct),
            httpContext, user, audit, "Event", @namespace, null, ct);

        var ordered = list.Items
            .OrderByDescending(e => e.LastTimestamp ?? e.EventTime ?? e.Metadata?.CreationTimestamp)
            .Select(KubernetesMappers.MapEvent);

        return Results.Ok(new
        {
            items = ordered,
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> ListPodsAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        string? fieldSelector,
        string? status,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await ExecuteReadAsync(
            () => client.CoreV1.ListNamespacedPodAsync(
                ns,
                continueParameter: @continue,
                fieldSelector: fieldSelector,
                labelSelector: labelSelector,
                limit: ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "Pod", ns, null, ct);

        IEnumerable<V1Pod> filtered = list.Items;
        if (!string.IsNullOrWhiteSpace(status))
        {
            var s = status.Trim();
            filtered = filtered.Where(p =>
                string.Equals(KubernetesMappers.ComputePodStatusReason(p), s, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(p.Status?.Phase, s, StringComparison.OrdinalIgnoreCase));
        }

        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            filtered = filtered.Where(p =>
                (p.Metadata?.Name?.Contains(term, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (p.Spec?.NodeName?.Contains(term, StringComparison.OrdinalIgnoreCase) ?? false));
        }

        filtered = sort?.ToLowerInvariant() switch
        {
            "name_desc" => filtered.OrderByDescending(p => p.Metadata?.Name),
            "restarts_desc" => filtered.OrderByDescending(p => p.Status?.ContainerStatuses?.Sum(c => c.RestartCount) ?? 0),
            "created_desc" => filtered.OrderByDescending(p => p.Metadata?.CreationTimestamp),
            _ => filtered.OrderBy(p => p.Metadata?.Name)
        };

        return Results.Ok(new
        {
            items = filtered.Select(KubernetesMappers.MapPodSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetPodAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var pod = await ExecuteReadAsync(
            () => client.CoreV1.ReadNamespacedPodAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Pod", ns, name, ct);

        return Results.Ok(KubernetesMappers.MapPodDetail(pod));
    }

    private static async Task<IResult> ListDeploymentsAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        string? q,
        string? sort,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await ExecuteReadAsync(
            () => client.AppsV1.ListNamespacedDeploymentAsync(
                ns,
                continueParameter: @continue,
                labelSelector: labelSelector,
                limit: ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "Deployment", ns, null, ct);

        IEnumerable<V1Deployment> filtered = list.Items;
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            filtered = filtered.Where(d => d.Metadata?.Name?.Contains(term, StringComparison.OrdinalIgnoreCase) ?? false);
        }

        filtered = sort?.ToLowerInvariant() switch
        {
            "name_desc" => filtered.OrderByDescending(d => d.Metadata?.Name),
            "created_desc" => filtered.OrderByDescending(d => d.Metadata?.CreationTimestamp),
            _ => filtered.OrderBy(d => d.Metadata?.Name)
        };

        return Results.Ok(new
        {
            items = filtered.Select(KubernetesMappers.MapDeploymentSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetDeploymentAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var dep = await ExecuteReadAsync(
            () => client.AppsV1.ReadNamespacedDeploymentAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Deployment", ns, name, ct);

        return Results.Ok(KubernetesMappers.MapDeploymentDetail(dep));
    }

    private static async Task<IResult> GetDeploymentRevisionsAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var dep = await ExecuteReadAsync(
            () => client.AppsV1.ReadNamespacedDeploymentAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Deployment", ns, name, ct);

        var rsList = await ExecuteReadAsync(
            () => client.AppsV1.ListNamespacedReplicaSetAsync(ns, cancellationToken: ct),
            httpContext, user, audit, "ReplicaSet", ns, null, ct);

        var depUid = dep.Metadata?.Uid;
        var currentRev = dep.Metadata?.Annotations?.TryGetValue("deployment.kubernetes.io/revision", out var cr) == true ? cr : null;

        var owned = rsList.Items
            .Where(rs => rs.Metadata?.OwnerReferences?.Any(o =>
                string.Equals(o.Kind, "Deployment", StringComparison.Ordinal) &&
                ((!string.IsNullOrEmpty(depUid) && string.Equals(o.Uid, depUid, StringComparison.Ordinal)) ||
                 string.Equals(o.Name, name, StringComparison.Ordinal))) == true)
            .Select(rs =>
            {
                var revStr = rs.Metadata?.Annotations?.TryGetValue("deployment.kubernetes.io/revision", out var r) == true ? r : "0";
                _ = int.TryParse(revStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out var revNum);
                return new
                {
                    revision = revNum,
                    name = rs.Metadata?.Name ?? string.Empty,
                    replicas = rs.Spec?.Replicas ?? 0,
                    readyReplicas = rs.Status?.ReadyReplicas ?? 0,
                    images = (rs.Spec?.Template?.Spec?.Containers ?? []).Select(c => c.Image).Where(i => !string.IsNullOrEmpty(i)).ToArray(),
                    createdAt = rs.Metadata?.CreationTimestamp,
                    isCurrent = currentRev is not null && string.Equals(revStr, currentRev, StringComparison.Ordinal)
                };
            })
            .OrderByDescending(x => x.revision)
            .ToList();

        return Results.Ok(new { items = owned });
    }

    private static async Task<IResult> ListServicesAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await ExecuteReadAsync(
            () => client.CoreV1.ListNamespacedServiceAsync(
                ns,
                continueParameter: @continue,
                labelSelector: labelSelector,
                limit: ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "Service", ns, null, ct);

        return Results.Ok(new
        {
            items = list.Items.OrderBy(s => s.Metadata?.Name).Select(KubernetesMappers.MapServiceSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetServiceAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var svc = await ExecuteReadAsync(
            () => client.CoreV1.ReadNamespacedServiceAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Service", ns, name, ct);

        object? endpointsSummary = null;
        try
        {
            var ep = await client.CoreV1.ReadNamespacedEndpointsAsync(name, ns, cancellationToken: ct);
            var readyAddresses = (ep.Subsets ?? []).SelectMany(s => s.Addresses ?? []).Select(a => a.Ip).ToArray();
            var notReadyAddresses = (ep.Subsets ?? []).SelectMany(s => s.NotReadyAddresses ?? []).Select(a => a.Ip).ToArray();
            endpointsSummary = new { readyAddresses, notReadyAddresses };
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden)
        {
            // Endpoints may not exist (e.g., ExternalName) or user lacks endpoints RBAC.
        }

        return Results.Ok(new
        {
            summary = KubernetesMappers.MapServiceSummary(svc),
            sessionAffinity = svc.Spec?.SessionAffinity,
            labels = svc.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = svc.Metadata?.Annotations ?? new Dictionary<string, string>(),
            endpoints = endpointsSummary
        });
    }

    private static async Task<IResult> ListIngressesAsync(
        string ns,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? labelSelector,
        int? limit,
        string? @continue,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var list = await ExecuteReadAsync(
            () => client.NetworkingV1.ListNamespacedIngressAsync(
                ns,
                continueParameter: @continue,
                labelSelector: labelSelector,
                limit: ClampLimit(limit),
                cancellationToken: ct),
            httpContext, user, audit, "Ingress", ns, null, ct);

        return Results.Ok(new
        {
            items = list.Items.OrderBy(i => i.Metadata?.Name).Select(KubernetesMappers.MapIngressSummary),
            continueToken = list.Metadata?.ContinueProperty,
            resourceVersion = list.Metadata?.ResourceVersion
        });
    }

    private static async Task<IResult> GetIngressAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var ing = await ExecuteReadAsync(
            () => client.NetworkingV1.ReadNamespacedIngressAsync(name, ns, cancellationToken: ct),
            httpContext, user, audit, "Ingress", ns, name, ct);

        return Results.Ok(new
        {
            summary = KubernetesMappers.MapIngressSummary(ing),
            labels = ing.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = ing.Metadata?.Annotations ?? new Dictionary<string, string>()
        });
    }

    private static async Task<IResult> GetResourceYamlAsync(
        string kind,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? @namespace,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        if (!KubernetesResourceRegistry.TryGetByKind(kind, out var descriptor))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND", $"Unsupported resource kind '{kind}'.");
        }

        var normalizedKind = descriptor.Kind.ToLowerInvariant();
        string? nsVal = descriptor.IsClusterScoped
            ? null
            : KubernetesEndpointHelpers.RequireNamespace(@namespace, descriptor.Kind);

        using var client = k8sFactory.CreateForUser(user);
        if (string.Equals(descriptor.Kind, "Secret", StringComparison.Ordinal))
        {
            var secret = await ExecuteReadAsync(
                () => client.CoreV1.ReadNamespacedSecretAsync(name, nsVal!, cancellationToken: ct),
                httpContext, user, audit, "Secret", nsVal, name, ct);
            var masked = Vela.Server.Mutations.YamlApplyService.MaskSecretCopy(secret);
            return Results.Ok(new
            {
                kind = normalizedKind,
                name,
                @namespace = nsVal,
                resourceVersion = secret.Metadata?.ResourceVersion,
                generation = secret.Metadata?.Generation,
                yaml = KubernetesMappingHelpers.SerializeWithoutManagedFields(masked)
            });
        }

        var itemPath = descriptor.BuildItemPath(name, nsVal);
        var rawJson = await ExecuteReadAsync(
            async () =>
            {
                var concreteClient = (k8s.Kubernetes)client;
                var baseUri = concreteClient.BaseUri.ToString().TrimEnd('/');
                using var req = new HttpRequestMessage(HttpMethod.Get, $"{baseUri}{itemPath}");
                if (concreteClient.Credentials is not null)
                {
                    await concreteClient.Credentials.ProcessHttpRequestAsync(req, ct);
                }

                using var resp = await concreteClient.HttpClient.SendAsync(req, ct);
                var body = await resp.Content.ReadAsStringAsync(ct);
                if (!resp.IsSuccessStatusCode)
                {
                    throw new HttpOperationException($"Kubernetes GET returned {(int)resp.StatusCode}")
                    {
                        Response = new HttpResponseMessageWrapper(resp, body)
                    };
                }

                return body;
            },
            httpContext, user, audit, descriptor.Kind, nsVal, name, ct);

        string? resourceVersion = null;
        long? generation = null;
        using (var doc = System.Text.Json.JsonDocument.Parse(rawJson))
        {
            if (doc.RootElement.TryGetProperty("metadata", out var meta))
            {
                if (meta.TryGetProperty("resourceVersion", out var rvEl) && rvEl.ValueKind == System.Text.Json.JsonValueKind.String)
                {
                    resourceVersion = rvEl.GetString();
                }
                if (meta.TryGetProperty("generation", out var genEl) && genEl.TryGetInt64(out var genVal))
                {
                    generation = genVal;
                }
            }
        }

        var yaml = KubernetesMappingHelpers.SerializeRawJsonWithoutManagedFields(rawJson);
        return Results.Ok(new
        {
            kind = normalizedKind,
            name,
            @namespace = nsVal,
            resourceVersion,
            generation,
            yaml
        });
    }

    private static async Task<IResult> GetOverviewAsync(
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? @namespace,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var nsScope = string.IsNullOrWhiteSpace(@namespace) ? null : @namespace.Trim();

        var nsTask = TryReadSectionAsync(() => client.CoreV1.ListNamespaceAsync(limit: 500, cancellationToken: ct));
        var nodeTask = TryReadSectionAsync(() => client.CoreV1.ListNodeAsync(limit: 500, cancellationToken: ct));
        var podTask = TryReadSectionAsync(
            () => nsScope is null
                ? client.CoreV1.ListPodForAllNamespacesAsync(limit: 500, cancellationToken: ct)
                : client.CoreV1.ListNamespacedPodAsync(nsScope, limit: 500, cancellationToken: ct));
        var depTask = TryReadSectionAsync(
            () => nsScope is null
                ? client.AppsV1.ListDeploymentForAllNamespacesAsync(limit: 500, cancellationToken: ct)
                : client.AppsV1.ListNamespacedDeploymentAsync(nsScope, limit: 500, cancellationToken: ct));
        var svcTask = TryReadSectionAsync(
            () => nsScope is null
                ? client.CoreV1.ListServiceForAllNamespacesAsync(limit: 500, cancellationToken: ct)
                : client.CoreV1.ListNamespacedServiceAsync(nsScope, limit: 500, cancellationToken: ct));
        var ingTask = TryReadSectionAsync(
            () => nsScope is null
                ? client.NetworkingV1.ListIngressForAllNamespacesAsync(limit: 500, cancellationToken: ct)
                : client.NetworkingV1.ListNamespacedIngressAsync(nsScope, limit: 500, cancellationToken: ct));
        var evTask = TryReadSectionAsync(
            () => nsScope is null
                ? client.CoreV1.ListEventForAllNamespacesAsync(fieldSelector: "type=Warning", limit: 100, cancellationToken: ct)
                : client.CoreV1.ListNamespacedEventAsync(nsScope, fieldSelector: "type=Warning", limit: 100, cancellationToken: ct));

        await Task.WhenAll(nsTask, nodeTask, podTask, depTask, svcTask, ingTask, evTask);

        // Audit any 403-denied sections sequentially (EF Core DbContext is not thread-safe for concurrent saves).
        var deniedKinds = new List<string>();
        if (nsTask.Result.Denied) deniedKinds.Add("Namespace");
        if (nodeTask.Result.Denied) deniedKinds.Add("Node");
        if (podTask.Result.Denied) deniedKinds.Add("Pod");
        if (depTask.Result.Denied) deniedKinds.Add("Deployment");
        if (svcTask.Result.Denied) deniedKinds.Add("Service");
        if (ingTask.Result.Denied) deniedKinds.Add("Ingress");
        if (evTask.Result.Denied) deniedKinds.Add("Event");

        foreach (var deniedKind in deniedKinds)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ReadDenied,
                deniedKind, nsScope, null, new { source = "overview" }, "denied", 403, "Kubernetes RBAC denied.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
        }

        var namespaces = nsTask.Result;
        var nodes = nodeTask.Result;
        var pods = podTask.Result;
        var deps = depTask.Result;
        var svcs = svcTask.Result;
        var ings = ingTask.Result;
        var events = evTask.Result;

        var podItems = pods.Data?.Items ?? [];
        var runningPods = podItems.Count(p => string.Equals(p.Status?.Phase, "Running", StringComparison.Ordinal));
        var pendingPods = podItems.Count(p => string.Equals(p.Status?.Phase, "Pending", StringComparison.Ordinal));
        var succeededPods = podItems.Count(p => string.Equals(p.Status?.Phase, "Succeeded", StringComparison.Ordinal));
        var failedPods = podItems.Count(p => string.Equals(p.Status?.Phase, "Failed", StringComparison.Ordinal));
        var crashLoopPods = podItems.Count(p => KubernetesMappers.ComputePodStatusReason(p) is "CrashLoopBackOff" or "ImagePullBackOff" or "ErrImagePull");

        var depItems = deps.Data?.Items ?? [];
        var healthyDeps = depItems.Count(d => KubernetesMappers.ComputeDeploymentStatus(d) == "Healthy");
        var progressingDeps = depItems.Count(d => KubernetesMappers.ComputeDeploymentStatus(d) == "Progressing");
        var degradedDeps = depItems.Count(d => KubernetesMappers.ComputeDeploymentStatus(d) == "Degraded");

        var nodeItems = nodes.Data?.Items ?? [];
        var readyNodes = nodeItems.Count(n => n.Status?.Conditions?.Any(c => c.Type == "Ready" && c.Status == "True") == true);
        var totalCpu = Math.Round(nodeItems.Sum(n => KubernetesMappers.ParseCpuCores(n.Status?.Capacity, "cpu")), 2);
        var totalMem = nodeItems.Sum(n => KubernetesMappers.ParseMemoryBytes(n.Status?.Capacity, "memory"));

        var nsDist = podItems
            .GroupBy(p => p.Metadata?.NamespaceProperty ?? "default")
            .Select(g => new
            {
                @namespace = g.Key,
                pods = g.Count(),
                unhealthyPods = g.Count(p => KubernetesMappers.ComputePodStatusReason(p) is not ("Running" or "Succeeded"))
            })
            .OrderByDescending(x => x.pods)
            .Take(8)
            .ToList();

        var topIssues = new List<object>();
        foreach (var p in podItems)
        {
            var reason = KubernetesMappers.ComputePodStatusReason(p);
            if (reason is "CrashLoopBackOff" or "ImagePullBackOff" or "ErrImagePull" or "Pending" or "Failed" or "OOMKilled")
            {
                topIssues.Add(new
                {
                    kind = "Pod",
                    @namespace = p.Metadata?.NamespaceProperty ?? string.Empty,
                    name = p.Metadata?.Name ?? string.Empty,
                    reason,
                    message = p.Status?.ContainerStatuses?.FirstOrDefault(c => c.State?.Waiting is not null)?.State?.Waiting?.Message
                              ?? p.Status?.Message
                              ?? $"Pod is in {reason} state"
                });
            }
            if (topIssues.Count >= 10) break;
        }
        if (topIssues.Count < 10)
        {
            foreach (var d in depItems.Where(d => KubernetesMappers.ComputeDeploymentStatus(d) == "Degraded"))
            {
                topIssues.Add(new
                {
                    kind = "Deployment",
                    @namespace = d.Metadata?.NamespaceProperty ?? string.Empty,
                    name = d.Metadata?.Name ?? string.Empty,
                    reason = "Degraded",
                    message = $"{d.Status?.ReadyReplicas ?? 0}/{d.Spec?.Replicas ?? 1} replicas ready"
                });
                if (topIssues.Count >= 10) break;
            }
        }

        var warningEvents = (events.Data?.Items ?? [])
            .OrderByDescending(e => e.LastTimestamp ?? e.EventTime ?? e.Metadata?.CreationTimestamp)
            .Take(10)
            .Select(KubernetesMappers.MapEvent)
            .ToList();

        // Health score (0-100)
        var nodeRatio = nodeItems.Count > 0 ? (double)readyNodes / nodeItems.Count : 1.0;
        var podRatio = podItems.Count > 0 ? (double)(runningPods + succeededPods) / podItems.Count : 1.0;
        var depRatio = depItems.Count > 0 ? (double)healthyDeps / depItems.Count : 1.0;
        var warningPenalty = Math.Min(15, warningEvents.Count * 2);
        var score = (int)Math.Clamp(Math.Round((nodeRatio * 35.0 + podRatio * 35.0 + depRatio * 30.0) - warningPenalty), 0, 100);

        return Results.Ok(new
        {
            @namespace = nsScope,
            counts = new
            {
                namespaces = new { accessible = namespaces.Accessible, total = namespaces.Data?.Items.Count ?? 0 },
                nodes = new { accessible = nodes.Accessible, total = nodeItems.Count, ready = readyNodes },
                pods = new { accessible = pods.Accessible, total = podItems.Count },
                deployments = new { accessible = deps.Accessible, total = depItems.Count },
                services = new { accessible = svcs.Accessible, total = svcs.Data?.Items.Count ?? 0 },
                ingresses = new { accessible = ings.Accessible, total = ings.Data?.Items.Count ?? 0 }
            },
            podPhases = new
            {
                accessible = pods.Accessible,
                running = runningPods,
                pending = pendingPods,
                succeeded = succeededPods,
                failed = failedPods,
                crashLoop = crashLoopPods
            },
            deploymentHealth = new
            {
                accessible = deps.Accessible,
                healthy = healthyDeps,
                progressing = progressingDeps,
                degraded = degradedDeps
            },
            nodeSummary = new
            {
                accessible = nodes.Accessible,
                total = nodeItems.Count,
                ready = readyNodes,
                notReady = nodeItems.Count - readyNodes,
                totalCpuCores = totalCpu,
                totalMemoryBytes = totalMem,
                usageCpuCores = (double?)null,
                usageMemoryBytes = (long?)null
            },
            namespaceDistribution = nsDist,
            topIssues,
            recentWarningEvents = warningEvents,
            healthScore = new
            {
                score,
                nodeReadyRatio = Math.Round(nodeRatio, 3),
                podHealthyRatio = Math.Round(podRatio, 3),
                deploymentHealthyRatio = Math.Round(depRatio, 3),
                warningPenalty
            }
        });
    }

    private static int ClampLimit(int? limit) => KubernetesEndpointHelpers.ClampLimit(limit);

    private static Task<T> ExecuteReadAsync<T>(
        Func<Task<T>> call,
        HttpContext httpContext,
        VelaUserContext user,
        IAuditService audit,
        string kind,
        string? ns,
        string? name,
        CancellationToken ct) =>
        KubernetesEndpointHelpers.ExecuteReadAsync(call, httpContext, user, audit, kind, ns, name, ct);

    private static Task<(bool Accessible, bool Denied, T? Data)> TryReadSectionAsync<T>(
        Func<Task<T>> call) where T : class =>
        KubernetesEndpointHelpers.TryReadSectionAsync(call);
}
