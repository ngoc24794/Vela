using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;
using Vela.Server.Kubernetes;
using Vela.Server.Kubernetes.Workloads;

namespace Vela.Server.Mutations;

public static class WorkloadMutationEndpoints
{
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
        api.MapPost("/namespaces/{ns}/statefulsets/{name}/scale", ScaleStatefulSetAsync);
        api.MapPost("/namespaces/{ns}/statefulsets/{name}/restart", RestartStatefulSetAsync);
        api.MapPost("/namespaces/{ns}/daemonsets/{name}/restart", RestartDaemonSetAsync);
        api.MapPost("/namespaces/{ns}/cronjobs/{name}/trigger", TriggerCronJobAsync);
        api.MapPost("/namespaces/{ns}/cronjobs/{name}/suspend", SuspendCronJobAsync);
        api.MapPost("/namespaces/{ns}/jobs/{name}/rerun", RerunJobAsync);
        api.MapPost("/resources/yaml", CreateResourceYamlAsync);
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

    private static async Task<IResult> ScaleStatefulSetAsync(
        string ns,
        string name,
        ScaleStatefulSetRequest request,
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
            var current = await client.AppsV1.ReadNamespacedStatefulSetScaleAsync(name, ns, cancellationToken: ct);
            previousReplicas = current.Spec?.Replicas;

            var patchPayload = JsonSerializer.Serialize(new { spec = new { replicas = request.Replicas } });
            var patch = new V1Patch(patchPayload, V1Patch.PatchType.MergePatch);
            var updated = await client.AppsV1.PatchNamespacedStatefulSetScaleAsync(patch, name, ns, cancellationToken: ct);

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Scale,
                "StatefulSet", ns, name,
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
                "StatefulSet", ns, name, new { previousReplicas, desiredReplicas = request.Replicas }, ex, ct);
            throw;
        }
    }

    private static async Task<IResult> RestartStatefulSetAsync(
        string ns,
        string name,
        RestartWorkloadRequest? request,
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
            var patch = BuildRestartPatch(restartedAt);
            var updated = await client.AppsV1.PatchNamespacedStatefulSetAsync(patch, name, ns, cancellationToken: ct);

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Restart,
                "StatefulSet", ns, name, new { restartedAt },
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
                "StatefulSet", ns, name, new { restartedAt }, ex, ct);
            throw;
        }
    }

    private static async Task<IResult> RestartDaemonSetAsync(
        string ns,
        string name,
        RestartWorkloadRequest? request,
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
            var patch = BuildRestartPatch(restartedAt);
            var updated = await client.AppsV1.PatchNamespacedDaemonSetAsync(patch, name, ns, cancellationToken: ct);

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.Restart,
                "DaemonSet", ns, name, new { restartedAt },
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
                "DaemonSet", ns, name, new { restartedAt }, ex, ct);
            throw;
        }
    }

    private static async Task<IResult> TriggerCronJobAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            var cj = await client.BatchV1.ReadNamespacedCronJobAsync(name, ns, cancellationToken: ct);
            var jobTemplate = cj.Spec?.JobTemplate;
            if (jobTemplate?.Spec is null)
            {
                throw new VelaException(StatusCodes.Status422UnprocessableEntity, "CRONJOB_INVALID",
                    $"CronJob '{ns}/{name}' does not contain a valid jobTemplate.");
            }

            var jobName = BuildGeneratedChildName(name, "manual");
            var jobSpec = KubernetesJson.Deserialize<V1JobSpec>(KubernetesJson.Serialize(jobTemplate.Spec));
            var jobLabels = jobTemplate.Metadata?.Labels is not null
                ? new Dictionary<string, string>(jobTemplate.Metadata.Labels, StringComparer.Ordinal)
                : new Dictionary<string, string>(StringComparer.Ordinal);
            var jobAnnotations = jobTemplate.Metadata?.Annotations is not null
                ? new Dictionary<string, string>(jobTemplate.Metadata.Annotations, StringComparer.Ordinal)
                : new Dictionary<string, string>(StringComparer.Ordinal);
            jobAnnotations["cronjob.kubernetes.io/instantiate"] = "manual";

            var job = new V1Job
            {
                ApiVersion = "batch/v1",
                Kind = "Job",
                Metadata = new V1ObjectMeta
                {
                    Name = jobName,
                    NamespaceProperty = ns,
                    Labels = jobLabels,
                    Annotations = jobAnnotations,
                    OwnerReferences =
                    [
                        new V1OwnerReference
                        {
                            ApiVersion = "batch/v1",
                            Kind = "CronJob",
                            Name = name,
                            Uid = cj.Metadata?.Uid ?? string.Empty,
                            Controller = true,
                            BlockOwnerDeletion = true
                        }
                    ]
                },
                Spec = jobSpec
            };

            var created = await client.BatchV1.CreateNamespacedJobAsync(job, ns, cancellationToken: ct);

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.CronJobTrigger,
                "CronJob", ns, name, new { createdJob = created.Metadata?.Name ?? jobName },
                "success", StatusCodes.Status201Created, null, ct);

            return Results.Created($"/api/v1/namespaces/{ns}/jobs/{created.Metadata?.Name ?? jobName}",
                WorkloadMappers.MapJobSummary(created));
        }
        catch (HttpOperationException ex)
        {
            await AuditK8sFailureAsync(httpContext, user, audit, AuditActions.CronJobTrigger,
                "CronJob", ns, name, null, ex, ct);
            throw;
        }
    }

    private static async Task<IResult> SuspendCronJobAsync(
        string ns,
        string name,
        SuspendCronJobRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            var patchPayload = JsonSerializer.Serialize(new { spec = new { suspend = request.Suspend } });
            var patch = new V1Patch(patchPayload, V1Patch.PatchType.MergePatch);
            var updated = await client.BatchV1.PatchNamespacedCronJobAsync(patch, name, ns, cancellationToken: ct);

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.CronJobSuspend,
                "CronJob", ns, name, new { suspend = request.Suspend },
                "success", StatusCodes.Status200OK, null, ct);

            return Results.Ok(new SuspendCronJobResponse(
                name,
                ns,
                updated.Spec?.Suspend ?? request.Suspend,
                updated.Metadata?.ResourceVersion));
        }
        catch (HttpOperationException ex)
        {
            await AuditK8sFailureAsync(httpContext, user, audit, AuditActions.CronJobSuspend,
                "CronJob", ns, name, new { suspend = request.Suspend }, ex, ct);
            throw;
        }
    }

    private static async Task<IResult> RerunJobAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            var sourceJob = await client.BatchV1.ReadNamespacedJobAsync(name, ns, cancellationToken: ct);
            if (sourceJob.Spec?.Template is null)
            {
                throw new VelaException(StatusCodes.Status422UnprocessableEntity, "JOB_INVALID",
                    $"Job '{ns}/{name}' does not contain a pod template.");
            }

            var templateClone = KubernetesJson.Deserialize<V1PodTemplateSpec>(
                KubernetesJson.Serialize(sourceJob.Spec.Template));

            if (templateClone.Metadata?.Labels is not null)
            {
                templateClone.Metadata.Labels.Remove("controller-uid");
                templateClone.Metadata.Labels.Remove("batch.kubernetes.io/controller-uid");
                templateClone.Metadata.Labels.Remove("job-name");
                templateClone.Metadata.Labels.Remove("batch.kubernetes.io/job-name");
            }

            var newJobName = BuildGeneratedChildName(name, "rerun");
            var newJob = new V1Job
            {
                ApiVersion = "batch/v1",
                Kind = "Job",
                Metadata = new V1ObjectMeta
                {
                    Name = newJobName,
                    NamespaceProperty = ns,
                    Annotations = new Dictionary<string, string>(StringComparer.Ordinal)
                    {
                        ["vela.local/rerun-of"] = name
                    }
                },
                Spec = new V1JobSpec
                {
                    Completions = sourceJob.Spec.Completions,
                    Parallelism = sourceJob.Spec.Parallelism,
                    BackoffLimit = sourceJob.Spec.BackoffLimit,
                    ActiveDeadlineSeconds = sourceJob.Spec.ActiveDeadlineSeconds,
                    TtlSecondsAfterFinished = sourceJob.Spec.TtlSecondsAfterFinished,
                    Template = templateClone
                }
            };

            var created = await client.BatchV1.CreateNamespacedJobAsync(newJob, ns, cancellationToken: ct);

            await WriteMutationAuditAsync(httpContext, user, audit, AuditActions.JobRerun,
                "Job", ns, name, new { createdJob = created.Metadata?.Name ?? newJobName },
                "success", StatusCodes.Status201Created, null, ct);

            return Results.Created($"/api/v1/namespaces/{ns}/jobs/{created.Metadata?.Name ?? newJobName}",
                WorkloadMappers.MapJobSummary(created));
        }
        catch (HttpOperationException ex)
        {
            await AuditK8sFailureAsync(httpContext, user, audit, AuditActions.JobRerun,
                "Job", ns, name, null, ex, ct);
            throw;
        }
    }

    private static V1Patch BuildRestartPatch(string restartedAt)
    {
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
        return new V1Patch(JsonSerializer.Serialize(patchObj), V1Patch.PatchType.MergePatch);
    }

    private static string BuildGeneratedChildName(string baseName, string tag)
    {
        var suffix = $"-{tag}-{Guid.NewGuid():N}"[..(tag.Length + 8)]; // -<tag>-<6hex>
        var maxPrefixLen = 63 - suffix.Length;
        var prefix = baseName.Length > maxPrefixLen ? baseName[..maxPrefixLen] : baseName;
        prefix = prefix.TrimEnd('-');
        if (string.IsNullOrEmpty(prefix))
        {
            prefix = "job";
        }
        return $"{prefix}{suffix}";
    }

    private static Task<IResult> CreateResourceYamlAsync(
        YamlCreateRequest request,
        HttpContext httpContext,
        YamlApplyService yamlService,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        return yamlService.CreateAsync(request, httpContext, user, ct);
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
        if (!KubernetesResourceRegistry.TryGetByKind(kind, out var descriptor))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "UNSUPPORTED_KIND",
                $"Resource kind '{kind}' is not supported.");
        }

        var canonicalKind = descriptor.Kind;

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

        string? ns = descriptor.IsClusterScoped
            ? null
            : KubernetesEndpointHelpers.RequireNamespace(@namespace, canonicalKind);

        if (descriptor.RequiresDeleteConfirmation)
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
            var concreteClient = (k8s.Kubernetes)client;
            var baseUri = concreteClient.BaseUri.ToString().TrimEnd('/');
            var itemPath = descriptor.BuildItemPath(name, ns);
            using var req = new HttpRequestMessage(HttpMethod.Delete, $"{baseUri}{itemPath}");
            if (deleteOptions is not null)
            {
                req.Content = new StringContent(KubernetesJson.Serialize(deleteOptions), Encoding.UTF8, "application/json");
            }
            if (concreteClient.Credentials is not null)
            {
                await concreteClient.Credentials.ProcessHttpRequestAsync(req, ct);
            }

            using var resp = await concreteClient.HttpClient.SendAsync(req, ct);
            if (!resp.IsSuccessStatusCode)
            {
                var respBody = await resp.Content.ReadAsStringAsync(ct);
                throw new HttpOperationException($"Kubernetes DELETE returned {(int)resp.StatusCode}")
                {
                    Response = new HttpResponseMessageWrapper(resp, respBody)
                };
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
