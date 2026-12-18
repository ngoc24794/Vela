using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Data;
using Vela.Server.Data.Entities;
using Vela.Server.Errors;

namespace Vela.Server.Admin;

public static partial class AdminEndpoints
{
    [GeneratedRegex("^[a-z0-9][a-z0-9._-]{2,63}$")]
    private static partial Regex UsernameRegex();

    public sealed record CreateUserRequest(
        string Username,
        string DisplayName,
        string Password,
        string VelaRole,
        IReadOnlyList<Guid>? GroupIds,
        bool MustChangePassword = true);

    public sealed record PatchUserRequest(
        string? DisplayName,
        string? VelaRole,
        bool? IsActive,
        IReadOnlyList<Guid>? GroupIds);

    public sealed record ResetPasswordRequest(
        string NewPassword,
        bool MustChangePassword = true);

    public sealed record CreateGroupRequest(
        string Name,
        string K8sGroup,
        string? Description);

    public sealed record PatchGroupRequest(
        string? Name,
        string? Description,
        IReadOnlyList<Guid>? MemberUserIds);

    public static IEndpointRouteBuilder MapAdminEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/admin").WithTags("Admin");

        group.MapGet("/users", ListUsersAsync);
        group.MapPost("/users", CreateUserAsync);
        group.MapGet("/users/{id:guid}", GetUserAsync);
        group.MapPatch("/users/{id:guid}", PatchUserAsync);
        group.MapPost("/users/{id:guid}/reset-password", ResetPasswordAsync);
        group.MapDelete("/users/{id:guid}", DeleteUserAsync);
        group.MapGet("/users/{id:guid}/sessions", ListUserSessionsAsync);
        group.MapDelete("/users/{id:guid}/sessions/{sessionId:guid}", RevokeUserSessionAsync);

        group.MapGet("/groups", ListGroupsAsync);
        group.MapPost("/groups", CreateGroupAsync);
        group.MapGet("/groups/{id:guid}/members", GetGroupMembersAsync);
        group.MapPatch("/groups/{id:guid}", PatchGroupAsync);
        group.MapDelete("/groups/{id:guid}", DeleteGroupAsync);

