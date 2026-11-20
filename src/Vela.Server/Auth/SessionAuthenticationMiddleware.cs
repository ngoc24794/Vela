using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Vela.Server.Configuration;
using Vela.Server.Data;

namespace Vela.Server.Auth;

public sealed class SessionAuthenticationMiddleware
{
    private readonly RequestDelegate _next;
    private readonly VelaOptions _options;

    private static readonly HashSet<string> UnsafeMethods = new(StringComparer.OrdinalIgnoreCase)
    {
        HttpMethods.Post,
        HttpMethods.Put,
        HttpMethods.Patch,
        HttpMethods.Delete
    };

    public SessionAuthenticationMiddleware(RequestDelegate next, IOptions<VelaOptions> options)
    {
        _next = next;
        _options = options.Value;
    }

    public async Task InvokeAsync(HttpContext context, VelaDbContext db)
    {
        var path = context.Request.Path.Value ?? string.Empty;

        if (!RequiresAuth(path))
        {
            await _next(context);
            return;
        }

        if (!context.Request.Cookies.TryGetValue(SessionTokenHelper.SessionCookieName, out var rawToken) ||
            string.IsNullOrWhiteSpace(rawToken))
        {
            await WriteProblemAsync(context, StatusCodes.Status401Unauthorized, "AUTH_REQUIRED", "Authentication required.");
            return;
        }

        var tokenHash = SessionTokenHelper.HashToken(rawToken);
        var now = DateTimeOffset.UtcNow;

        var session = await db.Sessions
            .Include(s => s.User)
                .ThenInclude(u => u.UserGroups)
                    .ThenInclude(ug => ug.Group)
            .FirstOrDefaultAsync(s => s.TokenHash == tokenHash, context.RequestAborted);

        var idleMinutes = Math.Max(1, _options.SessionIdleTimeoutMinutes);

        if (session is null ||
            session.RevokedAt is not null ||
            session.ExpiresAt <= now ||
            session.LastSeenAt.AddMinutes(idleMinutes) <= now ||
            !session.User.IsActive)
        {
            context.Response.Cookies.Delete(SessionTokenHelper.SessionCookieName);
            await WriteProblemAsync(context, StatusCodes.Status401Unauthorized, "AUTH_REQUIRED", "Session is invalid or expired.");
            return;
        }

        var k8sGroups = session.User.UserGroups
            .Select(ug => ug.Group.K8sGroup)
            .Distinct(StringComparer.Ordinal)
            .ToList();

        var userContext = new VelaUserContext(
            session.UserId,
            session.Id,
            session.User.Username,
            session.User.DisplayName,
            session.User.VelaRole,
            session.User.MustChangePassword,
            session.CsrfToken,
            k8sGroups);

        context.Items[nameof(VelaUserContext)] = userContext;

        if (context.WebSockets.IsWebSocketRequest || path.StartsWith("/hubs/", StringComparison.OrdinalIgnoreCase))
        {
            if (!IsAllowedOrigin(context))
            {
                await WriteProblemAsync(context, StatusCodes.Status403Forbidden, "ORIGIN_INVALID", "WebSocket origin not allowed.");
                return;
            }
        }
        else if (UnsafeMethods.Contains(context.Request.Method))
        {
            var csrfHeader = context.Request.Headers[SessionTokenHelper.CsrfHeaderName].FirstOrDefault();
            if (string.IsNullOrEmpty(csrfHeader) || !FixedTimeEquals(csrfHeader, userContext.CsrfToken))
            {
                await WriteProblemAsync(context, StatusCodes.Status403Forbidden, "CSRF_INVALID", "Invalid or missing CSRF token.");
                return;
            }
        }

        if (userContext.MustChangePassword && !IsAllowedDuringForcedPasswordChange(context.Request.Method, path))
        {
            await WriteProblemAsync(
                context,
                StatusCodes.Status403Forbidden,
                "PASSWORD_CHANGE_REQUIRED",
                "Password change is required before accessing Vela.");
            return;
        }

        session.LastSeenAt = now;
        await db.SaveChangesAsync(context.RequestAborted);

        await _next(context);
    }

    private static bool RequiresAuth(string path)
    {
        if (path.Equals("/api/v1/auth/login", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        return path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase)
               || path.StartsWith("/hubs/", StringComparison.OrdinalIgnoreCase)
               || path.StartsWith("/ws/", StringComparison.OrdinalIgnoreCase);
    }

    private static bool IsAllowedDuringForcedPasswordChange(string method, string path)
    {
        if (HttpMethods.IsGet(method) && path.Equals("/api/v1/auth/me", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (HttpMethods.IsPost(method) &&
            (path.Equals("/api/v1/auth/change-password", StringComparison.OrdinalIgnoreCase) ||
             path.Equals("/api/v1/auth/logout", StringComparison.OrdinalIgnoreCase)))
        {
            return true;
        }

        return false;
    }

    private bool IsAllowedOrigin(HttpContext context)
    {
        var origin = context.Request.Headers.Origin.FirstOrDefault();
        if (string.IsNullOrWhiteSpace(origin))
        {
            return true;
        }

        if (!Uri.TryCreate(origin, UriKind.Absolute, out var originUri))
        {
            return false;
        }

        if (!string.IsNullOrWhiteSpace(_options.AllowedOrigins))
        {
            var allowed = _options.AllowedOrigins.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            return allowed.Any(a => string.Equals(a.TrimEnd('/'), origin.TrimEnd('/'), StringComparison.OrdinalIgnoreCase));
        }

        return string.Equals(originUri.Authority, context.Request.Host.Value, StringComparison.OrdinalIgnoreCase);
    }

    private static bool FixedTimeEquals(string a, string b)
    {
        return CryptographicOperations.FixedTimeEquals(
            Encoding.UTF8.GetBytes(a),
            Encoding.UTF8.GetBytes(b));
    }

    private static async Task WriteProblemAsync(HttpContext context, int statusCode, string errorCode, string detail)
    {
        var problem = new ProblemDetails
        {
            Type = $"https://vela.local/errors/{errorCode.ToLowerInvariant().Replace('_', '-')}",
            Title = errorCode,
            Status = statusCode,
            Detail = detail,
            Instance = context.Request.Path
        };
        problem.Extensions["errorCode"] = errorCode;
        problem.Extensions["correlationId"] = context.TraceIdentifier;

        context.Response.StatusCode = statusCode;
        context.Response.ContentType = "application/problem+json";
        await context.Response.WriteAsJsonAsync(problem, context.RequestAborted);
    }
}

public static class HttpContextUserExtensions
{
    public static VelaUserContext GetRequiredVelaUser(this HttpContext context)
    {
        return context.Items[nameof(VelaUserContext)] as VelaUserContext
               ?? throw new InvalidOperationException("Authenticated VelaUserContext is missing.");
    }
}
