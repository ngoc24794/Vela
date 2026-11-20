using System.Globalization;
using System.Net;
using System.Text.Json;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;
using Vela.Server.Kubernetes;

namespace Vela.Server.Mutations;

public static class WorkloadMutationEndpoints
{
    private static readonly HashSet<string> SupportedDeleteKinds = new(StringComparer.OrdinalIgnoreCase)
    {
        "Namespace", "Node", "Pod", "Deployment", "Service", "Ingress", "ConfigMap", "Secret"
    };

    private static readonly HashSet<string> ValidPropagationPolicies = new(StringComparer.Ordinal)
    {
        "Background", "Foreground", "Orphan"
    };

    public static IEndpointRouteBuilder MapWorkloadMutationEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1").WithTags("KubernetesMutations");

        api.MapPost("/namespaces/{ns}/deployments/{name}/scale", ScaleDeploymentAsync);
        api.MapPost("/namespaces/{ns}/deployments/{name}/restart", RestartDeploymentAsync);
        api.MapPost("/namespaces/{ns}/deployments/{name}/rollback", RollbackDeploymentAsync);
        api.MapPut("/resources/{kind}/{name}/yaml", ApplyResourceYamlAsync);
        api.MapDelete("/resources/{kind}/{name}", DeleteResourceAsync);