        return endpoints;
    }

    private static VelaUserContext RequireAdmin(HttpContext httpContext)
    {
        var user = httpContext.GetRequiredVelaUser();
        if (!string.Equals(user.VelaRole, "vela-admin", StringComparison.Ordinal))
        {
            throw new VelaException(StatusCodes.Status403Forbidden, "ADMIN_REQUIRED", "Administrator role is required.");
        }
        return user;
    }

    private static async Task<IResult> ListUsersAsync(
        HttpContext httpContext,
        VelaDbContext db,
        string? q,
        string? role,
        string? status,
        int page = 1,
        int pageSize = 50,
        CancellationToken ct = default)
    {
        RequireAdmin(httpContext);
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 200);
        var now = DateTimeOffset.UtcNow;

        var query = db.Users
            .AsNoTracking()
            .Include(u => u.UserGroups)
                .ThenInclude(ug => ug.Group)
            .AsQueryable();

        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim().ToLowerInvariant();
            query = query.Where(u => u.Username.Contains(term) || u.DisplayName.ToLower().Contains(term));
        }

        if (!string.IsNullOrWhiteSpace(role))
        {
            var roleFilter = role.Trim().ToLowerInvariant();
            query = query.Where(u => u.VelaRole == roleFilter);
        }

        if (!string.IsNullOrWhiteSpace(status))
        {
            var statusFilter = status.Trim().ToLowerInvariant();
            query = statusFilter switch
            {
                "active" => query.Where(u => u.IsActive && (u.LockedUntil == null || u.LockedUntil <= now)),
                "disabled" or "inactive" => query.Where(u => !u.IsActive),
                "locked" => query.Where(u => u.IsActive && u.LockedUntil != null && u.LockedUntil > now),
                _ => query
            };
        }

        var totalCount = await query.CountAsync(ct);
        var users = await query
            .OrderBy(u => u.Username)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var items = users.Select(MapUserDto).ToList();
        return Results.Ok(new { items, totalCount, page, pageSize });
    }

    private static async Task<IResult> GetUserAsync(
        Guid id,
        HttpContext httpContext,
        VelaDbContext db,
        CancellationToken ct)
    {
        RequireAdmin(httpContext);
        var user = await db.Users
            .AsNoTracking()
            .Include(u => u.UserGroups)
                .ThenInclude(ug => ug.Group)
            .FirstOrDefaultAsync(u => u.Id == id, ct)
            ?? throw new VelaException(StatusCodes.Status404NotFound, "USER_NOT_FOUND", "User not found.");

        return Results.Ok(MapUserDto(user));
    }

    private static async Task<IResult> CreateUserAsync(
        CreateUserRequest request,
        HttpContext httpContext,
        VelaDbContext db,
        IPasswordHasher passwordHasher,
        IAuditService audit,
        CancellationToken ct)
    {
        var actor = RequireAdmin(httpContext);
        var username = request.Username?.Trim().ToLowerInvariant() ?? string.Empty;
        if (!UsernameRegex().IsMatch(username))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_USERNAME",
                "Username must be 3-64 lowercase alphanumeric characters or '-', '_', '.'.");
        }

        if (string.IsNullOrWhiteSpace(request.DisplayName) || request.DisplayName.Trim().Length > 128)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_DISPLAY_NAME", "Display name is required (max 128 chars).");
        }

        if (string.IsNullOrWhiteSpace(request.Password) || request.Password.Length < 12)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "WEAK_PASSWORD", "Password must be at least 12 characters long.");
        }

        if (request.VelaRole is not ("vela-admin" or "vela-user"))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_ROLE", "velaRole must be 'vela-admin' or 'vela-user'.");
        }

        if (await db.Users.AnyAsync(u => u.Username == username, ct))
        {
            throw new VelaException(StatusCodes.Status409Conflict, "USERNAME_EXISTS", $"Username '{username}' already exists.");
        }

        var groupIds = request.GroupIds?.Distinct().ToList() ?? [];
        var groups = groupIds.Count == 0
            ? []
            : await db.Groups.Where(g => groupIds.Contains(g.Id)).ToListAsync(ct);

        if (groups.Count != groupIds.Count)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_GROUP_ID", "One or more groupIds do not exist.");
        }

        var now = DateTimeOffset.UtcNow;
        var entity = new User
        {
            Id = Guid.NewGuid(),
            Username = username,
            DisplayName = request.DisplayName.Trim(),
            PasswordHash = passwordHasher.Hash(request.Password),
            VelaRole = request.VelaRole,
            IsActive = true,
            MustChangePassword = request.MustChangePassword,
            CreatedAt = now,
            UpdatedAt = now,
            Preference = new UserPreference
            {
                Theme = "system",
                Language = "en",
                UpdatedAt = now
            },
            UserGroups = groups.Select(g => new UserGroup
            {
                GroupId = g.Id,
                AssignedAt = now
            }).ToList()
        };

        db.Users.Add(entity);
        await db.SaveChangesAsync(ct);

        await audit.AppendAsync(new AuditEntryRequest(
            actor.UserId, actor.Username, actor.K8sGroups, AuditActions.UserCreate,
            "User", null, entity.Username,
            new { velaRole = entity.VelaRole, k8sGroups = groups.Select(g => g.K8sGroup).ToArray(), mustChangePassword = entity.MustChangePassword },
            "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        // Reload navigation for DTO
        foreach (var ug in entity.UserGroups)
        {
            ug.Group = groups.First(g => g.Id == ug.GroupId);
        }

        return Results.Created($"/api/v1/admin/users/{entity.Id}", MapUserDto(entity));
    }

    private static async Task<IResult> PatchUserAsync(
        Guid id,
        PatchUserRequest request,
        HttpContext httpContext,
        VelaDbContext db,
        IAuditService audit,
        CancellationToken ct)
    {
        var actor = RequireAdmin(httpContext);
        var entity = await db.Users
            .Include(u => u.UserGroups)
                .ThenInclude(ug => ug.Group)
            .FirstOrDefaultAsync(u => u.Id == id, ct)
            ?? throw new VelaException(StatusCodes.Status404NotFound, "USER_NOT_FOUND", "User not found.");

        var changed = new List<string>();
        var now = DateTimeOffset.UtcNow;

        if (request.DisplayName is not null)
        {
            if (string.IsNullOrWhiteSpace(request.DisplayName) || request.DisplayName.Trim().Length > 128)
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_DISPLAY_NAME", "Display name must be 1-128 chars.");
            }
            entity.DisplayName = request.DisplayName.Trim();
            changed.Add("displayName");
        }

        if (request.VelaRole is not null)
        {
            if (request.VelaRole is not ("vela-admin" or "vela-user"))
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_ROLE", "velaRole must be 'vela-admin' or 'vela-user'.");
            }
            entity.VelaRole = request.VelaRole;
            changed.Add("velaRole");
        }

        if (request.IsActive.HasValue)
        {
            if (entity.Id == actor.UserId && !request.IsActive.Value)
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "CANNOT_DISABLE_SELF", "You cannot disable your own account.");
            }
            entity.IsActive = request.IsActive.Value;
            changed.Add("isActive");

            if (!request.IsActive.Value)
            {
                var activeSessions = await db.Sessions
                    .Where(s => s.UserId == entity.Id && s.RevokedAt == null)
                    .ToListAsync(ct);
                foreach (var s in activeSessions)
                {
                    s.RevokedAt = now;
                }
            }
        }

        if (request.GroupIds is not null)
        {
            var groupIds = request.GroupIds.Distinct().ToList();
            var groups = groupIds.Count == 0
                ? []
                : await db.Groups.Where(g => groupIds.Contains(g.Id)).ToListAsync(ct);

            if (groups.Count != groupIds.Count)
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_GROUP_ID", "One or more groupIds do not exist.");
            }

            entity.UserGroups.Clear();
            foreach (var g in groups)
            {
                entity.UserGroups.Add(new UserGroup { UserId = entity.Id, GroupId = g.Id, Group = g, AssignedAt = now });
            }
            changed.Add("groupIds");
        }

        entity.UpdatedAt = now;
        await db.SaveChangesAsync(ct);

        await audit.AppendAsync(new AuditEntryRequest(
            actor.UserId, actor.Username, actor.K8sGroups, AuditActions.UserUpdate,
            "User", null, entity.Username,
            new { changedFields = changed },
            "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        return Results.Ok(MapUserDto(entity));
    }

    private static async Task<IResult> ResetPasswordAsync(
        Guid id,
        ResetPasswordRequest request,
        HttpContext httpContext,
        VelaDbContext db,
        IPasswordHasher passwordHasher,
        IAuditService audit,
        CancellationToken ct)
    {
        var actor = RequireAdmin(httpContext);
        if (string.IsNullOrWhiteSpace(request.NewPassword) || request.NewPassword.Length < 12)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "WEAK_PASSWORD", "New password must be at least 12 characters long.");
        }

        var entity = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct)
            ?? throw new VelaException(StatusCodes.Status404NotFound, "USER_NOT_FOUND", "User not found.");

        var now = DateTimeOffset.UtcNow;
        entity.PasswordHash = passwordHasher.Hash(request.NewPassword);
        entity.MustChangePassword = request.MustChangePassword;
        entity.FailedLoginCount = 0;
        entity.LockedUntil = null;
        entity.UpdatedAt = now;

        var activeSessions = await db.Sessions
            .Where(s => s.UserId == entity.Id && s.RevokedAt == null)
            .ToListAsync(ct);
        foreach (var s in activeSessions)
        {
            s.RevokedAt = now;
        }

        await db.SaveChangesAsync(ct);

        await audit.AppendAsync(new AuditEntryRequest(
            actor.UserId, actor.Username, actor.K8sGroups, AuditActions.PasswordReset,
            "User", null, entity.Username,
            new { mustChangePassword = entity.MustChangePassword, revokedSessions = activeSessions.Count },
            "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        return Results.Ok(new { userId = entity.Id, mustChangePassword = entity.MustChangePassword });
    }

    private static async Task<IResult> DeleteUserAsync(
        Guid id,
        HttpContext httpContext,
        VelaDbContext db,
        IAuditService audit,
        CancellationToken ct)
    {
        var actor = RequireAdmin(httpContext);
        if (id == actor.UserId)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "CANNOT_DELETE_SELF", "You cannot delete your own account.");
        }

        var entity = await db.Users.FirstOrDefaultAsync(u => u.Id == id, ct)
            ?? throw new VelaException(StatusCodes.Status404NotFound, "USER_NOT_FOUND", "User not found.");

        var username = entity.Username;
        db.Users.Remove(entity);
        await db.SaveChangesAsync(ct);

        await audit.AppendAsync(new AuditEntryRequest(
            actor.UserId, actor.Username, actor.K8sGroups, AuditActions.UserDelete,
            "User", null, username,
            null, "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        return Results.NoContent();
    }

    private static async Task<IResult> ListUserSessionsAsync(
        Guid id,
        HttpContext httpContext,
        VelaDbContext db,
        CancellationToken ct)
    {
        RequireAdmin(httpContext);
        if (!await db.Users.AnyAsync(u => u.Id == id, ct))
        {
            throw new VelaException(StatusCodes.Status404NotFound, "USER_NOT_FOUND", "User not found.");
        }

        var sessions = await db.Sessions
            .AsNoTracking()
            .Where(s => s.UserId == id)
            .OrderByDescending(s => s.LastSeenAt)
            .Take(50)
            .Select(s => new
            {
                id = s.Id,
                ipAddress = s.IpAddress,
                userAgent = s.UserAgent,
                createdAt = s.CreatedAt,
                lastSeenAt = s.LastSeenAt,
                expiresAt = s.ExpiresAt,
                isRevoked = s.RevokedAt != null
            })
            .ToListAsync(ct);

        return Results.Ok(new { items = sessions });
    }

    private static async Task<IResult> RevokeUserSessionAsync(
        Guid id,
        Guid sessionId,
        HttpContext httpContext,
        VelaDbContext db,
        IAuditService audit,
        CancellationToken ct)
    {
        var actor = RequireAdmin(httpContext);
        var session = await db.Sessions.FirstOrDefaultAsync(s => s.Id == sessionId && s.UserId == id, ct)
            ?? throw new VelaException(StatusCodes.Status404NotFound, "SESSION_NOT_FOUND", "Session not found.");

        if (session.RevokedAt is null)
        {
            session.RevokedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
        }

        await audit.AppendAsync(new AuditEntryRequest(
            actor.UserId, actor.Username, actor.K8sGroups, AuditActions.SessionRevoke,
            "Session", null, session.Id.ToString(),
            new { targetUserId = id },
            "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        return Results.NoContent();
    }

    private static async Task<IResult> GetGroupMembersAsync(
        Guid id,
        HttpContext httpContext,
        VelaDbContext db,
        CancellationToken ct)
    {
        RequireAdmin(httpContext);
        if (!await db.Groups.AnyAsync(g => g.Id == id, ct))
        {
            throw new VelaException(StatusCodes.Status404NotFound, "GROUP_NOT_FOUND", "Group not found.");
        }

        var items = await db.UserGroups
            .AsNoTracking()
            .Where(ug => ug.GroupId == id)
            .OrderBy(ug => ug.User.Username)
            .Select(ug => new
            {
                id = ug.User.Id,
                username = ug.User.Username,
                displayName = ug.User.DisplayName,
                velaRole = ug.User.VelaRole,
                isActive = ug.User.IsActive
            })
            .ToListAsync(ct);

        return Results.Ok(new { items });
    }

    private static async Task<IResult> PatchGroupAsync(
        Guid id,
        PatchGroupRequest request,
        HttpContext httpContext,
        VelaDbContext db,
        IAuditService audit,
        CancellationToken ct)
    {
        var actor = RequireAdmin(httpContext);
        var entity = await db.Groups
            .Include(g => g.UserGroups)
            .FirstOrDefaultAsync(g => g.Id == id, ct)
            ?? throw new VelaException(StatusCodes.Status404NotFound, "GROUP_NOT_FOUND", "Group not found.");

        if (request.Name is not null)
        {
            var trimmedName = request.Name.Trim();
            if (string.IsNullOrWhiteSpace(trimmedName) || trimmedName.Length > 64)
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_GROUP_NAME", "Group name is required (max 64 chars).");
            }

            if (await db.Groups.AnyAsync(g => g.Id != id && g.Name == trimmedName, ct))
            {
                throw new VelaException(StatusCodes.Status409Conflict, "GROUP_EXISTS", "A group with the same name already exists.");
            }

            entity.Name = trimmedName;
        }

        if (request.Description is not null)
        {
            entity.Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();
        }

        if (request.MemberUserIds is not null)
        {
            var distinctUserIds = request.MemberUserIds.Distinct().ToList();
            if (distinctUserIds.Count > 0)
            {
                var existingCount = await db.Users.CountAsync(u => distinctUserIds.Contains(u.Id), ct);
                if (existingCount != distinctUserIds.Count)
                {
                    throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_USER_IDS", "One or more memberUserIds do not exist.");
                }
            }

            db.UserGroups.RemoveRange(entity.UserGroups);
            var now = DateTimeOffset.UtcNow;
            foreach (var userId in distinctUserIds)
            {
                db.UserGroups.Add(new UserGroup
                {
                    UserId = userId,
                    GroupId = entity.Id,
                    AssignedAt = now
                });
            }
        }

        await db.SaveChangesAsync(ct);

        var memberCount = await db.UserGroups.CountAsync(ug => ug.GroupId == entity.Id, ct);
        await audit.AppendAsync(new AuditEntryRequest(
            actor.UserId, actor.Username, actor.K8sGroups, AuditActions.GroupUpdate,
            "Group", null, entity.Name,
            new { k8sGroup = entity.K8sGroup, memberCount },
            "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        return Results.Ok(new
        {
            id = entity.Id,
            name = entity.Name,
            k8sGroup = entity.K8sGroup,
            description = entity.Description,
            memberCount,
            createdAt = entity.CreatedAt
        });
    }

    private static async Task<IResult> ListGroupsAsync(
        HttpContext httpContext,
        VelaDbContext db,
        CancellationToken ct)
    {
        RequireAdmin(httpContext);
        var groups = await db.Groups
            .AsNoTracking()
            .OrderBy(g => g.Name)
            .Select(g => new
            {
                id = g.Id,
                name = g.Name,
                k8sGroup = g.K8sGroup,
                description = g.Description,
                memberCount = g.UserGroups.Count,
                createdAt = g.CreatedAt
            })
            .ToListAsync(ct);

        return Results.Ok(new { items = groups, totalCount = groups.Count });
    }

    private static async Task<IResult> CreateGroupAsync(
        CreateGroupRequest request,
        HttpContext httpContext,
        VelaDbContext db,
        IAuditService audit,
        CancellationToken ct)
    {
        var actor = RequireAdmin(httpContext);
        var name = request.Name?.Trim() ?? string.Empty;
        var k8sGroup = request.K8sGroup?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(name) || name.Length > 64)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_GROUP_NAME", "Group name is required (max 64 chars).");
        }

        if (string.IsNullOrWhiteSpace(k8sGroup) || k8sGroup.Length > 128)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_K8S_GROUP", "k8sGroup is required (max 128 chars).");
        }

        if (k8sGroup.StartsWith("system:", StringComparison.OrdinalIgnoreCase))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "FORBIDDEN_K8S_GROUP",
                "Assigning 'system:*' Kubernetes groups is forbidden.");
        }

        if (await db.Groups.AnyAsync(g => g.Name == name || g.K8sGroup == k8sGroup, ct))
        {
            throw new VelaException(StatusCodes.Status409Conflict, "GROUP_EXISTS", "A group with the same name or k8sGroup already exists.");
        }

        var entity = new Vela.Server.Data.Entities.Group
        {
            Id = Guid.NewGuid(),
            Name = name,
            K8sGroup = k8sGroup,
            Description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim(),
            CreatedAt = DateTimeOffset.UtcNow
        };

        db.Groups.Add(entity);
        await db.SaveChangesAsync(ct);

        await audit.AppendAsync(new AuditEntryRequest(
            actor.UserId, actor.Username, actor.K8sGroups, AuditActions.GroupCreate,
            "Group", null, entity.Name,
            new { k8sGroup = entity.K8sGroup },
            "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        return Results.Created($"/api/v1/admin/groups/{entity.Id}", new
        {
            id = entity.Id,
            name = entity.Name,
            k8sGroup = entity.K8sGroup,
            description = entity.Description,
            memberCount = 0,
            createdAt = entity.CreatedAt
        });
    }

    private static async Task<IResult> DeleteGroupAsync(
        Guid id,
        HttpContext httpContext,
        VelaDbContext db,
        IAuditService audit,
        CancellationToken ct)
    {
        var actor = RequireAdmin(httpContext);
        var entity = await db.Groups.FirstOrDefaultAsync(g => g.Id == id, ct)
            ?? throw new VelaException(StatusCodes.Status404NotFound, "GROUP_NOT_FOUND", "Group not found.");

        var name = entity.Name;
        var k8sGroup = entity.K8sGroup;
        db.Groups.Remove(entity);
        await db.SaveChangesAsync(ct);

        await audit.AppendAsync(new AuditEntryRequest(
            actor.UserId, actor.Username, actor.K8sGroups, AuditActions.GroupDelete,
            "Group", null, name,
            new { k8sGroup },
            "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        return Results.NoContent();
    }

    private static object MapUserDto(User u) => new
    {
        id = u.Id,
        username = u.Username,
        displayName = u.DisplayName,
        velaRole = u.VelaRole,
        isActive = u.IsActive,
        mustChangePassword = u.MustChangePassword,
        failedLoginCount = u.FailedLoginCount,
        lockedUntil = u.LockedUntil,
        createdAt = u.CreatedAt,
        updatedAt = u.UpdatedAt,
        groups = u.UserGroups.Select(ug => new
        {
            id = ug.GroupId,
            name = ug.Group.Name,
            k8sGroup = ug.Group.K8sGroup
        }).ToList()
    };
}
