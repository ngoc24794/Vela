using System.Collections.Concurrent;
using Microsoft.EntityFrameworkCore;
using Vela.Server.Data;

namespace Vela.Server.Logs;

public sealed class StreamLimiter
{
    private readonly ConcurrentDictionary<string, int> _perUserCounts = new();
    private int _globalCount;
    private readonly object _lock = new();

    public bool TryAcquire(string bucket, Guid userId, int maxPerUser, int maxGlobal)
    {
        var key = $"{bucket}:{userId:N}";
        lock (_lock)
        {
            if (_globalCount >= maxGlobal)
            {
                return false;
            }

            var currentUser = _perUserCounts.GetValueOrDefault(key, 0);
            if (currentUser >= maxPerUser)
            {
                return false;
            }

            _perUserCounts[key] = currentUser + 1;
            _globalCount += 1;
            return true;
        }
    }

    public void Release(string bucket, Guid userId)
    {
        var key = $"{bucket}:{userId:N}";
        lock (_lock)
        {
            if (_perUserCounts.TryGetValue(key, out var count))
            {
                if (count <= 1)
                {
                    _perUserCounts.TryRemove(key, out _);
                }
                else
                {
                    _perUserCounts[key] = count - 1;
                }
            }

            if (_globalCount > 0)
            {
                _globalCount -= 1;
            }
        }
    }
}

public static class SessionValidityHelper
{
    public static async Task<bool> IsSessionActiveAsync(IServiceScopeFactory scopeFactory, Guid sessionId, CancellationToken ct)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
        var now = DateTimeOffset.UtcNow;

        var session = await db.Sessions
            .AsNoTracking()
            .Where(s => s.Id == sessionId)
            .Select(s => new { s.RevokedAt, s.ExpiresAt, UserActive = s.User.IsActive })
            .FirstOrDefaultAsync(ct);

        return session is not null && session.RevokedAt is null && session.ExpiresAt > now && session.UserActive;
    }
}