        return endpoints;
    }

    private static async Task<IResult> ScaleDeploymentAsync(
        string ns,
        string name,
        ScaleDeploymentRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        if (request.Replicas < 0)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_REPLICAS",
                "Replicas must be a non-negative integer (>= 0).");
        }

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        int? previousReplicas = null;
        try
        {
            var current = await client.AppsV1.ReadNamespacedDeploymentScaleAsync(name, ns, cancellationToken: ct);
            previousReplicas = current.Spec?.Replicas;

            if (!string.IsNullOrWhiteSpace(request.ResourceVersion) &&
                !string.Equals(request.ResourceVersion, current.Metadata?.ResourceVersion, StringComparison.Ordinal))
            {
                var currentDep = await client.AppsV1.ReadNamespacedDeploymentAsync(name, ns, cancellationToken: ct);
                var allowStatusOnly = request.Generation.HasValue &&
                                      currentDep.Metadata?.Generation == request.Generation.Value;

                if (!allowStatusOnly)
                {
                    await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Scale,
                        "Deployment", ns, name,
                        new { previousReplicas, desiredReplicas = request.Replicas, conflict = true },
                        "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.", ct);
                    return Results.Conflict(new
                    {
                        errorCode = "K8S_CONFLICT",
                        message = "Deployment was modified concurrently. Reload before scaling.",
                        serverResourceVersion = currentDep.Metadata?.ResourceVersion ?? current.Metadata?.ResourceVersion,
                        serverGeneration = currentDep.Metadata?.Generation
                    });
                }
            }

            var patchPayload = JsonSerializer.Serialize(new { spec = new { replicas = request.Replicas } });
            var patch = new V1Patch(patchPayload, V1Patch.PatchType.MergePatch);
            var updated = await client.AppsV1.PatchNamespacedDeploymentScaleAsync(patch, name, ns, cancellationToken: ct);

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Scale,
                "Deployment", ns, name,
                new { previousReplicas, desiredReplicas = request.Replicas },
                "success", StatusCodes.Status200OK, null, ct);

            return Results.Ok(new ScaleDeploymentResponse(
                name,
                ns,
                updated.Spec?.Replicas ?? request.Replicas,
                updated.Metadata?.ResourceVersion));
        }
        catch (HttpOperationException ex)
        {
            await AuditK8sFailureAsync(httpContext, user, audit, AuditActions.Scale,
                "Deployment", ns, name, new { previousReplicas, desiredReplicas = request.Replicas }, ex, ct);
            throw;
        }
    }

    private static async Task<IResult> RestartDeploymentAsync(
        string ns,
        string name,
        RestartDeploymentRequest? request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var restartedAt = DateTimeOffset.UtcNow.ToString("O", CultureInfo.InvariantCulture);

        try
        {
            if (!string.IsNullOrWhiteSpace(request?.ResourceVersion))
            {
                var current = await client.AppsV1.ReadNamespacedDeploymentAsync(name, ns, cancellationToken: ct);
                if (!string.Equals(request.ResourceVersion, current.Metadata?.ResourceVersion, StringComparison.Ordinal) &&
                    !(request.Generation.HasValue && current.Metadata?.Generation == request.Generation.Value))
                {
                    await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Restart,
                        "Deployment", ns, name, new { conflict = true },
                        "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.", ct);
                    return Results.Conflict(new
                    {
                        errorCode = "K8S_CONFLICT",
                        message = "Deployment was modified concurrently. Reload before restarting.",
                        serverResourceVersion = current.Metadata?.ResourceVersion,
                        serverGeneration = current.Metadata?.Generation
                    });
                }
            }

            var patchObj = new
            {
                spec = new
                {
                    template = new
                    {
                        metadata = new
                        {
                            annotations = new Dictionary<string, string>
                            {
                                ["kubectl.kubernetes.io/restartedAt"] = restartedAt
                            }
                        }
                    }
                }
            };
            var patch = new V1Patch(JsonSerializer.Serialize(patchObj), V1Patch.PatchType.MergePatch);
            var updated = await client.AppsV1.PatchNamespacedDeploymentAsync(patch, name, ns, cancellationToken: ct);

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Restart,
                "Deployment", ns, name, new { restartedAt },
                "success", StatusCodes.Status200OK, null, ct);

            return Results.Ok(new RestartDeploymentResponse(
                name,
                ns,
                restartedAt,
                updated.Metadata?.ResourceVersion));
        }
        catch (HttpOperationException ex)
        {
            await AuditK8sFailureAsync(httpContext, user, audit, AuditActions.Restart,
                "Deployment", ns, name, new { restartedAt }, ex, ct);
            throw;
        }
    }

    private static async Task<IResult> RollbackDeploymentAsync(
        string ns,
        string name,
        RollbackDeploymentRequest? request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            var dep = await client.AppsV1.ReadNamespacedDeploymentAsync(name, ns, cancellationToken: ct);
            if (!string.IsNullOrWhiteSpace(request?.ResourceVersion) &&
                !string.Equals(request.ResourceVersion, dep.Metadata?.ResourceVersion, StringComparison.Ordinal) &&
                !(request.Generation.HasValue && dep.Metadata?.Generation == request.Generation.Value))
            {
                await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Rollback,
                    "Deployment", ns, name, new { conflict = true },
                    "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.", ct);
                return Results.Conflict(new
                {
                    errorCode = "K8S_CONFLICT",
                    message = "Deployment was modified concurrently. Reload before rolling back.",
                    serverResourceVersion = dep.Metadata?.ResourceVersion,
                    serverGeneration = dep.Metadata?.Generation
                });
            }

            var rsList = await client.AppsV1.ListNamespacedReplicaSetAsync(ns, cancellationToken: ct);
            var depUid = dep.Metadata?.Uid;
            var currentRevStr = dep.Metadata?.Annotations?.TryGetValue("deployment.kubernetes.io/revision", out var cr) == true ? cr : null;
            _ = int.TryParse(currentRevStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out var currentRev);

            var ownedRevisions = rsList.Items
                .Where(rs => rs.Metadata?.OwnerReferences?.Any(o =>
                    string.Equals(o.Kind, "Deployment", StringComparison.Ordinal) &&
                    ((!string.IsNullOrEmpty(depUid) && string.Equals(o.Uid, depUid, StringComparison.Ordinal)) ||
                     string.Equals(o.Name, name, StringComparison.Ordinal))) == true)
                .Select(rs =>
                {
                    var revStr = rs.Metadata?.Annotations?.TryGetValue("deployment.kubernetes.io/revision", out var r) == true ? r : "0";
                    _ = int.TryParse(revStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out var revNum);
                    return (ReplicaSet: rs, Revision: revNum);
                })
                .Where(x => x.Revision > 0)
                .OrderByDescending(x => x.Revision)
                .ToList();

            if (request?.Revision is int reqRev && reqRev == currentRev)
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "CANNOT_ROLLBACK_TO_CURRENT",
                    $"Deployment '{ns}/{name}' is already at revision {reqRev}.");
            }

            var target = request?.Revision is int desiredRev
                ? ownedRevisions.FirstOrDefault(x => x.Revision == desiredRev)
                : ownedRevisions.FirstOrDefault(x => x.Revision != currentRev);

            if (target.ReplicaSet is null)
            {
                throw new VelaException(StatusCodes.Status404NotFound, "REVISION_NOT_FOUND",
                    request?.Revision is int r
                        ? $"Revision {r} was not found for Deployment '{ns}/{name}'."
                        : $"No previous revision found to roll back Deployment '{ns}/{name}'.");
            }

            var targetTemplate = target.ReplicaSet.Spec?.Template;
            if (targetTemplate is null)
            {
                throw new VelaException(StatusCodes.Status422UnprocessableEntity, "REVISION_INVALID",
                    $"Target ReplicaSet '{target.ReplicaSet.Metadata?.Name}' has no pod template.");
            }

            // Strip pod-template-hash so the Deployment controller manages the rollback cleanly
            if (targetTemplate.Metadata?.Labels is not null)
            {
                targetTemplate.Metadata.Labels.Remove("pod-template-hash");
            }

            var patchObj = new
            {
                spec = new
                {
                    template = targetTemplate
                }
            };
            var patch = new V1Patch(KubernetesJson.Serialize(patchObj), V1Patch.PatchType.MergePatch);
            var updated = await client.AppsV1.PatchNamespacedDeploymentAsync(patch, name, ns, cancellationToken: ct);

            var rsName = target.ReplicaSet.Metadata?.Name ?? string.Empty;
            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Rollback,
                "Deployment", ns, name, new { targetRevision = target.Revision, targetReplicaSet = rsName },
                "success", StatusCodes.Status200OK, null, ct);

            return Results.Ok(new RollbackDeploymentResponse(
                name,
                ns,
                target.Revision,
                rsName,
                updated.Metadata?.ResourceVersion));
        }
        catch (HttpOperationException ex)
        {
            await AuditK8sFailureAsync(httpContext, user, audit, AuditActions.Rollback,
                "Deployment", ns, name, new { requestedRevision = request?.Revision }, ex, ct);
            throw;
        }
    }

    private static Task<IResult> ApplyResourceYamlAsync(
        string kind,
        string name,
        string? @namespace,
        YamlApplyRequest request,
        HttpContext httpContext,
        YamlApplyService yamlService,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        return yamlService.ApplyAsync(kind, name, @namespace, request, httpContext, user, ct);
    }

    private static async Task<IResult> DeleteResourceAsync(
        string kind,
        string name,
        string? @namespace,
        string? propagationPolicy,
        long? gracePeriodSeconds,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var canonicalKind = SupportedDeleteKinds.FirstOrDefault(k =>
            string.Equals(k, kind.Trim(), StringComparison.OrdinalIgnoreCase));
        if (canonicalKind is null)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND",
                $"Resource kind '{kind}' is not supported.");
        }

        if (!string.IsNullOrWhiteSpace(propagationPolicy) && !ValidPropagationPolicies.Contains(propagationPolicy))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_PROPAGATION_POLICY",
                "propagationPolicy must be Background, Foreground, or Orphan.");
        }

        if (gracePeriodSeconds is < 0)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_GRACE_PERIOD",
                "gracePeriodSeconds must be >= 0.");
        }

        var isClusterScoped = canonicalKind is "Namespace" or "Node";
        string? ns = null;
        if (!isClusterScoped)
        {
            if (string.IsNullOrWhiteSpace(@namespace))
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "NAMESPACE_REQUIRED",
                    $"Query parameter 'namespace' is required for kind '{canonicalKind}'.");
            }
            ns = @namespace.Trim();
        }

        if (canonicalKind is "Secret" or "Namespace")
        {
            DeleteResourceBody? body = null;
            if (httpContext.Request.ContentLength is > 0 || httpContext.Request.HasJsonContentType())
            {
                try
                {
                    body = await httpContext.Request.ReadFromJsonAsync<DeleteResourceBody>(ct);
                }
                catch (JsonException)
                {
                    throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_BODY", "Invalid JSON body.");
                }
            }

            if (!string.Equals(body?.ConfirmName, name, StringComparison.Ordinal))
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "CONFIRMATION_REQUIRED",
                    $"Deleting '{canonicalKind}/{name}' requires JSON body {{\"confirmName\": \"{name}\"}}.");
            }
        }

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        var deleteOptions = (propagationPolicy is not null || gracePeriodSeconds is not null)
            ? new V1DeleteOptions
            {
                PropagationPolicy = propagationPolicy,
                GracePeriodSeconds = gracePeriodSeconds
            }
            : null;

        try
        {
            switch (canonicalKind)
            {
                case "Namespace":
                    await client.CoreV1.DeleteNamespaceAsync(name, body: deleteOptions, cancellationToken: ct);
                    break;
                case "Node":
                    await client.CoreV1.DeleteNodeAsync(name, body: deleteOptions, cancellationToken: ct);
                    break;
                case "Pod":
                    await client.CoreV1.DeleteNamespacedPodAsync(name, ns!, body: deleteOptions, cancellationToken: ct);
                    break;
                case "Deployment":
                    await client.AppsV1.DeleteNamespacedDeploymentAsync(name, ns!, body: deleteOptions, cancellationToken: ct);
                    break;
                case "Service":
                    await client.CoreV1.DeleteNamespacedServiceAsync(name, ns!, body: deleteOptions, cancellationToken: ct);
                    break;
                case "Ingress":
                    await client.NetworkingV1.DeleteNamespacedIngressAsync(name, ns!, body: deleteOptions, cancellationToken: ct);
                    break;
                case "ConfigMap":
                    await client.CoreV1.DeleteNamespacedConfigMapAsync(name, ns!, body: deleteOptions, cancellationToken: ct);
                    break;
                case "Secret":
                    await client.CoreV1.DeleteNamespacedSecretAsync(name, ns!, body: deleteOptions, cancellationToken: ct);
                    break;
            }

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Delete,
                canonicalKind, ns, name,
                new { propagationPolicy = propagationPolicy ?? "Background", gracePeriodSeconds },
                "success", StatusCodes.Status200OK, null, ct);

            return Results.Ok(new DeleteResourceResponse(canonicalKind, name, ns, "Deleted"));
        }
        catch (HttpOperationException ex)
        {
            await AuditK8sFailureAsync(httpContext, user, audit, AuditActions.Delete,
                canonicalKind, ns, name, new { propagationPolicy, gracePeriodSeconds }, ex, ct);
            throw;
        }
    }

    private static Task AuditK8sFailureAsync(
        HttpContext httpContext, VelaUserContext user, IAuditService audit, string action,
        string kind, string? ns, string name, object? summary, HttpOperationException ex, CancellationToken ct)
    {
        var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
        var status = code == 403 ? "denied" : "error";
        return WriteMutationAuditAsync(httpContext, user, audit, action, kind, ns, name,
            summary, status, code, $"Kubernetes API returned HTTP {code}.", ct);
    }

    private static Task WriteMutationAuditAsync(
        HttpContext httpContext, VelaUserContext user, IAuditService audit, string action,
        string kind, string? ns, string name, object? summary, string status, int code, string? error, CancellationToken ct)
    {
        return audit.AppendAsync(new AuditEntryRequest(
            user.UserId, user.Username, user.K8sGroups, action,
            kind, ns, name, summary, status, code, error,
            httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
    }
}
