using Microsoft.AspNetCore.SignalR;
using Vela.Server.Auth;

namespace Vela.Server.Watch;

public sealed class WatchHub : Hub
{
    private readonly WatchSubscriptionManager _manager;

    public WatchHub(WatchSubscriptionManager manager)
    {
        _manager = manager;
    }

    public string Subscribe(
        string kind,
        string? @namespace = null,
        string? resourceVersion = null,
        string? labelSelector = null)
    {
        var httpContext = Context.GetHttpContext()
            ?? throw new HubException("AUTH_REQUIRED: Missing HTTP context.");
        var user = httpContext.GetRequiredVelaUser();

        return _manager.Subscribe(Context.ConnectionId, user, kind, @namespace, resourceVersion, labelSelector);
    }

    public void Unsubscribe(string subscriptionId)
    {
        _manager.Unsubscribe(Context.ConnectionId, subscriptionId);
    }

    public override Task OnDisconnectedAsync(Exception? exception)
    {
        _manager.RemoveConnection(Context.ConnectionId);
        return base.OnDisconnectedAsync(exception);
    }
}
