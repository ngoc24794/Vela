using System.Collections.Concurrent;

namespace Vela.Server.Config;

public sealed class SecretRevealRateLimiter
{
    private readonly int _maxRevealsPerWindow;
    private readonly TimeSpan _window;
    private readonly ConcurrentDictionary<Guid, Queue<DateTimeOffset>> _buckets = new();

    public SecretRevealRateLimiter(int maxRevealsPerWindow = 20, int windowSeconds = 60)
    {
        _maxRevealsPerWindow = maxRevealsPerWindow;
        _window = TimeSpan.FromSeconds(windowSeconds);
    }

    public bool TryAcquire(Guid userId)
    {
        var now = DateTimeOffset.UtcNow;
        var queue = _buckets.GetOrAdd(userId, _ => new Queue<DateTimeOffset>());
        lock (queue)
        {
            while (queue.Count > 0 && now - queue.Peek() > _window)
            {
                queue.Dequeue();
            }

            if (queue.Count >= _maxRevealsPerWindow)
            {
                return false;
            }

            queue.Enqueue(now);
            return true;
        }
    }
}
