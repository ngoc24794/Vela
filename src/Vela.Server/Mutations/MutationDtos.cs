namespace Vela.Server.Mutations;

public sealed record ScaleDeploymentRequest(int Replicas, string? ResourceVersion = null, long? Generation = null);

public sealed record RestartDeploymentRequest(string? ResourceVersion = null, long? Generation = null);

public sealed record RollbackDeploymentRequest(int? Revision = null, string? ResourceVersion = null, long? Generation = null);

public sealed record ScaleStatefulSetRequest(int Replicas, string? ResourceVersion = null, long? Generation = null);

public sealed record RestartWorkloadRequest(string? ResourceVersion = null, long? Generation = null);

public sealed record SuspendCronJobRequest(bool Suspend);

public sealed record SuspendCronJobResponse(
    string Name,
    string Namespace,
    bool Suspend,
    string? ResourceVersion);

public sealed record DeleteResourceBody(string? ConfirmName = null);

public sealed record YamlCreateRequest(
    string Yaml,
    bool DryRun = false);

public sealed record YamlCreateResponse(
    string Kind,
    string Name,
    string? Namespace,
    string? ResourceVersion,
    bool DryRun,
    string Yaml);

public sealed record YamlApplyRequest(
    string Yaml,
    string? ResourceVersion = null,
    bool DryRun = false,
    long? Generation = null);

public sealed record YamlApplyResponse(
    string Kind,
    string Name,
    string? Namespace,
    string? ResourceVersion,
    bool DryRun,
    string Yaml,
    IReadOnlyList<string> ChangedPaths);

public sealed record YamlConflictDetails(
    string ErrorCode,
    string Message,
    string? ServerResourceVersion,
    long? ServerGeneration,
    string ServerYaml,
    IReadOnlyList<string> ConflictingFields);

public sealed record ScaleDeploymentResponse(
    string Name,
    string Namespace,
    int Replicas,
    string? ResourceVersion);

public sealed record RestartDeploymentResponse(
    string Name,
    string Namespace,
    string RestartedAt,
    string? ResourceVersion);

public sealed record RollbackDeploymentResponse(
    string Name,
    string Namespace,
    int TargetRevision,
    string TargetReplicaSet,
    string? ResourceVersion);

public sealed record DeleteResourceResponse(
    string Kind,
    string Name,
    string? Namespace,
    string Status);
