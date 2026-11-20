using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Vela.Server.Audit;
using Vela.Server.Configuration;
using Vela.Server.Data;
using Vela.Server.Data.Entities;
using Vela.Server.Errors;

namespace Vela.Server.Auth;

public static class AuthEndpoints
{
    private const int MaxFailedAttempts = 5;
    private static readonly TimeSpan LockoutDuration = TimeSpan.FromMinutes(15);

    public sealed record LoginRequest(string Username, string Password);
    public sealed record ChangePasswordRequest(string CurrentPassword, string NewPassword);
    public sealed record UpdatePreferencesRequest(string Theme, string Language, string? DefaultNamespace);

    public static IEndpointRouteBuilder MapAuthEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/auth").WithTags("Auth");

        group.MapPost("/login", LoginAsync);
        group.MapPost("/logout", LogoutAsync);
        group.MapGet("/me", GetMeAsync);
        group.MapPost("/change-password", ChangePasswordAsync);
        group.MapPut("/preferences", UpdatePreferencesAsync);
        group.MapGet("/sessions", ListSessionsAsync);
        group.MapDelete("/sessions/{id:guid}", RevokeSessionAsync);

        return endpoints;
    }

    private static async Task<IResult> LoginAsync(
        LoginRequest request,
        HttpContext httpContext,
        VelaDbContext db,
        IPasswordHasher passwordHasher,
        IAuditService audit,
        IOptions<VelaOptions> options,
        CancellationToken ct)
    {
        var username = request.Username?.Trim().ToLowerInvariant() ?? string.Empty;
        if (string.IsNullOrEmpty(username) || string.IsNullOrEmpty(request.Password))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_CREDENTIALS", "Username and password are required.");
        }

        var now = DateTimeOffset.UtcNow;
        var clientIp = httpContext.Connection.RemoteIpAddress?.ToString();
        var user = await db.Users
            .Include(u => u.Preference)
            .Include(u => u.UserGroups)
                .ThenInclude(ug => ug.Group)
            .FirstOrDefaultAsync(u => u.Username == username, ct);

        if (user is null || !user.IsActive)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                null, username, [], "login_failed", "User", null, username,
                new { reason = "unknown_or_inactive" }, "denied", null, "Invalid credentials.", clientIp, httpContext.TraceIdentifier), ct);
            throw new VelaException(StatusCodes.Status401Unauthorized, "INVALID_CREDENTIALS", "Invalid username or password.");
        }

        if (user.LockedUntil is not null && user.LockedUntil > now)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                user.Id, user.Username, [], "login_failed", "User", null, user.Username,
                new { reason = "locked_out" }, "denied", null, "Account temporarily locked.", clientIp, httpContext.TraceIdentifier), ct);
            throw new VelaException(StatusCodes.Status429TooManyRequests, "ACCOUNT_LOCKED", "Account is temporarily locked due to failed login attempts.");
        }

        if (!passwordHasher.Verify(request.Password, user.PasswordHash))
        {
            user.FailedLoginCount += 1;
            if (user.FailedLoginCount >= MaxFailedAttempts)
            {
                user.LockedUntil = now.Add(LockoutDuration);
            }
            user.UpdatedAt = now;
            await db.SaveChangesAsync(ct);

            await audit.AppendAsync(new AuditEntryRequest(
                user.Id, user.Username, [], "login_failed", "User", null, user.Username,
                new { failedCount = user.FailedLoginCount }, "denied", null, "Invalid password.", clientIp, httpContext.TraceIdentifier), ct);
            throw new VelaException(StatusCodes.Status401Unauthorized, "INVALID_CREDENTIALS", "Invalid username or password.");
        }

        user.FailedLoginCount = 0;
        user.LockedUntil = null;
        user.UpdatedAt = now;

        var rawToken = SessionTokenHelper.GenerateToken();
        var csrfToken = SessionTokenHelper.GenerateToken();
        var ttlHours = Math.Max(1, options.Value.SessionTtlHours);
        var expiresAt = now.AddHours(ttlHours);

        var session = new Session
        {
            Id = Guid.NewGuid(),
            UserId = user.Id,
            TokenHash = SessionTokenHelper.HashToken(rawToken),
            CsrfToken = csrfToken,
            IpAddress = clientIp,
            UserAgent = httpContext.Request.Headers.UserAgent.FirstOrDefault() is { Length: > 512 } ua ? ua[..512] : httpContext.Request.Headers.UserAgent.FirstOrDefault(),
            CreatedAt = now,
            ExpiresAt = expiresAt,
            LastSeenAt = now
        };

        db.Sessions.Add(session);
        await db.SaveChangesAsync(ct);

        var k8sGroups = user.UserGroups.Select(ug => ug.Group.K8sGroup).Distinct(StringComparer.Ordinal).ToList();
        await audit.AppendAsync(new AuditEntryRequest(
            user.Id, user.Username, k8sGroups, "login", "User", null, user.Username,
            new { mustChangePassword = user.MustChangePassword }, "success", null, null, clientIp, httpContext.TraceIdentifier), ct);

        httpContext.Response.Cookies.Append(SessionTokenHelper.SessionCookieName, rawToken, new CookieOptions
        {
            HttpOnly = true,
            Secure = options.Value.CookieSecure,
            SameSite = SameSiteMode.Lax,
            Path = "/",
            Expires = expiresAt
        });

        return Results.Ok(new
        {
            user = new
            {
                id = user.Id,
                username = user.Username,
                displayName = user.DisplayName,
                velaRole = user.VelaRole,
                k8sGroups,
                mustChangePassword = user.MustChangePassword,
                preferences = user.Preference is null
                    ? new { theme = "system", language = "en", defaultNamespace = (string?)null }
                    : new { theme = user.Preference.Theme, language = user.Preference.Language, defaultNamespace = user.Preference.DefaultNamespace }
            },
            csrfToken,
            mustChangePassword = user.MustChangePassword
        });
    }

    private static async Task<IResult> LogoutAsync(
        HttpContext httpContext,
        VelaDbContext db,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var session = await db.Sessions.FirstOrDefaultAsync(s => s.Id == user.SessionId, ct);
        if (session is not null && session.RevokedAt is null)
        {
            session.RevokedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
        }

        await audit.AppendAsync(new AuditEntryRequest(
            user.UserId, user.Username, user.K8sGroups, "logout", "User", null, user.Username,
            null, "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        httpContext.Response.Cookies.Delete(SessionTokenHelper.SessionCookieName, new CookieOptions { Path = "/" });
        return Results.NoContent();
    }

    private static async Task<IResult> GetMeAsync(
        HttpContext httpContext,
        VelaDbContext db,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var pref = await db.UserPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == user.UserId, ct);

        return Results.Ok(new
        {
            id = user.UserId,
            username = user.Username,
            displayName = user.DisplayName,
            velaRole = user.VelaRole,
            k8sGroups = user.K8sGroups,
            mustChangePassword = user.MustChangePassword,
            csrfToken = user.CsrfToken,
            preferences = pref is null
                ? new { theme = "system", language = "en", defaultNamespace = (string?)null }
                : new { theme = pref.Theme, language = pref.Language, defaultNamespace = pref.DefaultNamespace }
        });
    }

    private static async Task<IResult> ChangePasswordAsync(
        ChangePasswordRequest request,
        HttpContext httpContext,
        VelaDbContext db,
        IPasswordHasher passwordHasher,
        IAuditService audit,
        CancellationToken ct)
    {
        var current = httpContext.GetRequiredVelaUser();

        if (string.IsNullOrWhiteSpace(request.NewPassword) || request.NewPassword.Length < 12)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "WEAK_PASSWORD", "New password must be at least 12 characters long.");
        }

        var user = await db.Users.FirstOrDefaultAsync(u => u.Id == current.UserId, ct)
                   ?? throw new VelaException(StatusCodes.Status404NotFound, "USER_NOT_FOUND", "User not found.");

        if (!passwordHasher.Verify(request.CurrentPassword, user.PasswordHash))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_CURRENT_PASSWORD", "Current password is incorrect.");
        }

        var now = DateTimeOffset.UtcNow;
        user.PasswordHash = passwordHasher.Hash(request.NewPassword);
        user.MustChangePassword = false;
        user.UpdatedAt = now;

        // Revoke other active sessions for this user.
        var otherSessions = await db.Sessions
            .Where(s => s.UserId == user.Id && s.Id != current.SessionId && s.RevokedAt == null)
            .ToListAsync(ct);

        foreach (var s in otherSessions)
        {
            s.RevokedAt = now;
        }

        await db.SaveChangesAsync(ct);

        await audit.AppendAsync(new AuditEntryRequest(
            user.Id, user.Username, current.K8sGroups, "password_change", "User", null, user.Username,
            new { revokedOtherSessions = otherSessions.Count }, "success", null, null,
            httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        return Results.Ok(new { mustChangePassword = false });
    }

    private static async Task<IResult> UpdatePreferencesAsync(
        UpdatePreferencesRequest request,
        HttpContext httpContext,
        VelaDbContext db,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var theme = request.Theme is "light" or "dark" or "system" ? request.Theme : "system";
        var language = request.Language is "en" or "vi" ? request.Language : "en";
        var now = DateTimeOffset.UtcNow;

        var pref = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == user.UserId, ct);
        if (pref is null)
        {
            pref = new UserPreference
            {
                UserId = user.UserId,
                Theme = theme,
                Language = language,
                DefaultNamespace = request.DefaultNamespace,
                UpdatedAt = now
            };
            db.UserPreferences.Add(pref);
        }
        else
        {
            pref.Theme = theme;
            pref.Language = language;
            pref.DefaultNamespace = request.DefaultNamespace;
            pref.UpdatedAt = now;
        }

        await db.SaveChangesAsync(ct);
        return Results.Ok(new { theme = pref.Theme, language = pref.Language, defaultNamespace = pref.DefaultNamespace });
    }

    private static async Task<IResult> ListSessionsAsync(
        HttpContext httpContext,
        VelaDbContext db,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var now = DateTimeOffset.UtcNow;

        var sessions = await db.Sessions
            .AsNoTracking()
            .Where(s => s.UserId == user.UserId && s.RevokedAt == null && s.ExpiresAt > now)
            .OrderByDescending(s => s.LastSeenAt)
            .Select(s => new
            {
                id = s.Id,
                ipAddress = s.IpAddress,
                userAgent = s.UserAgent,
                createdAt = s.CreatedAt,
                lastSeenAt = s.LastSeenAt,
                expiresAt = s.ExpiresAt,
                isCurrent = s.Id == user.SessionId
            })
            .ToListAsync(ct);

        return Results.Ok(new { items = sessions });
    }

    private static async Task<IResult> RevokeSessionAsync(
        Guid id,
        HttpContext httpContext,
        VelaDbContext db,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var session = await db.Sessions.FirstOrDefaultAsync(s => s.Id == id && s.UserId == user.UserId, ct)
            ?? throw new VelaException(StatusCodes.Status404NotFound, "SESSION_NOT_FOUND", "Session not found.");

        if (session.RevokedAt is null)
        {
            session.RevokedAt = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync(ct);
        }

        await audit.AppendAsync(new AuditEntryRequest(
            user.UserId, user.Username, user.K8sGroups, AuditActions.SessionRevoke,
            "Session", null, session.Id.ToString(),
            new { isCurrent = session.Id == user.SessionId },
            "success", null, null, httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        if (session.Id == user.SessionId)
        {
            httpContext.Response.Cookies.Delete(SessionTokenHelper.SessionCookieName, new CookieOptions { Path = "/" });
        }

        return Results.NoContent();
    }
}
