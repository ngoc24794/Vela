using System.Text.Json;
using Vela.Server.Data;
using Vela.Server.Data.Entities;

namespace Vela.Server.Audit;

public sealed record AuditEntryRequest(
    Guid? ActorUserId,
    string ActorUsername,
    IReadOnlyList<string> ActorGroups,
    string Action,
    string? ResourceKind,
    string? ResourceNamespace,
    string? ResourceName,
    object? RequestSummary,
    string Status,
    int? K8sStatusCode,
    string? ErrorMessage,
    string? ClientIp,
    string CorrelationId);

public interface IAuditService
{
    Task AppendAsync(AuditEntryRequest entry, CancellationToken cancellationToken = default);
}

public sealed class AuditService : IAuditService
{
    private readonly VelaDbContext _db;

    public AuditService(VelaDbContext db)
    {
        _db = db;
    }

    public async Task AppendAsync(AuditEntryRequest entry, CancellationToken cancellationToken = default)
    {
        var entity = new AuditLog
        {
            Timestamp = DateTimeOffset.UtcNow,
            ActorUserId = entry.ActorUserId,
            ActorUsername = entry.ActorUsername,
            ActorGroupsJson = JsonSerializer.Serialize(entry.ActorGroups),
            Action = entry.Action,
            ResourceKind = entry.ResourceKind,
            ResourceNamespace = entry.ResourceNamespace,
            ResourceName = entry.ResourceName,
            RequestSummaryJson = entry.RequestSummary is null ? null : JsonSerializer.Serialize(entry.RequestSummary),
            Status = entry.Status,
            K8sStatusCode = entry.K8sStatusCode,
            ErrorMessage = entry.ErrorMessage is { Length: > 1024 }
                ? entry.ErrorMessage[..1024]
                : entry.ErrorMessage,
            ClientIp = entry.ClientIp,
            CorrelationId = entry.CorrelationId
        };

        _db.AuditLogs.Add(entity);
        await _db.SaveChangesAsync(cancellationToken);
    }
}
