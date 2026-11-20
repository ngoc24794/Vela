namespace Vela.Server.Data.Entities;

public sealed class AuditLog
{
    public long Id { get; set; }
    public DateTimeOffset Timestamp { get; set; } = DateTimeOffset.UtcNow;
    public Guid? ActorUserId { get; set; }
    public string ActorUsername { get; set; } = string.Empty;
    public string ActorGroupsJson { get; set; } = "[]";
    public string Action { get; set; } = string.Empty;
    public string? ResourceKind { get; set; }
    public string? ResourceNamespace { get; set; }
    public string? ResourceName { get; set; }
    public string? RequestSummaryJson { get; set; }
    public string Status { get; set; } = "success";
    public int? K8sStatusCode { get; set; }
    public string? ErrorMessage { get; set; }
    public string? ClientIp { get; set; }
    public string CorrelationId { get; set; } = string.Empty;
}
