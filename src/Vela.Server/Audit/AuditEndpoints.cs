using System.Globalization;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Vela.Server.Auth;
using Vela.Server.Data;
using Vela.Server.Data.Entities;
using Vela.Server.Errors;

namespace Vela.Server.Audit;

public static class AuditEndpoints
{
    public static IEndpointRouteBuilder MapAuditEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/audit").WithTags("Audit");

        group.MapGet("/", QueryAuditAsync);
        group.MapGet("/export", ExportAuditAsync);

        return endpoints;
    }

    private static async Task<IResult> QueryAuditAsync(
        HttpContext httpContext,
        VelaDbContext db,
        DateTimeOffset? from,
        DateTimeOffset? to,
        string? actor,
        string? action,
        string? kind,
        string? @namespace,
        string? status,
        string? q,
        int page = 1,
        int pageSize = 50,
        CancellationToken ct = default)
    {
        var user = httpContext.GetRequiredVelaUser();
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 200);

        var query = BuildFilteredQuery(db, user, from, to, actor, action, kind, @namespace, status, q);

        var totalCount = await query.CountAsync(ct);
        var rows = await query
            .OrderByDescending(a => a.Timestamp)
            .ThenByDescending(a => a.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var items = rows.Select(MapDto).ToList();
        return Results.Ok(new { items, totalCount, page, pageSize });
    }

    private static async Task<IResult> ExportAuditAsync(
        HttpContext httpContext,
        VelaDbContext db,
        DateTimeOffset? from,
        DateTimeOffset? to,
        string? actor,
        string? action,
        string? kind,
        string? @namespace,
        string? status,
        string? q,
        string format = "csv",
        CancellationToken ct = default)
    {
        var user = httpContext.GetRequiredVelaUser();
        var query = BuildFilteredQuery(db, user, from, to, actor, action, kind, @namespace, status, q);

        var rows = await query
            .OrderByDescending(a => a.Timestamp)
            .ThenByDescending(a => a.Id)
            .Take(10_000)
            .ToListAsync(ct);

        if (string.Equals(format, "jsonl", StringComparison.OrdinalIgnoreCase))
        {
            var sb = new StringBuilder();
            foreach (var row in rows)
            {
                sb.AppendLine(JsonSerializer.Serialize(MapDto(row)));
            }

            return Results.File(
                Encoding.UTF8.GetBytes(sb.ToString()),
                "application/x-ndjson; charset=utf-8",
                "vela-audit.jsonl");
        }

        var csv = new StringBuilder();
        csv.AppendLine("id,timestamp,actorUsername,actorGroups,action,resourceKind,resourceNamespace,resourceName,status,k8sStatusCode,errorMessage,clientIp,correlationId");
        foreach (var r in rows)
        {
            csv.Append(r.Id.ToString(CultureInfo.InvariantCulture)).Append(',')
               .Append(CsvCell(r.Timestamp.ToString("O", CultureInfo.InvariantCulture))).Append(',')
               .Append(CsvCell(r.ActorUsername)).Append(',')
               .Append(CsvCell(r.ActorGroupsJson)).Append(',')
               .Append(CsvCell(r.Action)).Append(',')
               .Append(CsvCell(r.ResourceKind)).Append(',')
               .Append(CsvCell(r.ResourceNamespace)).Append(',')
               .Append(CsvCell(r.ResourceName)).Append(',')
               .Append(CsvCell(r.Status)).Append(',')
               .Append(r.K8sStatusCode?.ToString(CultureInfo.InvariantCulture) ?? string.Empty).Append(',')
               .Append(CsvCell(r.ErrorMessage)).Append(',')
               .Append(CsvCell(r.ClientIp)).Append(',')
               .Append(CsvCell(r.CorrelationId))
               .AppendLine();
        }

        return Results.File(
            Encoding.UTF8.GetBytes(csv.ToString()),
            "text/csv; charset=utf-8",
            "vela-audit.csv");
    }

    private static IQueryable<AuditLog> BuildFilteredQuery(
        VelaDbContext db,
        VelaUserContext user,
        DateTimeOffset? from,
        DateTimeOffset? to,
        string? actor,
        string? action,
        string? kind,
        string? @namespace,
        string? status,
        string? q)
    {
        var query = db.AuditLogs.AsNoTracking().AsQueryable();

        if (!string.Equals(user.VelaRole, "vela-admin", StringComparison.Ordinal))
        {
            if (!string.IsNullOrWhiteSpace(actor) &&
                !string.Equals(actor.Trim(), user.Username, StringComparison.OrdinalIgnoreCase))
            {
                throw new VelaException(
                    StatusCodes.Status403Forbidden,
                    "AUDIT_SCOPE_DENIED",
                    "Standard users may only query their own audit entries.");
            }

            query = query.Where(a => a.ActorUserId == user.UserId);
        }
        else if (!string.IsNullOrWhiteSpace(actor))
        {
            var actorFilter = actor.Trim().ToLowerInvariant();
            query = query.Where(a => a.ActorUsername.ToLower().Contains(actorFilter));
        }

        if (from.HasValue)
        {
            query = query.Where(a => a.Timestamp >= from.Value);
        }

        if (to.HasValue)
        {
            query = query.Where(a => a.Timestamp <= to.Value);
        }

        if (!string.IsNullOrWhiteSpace(action))
        {
            var actionFilter = action.Trim().ToLowerInvariant();
            query = query.Where(a => a.Action == actionFilter);
        }

        if (!string.IsNullOrWhiteSpace(kind))
        {
            var kindFilter = kind.Trim();
            query = query.Where(a => a.ResourceKind == kindFilter);
        }

        if (!string.IsNullOrWhiteSpace(@namespace))
        {
            var nsFilter = @namespace.Trim();
            query = query.Where(a => a.ResourceNamespace == nsFilter);
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            var statusFilter = status.Trim().ToLowerInvariant();
            query = query.Where(a => a.Status == statusFilter);
        }

        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim().ToLowerInvariant();
            query = query.Where(a =>
                a.ActorUsername.ToLower().Contains(term) ||
                a.Action.ToLower().Contains(term) ||
                (a.ResourceName != null && a.ResourceName.ToLower().Contains(term)) ||
                (a.ResourceNamespace != null && a.ResourceNamespace.ToLower().Contains(term)) ||
                (a.ErrorMessage != null && a.ErrorMessage.ToLower().Contains(term)));
        }

        return query;
    }

    private static object MapDto(AuditLog a)
    {
        IReadOnlyList<string> groups;
        try
        {
            groups = JsonSerializer.Deserialize<List<string>>(a.ActorGroupsJson) ?? [];
        }
        catch
        {
            groups = [];
        }

        return new
        {
            id = a.Id,
            timestamp = a.Timestamp,
            actorUserId = a.ActorUserId,
            actorUsername = a.ActorUsername,
            actorGroups = groups,
            action = a.Action,
            resourceKind = a.ResourceKind,
            resourceNamespace = a.ResourceNamespace,
            resourceName = a.ResourceName,
            requestSummaryJson = a.RequestSummaryJson,
            status = a.Status,
            k8sStatusCode = a.K8sStatusCode,
            errorMessage = a.ErrorMessage,
            clientIp = a.ClientIp,
            correlationId = a.CorrelationId
        };
    }

    private static string CsvCell(string? value)
    {
        if (string.IsNullOrEmpty(value))
        {
            return string.Empty;
        }

        var escaped = value.Replace("\"", "\"\"", StringComparison.Ordinal);
        return $"\"{escaped}\"";
    }
}
