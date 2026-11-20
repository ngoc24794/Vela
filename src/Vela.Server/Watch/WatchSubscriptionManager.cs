using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Microsoft.AspNetCore.SignalR;
using Vela.Server.Auth;
using Vela.Server.Kubernetes;

namespace Vela.Server.Watch;

public sealed class WatchSubscriptionManager : IDisposable
{
    public const int MaxSubscriptionsPerConnection = 10;
    public const int MaxSubscriptionsPerUser = 25;

    private static readonly HashSet<string> SupportedKinds = new(StringComparer.OrdinalIgnoreCase)
    {
        "Namespace", "Node", "Pod", "Deployment", "Service", "Ingress", "Event"
    };

    private readonly IKubernetesClientFactory _k8sFactory;
    private readonly IHubContext<WatchHub> _hubContext;
    private readonly ILogger<WatchSubscriptionManager> _logger;

    private readonly ConcurrentDictionary<string, ClientSubscription> _subscriptions = new();
    private readonly ConcurrentDictionary<string, UpstreamWatch> _upstreams = new();
    private readonly object _lock = new();

    public WatchSubscriptionManager(
        IKubernetesClientFactory k8sFactory,
        IHubContext<WatchHub> hubContext,
        ILogger<WatchSubscriptionManager> logger)
    {
        _k8sFactory = k8sFactory;
        _hubContext = hubContext;
        _logger = logger;
    }

    public string Subscribe(
        string connectionId,
        VelaUserContext user,
        string kind,
        string? @namespace,
        string? resourceVersion,
        string? labelSelector)
    {
        var canonicalKind = SupportedKinds.FirstOrDefault(k => string.Equals(k, kind?.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? throw new HubException($"UNSUPPORTED_KIND: Kind '{kind}' is not supported for watch.");

        var ns = string.IsNullOrWhiteSpace(@namespace) ? null : @namespace.Trim();
        var sel = string.IsNullOrWhiteSpace(labelSelector) ? null : labelSelector.Trim();
        var rv = string.IsNullOrWhiteSpace(resourceVersion) ? null : resourceVersion.Trim();

        lock (_lock)
        {
            var connCount = _subscriptions.Values.Count(s => s.ConnectionId == connectionId);
            if (connCount >= MaxSubscriptionsPerConnection)
            {
                throw new HubException($"WATCH_LIMIT_EXCEEDED: Maximum {MaxSubscriptionsPerConnection} watch subscriptions per connection.");
            }

            var userCount = _subscriptions.Values.Count(s => s.UserId == user.UserId);
            if (userCount >= MaxSubscriptionsPerUser)
            {
                throw new HubException($"WATCH_LIMIT_EXCEEDED: Maximum {MaxSubscriptionsPerUser} watch subscriptions per user.");
            }

            var subId = $"sub-{Guid.NewGuid():N}"[..12];
            var identityKey = $"{user.ImpersonatedUser}|{string.Join(",", user.EffectiveImpersonateGroups.OrderBy(g => g, StringComparer.Ordinal))}";
            var upstreamKey = $"{identityKey}::{canonicalKind}::{ns ?? ""}::{sel ?? ""}";

            var sub = new ClientSubscription(subId, connectionId, user.UserId, upstreamKey);
            _subscriptions[subId] = sub;

            var upstream = _upstreams.GetOrAdd(upstreamKey, _ =>
            {
                var u = new UpstreamWatch(upstreamKey, user, canonicalKind, ns, rv, sel);
                u.Task = Task.Run(() => RunUpstreamLoopAsync(u));
                return u;
            });

            upstream.Subscribers[subId] = sub;
            return subId;
        }
    }

    public void Unsubscribe(string connectionId, string subscriptionId)
    {
        lock (_lock)
        {
            if (!_subscriptions.TryGetValue(subscriptionId, out var sub) || sub.ConnectionId != connectionId)
            {
                return;
            }

            RemoveSubscriptionLocked(sub);
        }
    }

    public void RemoveConnection(string connectionId)
    {
        lock (_lock)
        {
            var toRemove = _subscriptions.Values.Where(s => s.ConnectionId == connectionId).ToList();
            foreach (var sub in toRemove)
            {
                RemoveSubscriptionLocked(sub);
            }
        }
    }

    private void RemoveSubscriptionLocked(ClientSubscription sub)
    {
        _subscriptions.TryRemove(sub.SubscriptionId, out _);
        if (_upstreams.TryGetValue(sub.UpstreamKey, out var upstream))
        {
            upstream.Subscribers.TryRemove(sub.SubscriptionId, out _);
            if (upstream.Subscribers.IsEmpty)
            {
                _upstreams.TryRemove(sub.UpstreamKey, out _);
                upstream.Cts.Cancel();
                upstream.Cts.Dispose();
            }
        }
    }

    private async Task RunUpstreamLoopAsync(UpstreamWatch upstream)
    {
        var backoffSeconds = 1;
        var currentRv = upstream.InitialResourceVersion;

        while (!upstream.Cts.IsCancellationRequested && !upstream.Subscribers.IsEmpty)
        {
            try
            {
                using var response = await OpenWatchStreamAsync(upstream.User, upstream.Kind, upstream.Namespace, currentRv, upstream.LabelSelector, upstream.Cts.Token);
                backoffSeconds = 1;

                using var stream = await response.Content.ReadAsStreamAsync(upstream.Cts.Token);
                using var reader = new StreamReader(stream);

                while (!upstream.Cts.IsCancellationRequested && !upstream.Subscribers.IsEmpty)
                {
                    var line = await reader.ReadLineAsync(upstream.Cts.Token);
                    if (line is null)
                    {
                        break; // Stream closed by server; reconnect with last resourceVersion
                    }

                    if (string.IsNullOrWhiteSpace(line))
                    {
                        continue;
                    }

                    using var doc = JsonDocument.Parse(line);
                    var root = doc.RootElement;
                    if (!root.TryGetProperty("type", out var typeProp) || !root.TryGetProperty("object", out var objProp))
                    {
                        continue;
                    }

                    var eventType = typeProp.GetString() ?? string.Empty;

                    if (string.Equals(eventType, "BOOKMARK", StringComparison.OrdinalIgnoreCase))
                    {
                        if (TryGetResourceVersion(objProp, out var bookmarkRv))
                        {
                            currentRv = bookmarkRv;
                        }
                        continue;
                    }

                    if (string.Equals(eventType, "ERROR", StringComparison.OrdinalIgnoreCase))
                    {
                        var code = objProp.TryGetProperty("code", out var cProp) && cProp.TryGetInt32(out var c) ? c : 500;
                        if (code == 410)
                        {
                            await NotifyResyncAsync(upstream, "RESOURCE_VERSION_EXPIRED");
                            return;
                        }
                        continue;
                    }

                    if (TryGetResourceVersion(objProp, out var nextRv))
                    {
                        currentRv = nextRv;
                    }

                    var objNs = objProp.TryGetProperty("metadata", out var meta) &&
                                meta.TryGetProperty("namespace", out var nsProp)
                        ? nsProp.GetString()
                        : upstream.Namespace;

                    var clonedObj = objProp.Clone();
                    await BroadcastResourceEventAsync(upstream, eventType, objNs, currentRv, clonedObj);
                }
            }
            catch (OperationCanceledException) when (upstream.Cts.IsCancellationRequested)
            {
                break;
            }
            catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Gone)
            {
                await NotifyResyncAsync(upstream, "RESOURCE_VERSION_EXPIRED");
                return;
            }
            catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
            {
                await NotifyResyncAsync(upstream, "K8S_FORBIDDEN");
                return;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Watch stream error for {Kind} ({Namespace}); reconnecting in {Delay}s.",
                    upstream.Kind, upstream.Namespace ?? "all", backoffSeconds);
            }

            if (upstream.Cts.IsCancellationRequested || upstream.Subscribers.IsEmpty)
            {
                break;
            }

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(backoffSeconds), upstream.Cts.Token);
            }
            catch (OperationCanceledException)
            {
                break;
            }

            backoffSeconds = Math.Min(30, backoffSeconds * 2);
        }
    }

    private Task<HttpResponseMessage> OpenWatchStreamAsync(
        VelaUserContext user,
        string kind,
        string? ns,
        string? resourceVersion,
        string? labelSelector,
        CancellationToken ct)
    {
        var path = kind switch
        {
            "Namespace" => "/api/v1/namespaces",
            "Node" => "/api/v1/nodes",
            "Pod" => ns is null ? "/api/v1/pods" : $"/api/v1/namespaces/{Uri.EscapeDataString(ns)}/pods",
            "Deployment" => ns is null ? "/apis/apps/v1/deployments" : $"/apis/apps/v1/namespaces/{Uri.EscapeDataString(ns)}/deployments",
            "Service" => ns is null ? "/api/v1/services" : $"/api/v1/namespaces/{Uri.EscapeDataString(ns)}/services",
            "Ingress" => ns is null ? "/apis/networking.k8s.io/v1/ingresses" : $"/apis/networking.k8s.io/v1/namespaces/{Uri.EscapeDataString(ns)}/ingresses",
            "Event" => ns is null ? "/api/v1/events" : $"/api/v1/namespaces/{Uri.EscapeDataString(ns)}/events",
            _ => throw new InvalidOperationException($"Unsupported watch kind: {kind}")
        };

        var query = new List<string> { "watch=true", "allowWatchBookmarks=true" };
        if (!string.IsNullOrEmpty(resourceVersion))
        {
            query.Add($"resourceVersion={Uri.EscapeDataString(resourceVersion)}");
        }
        if (!string.IsNullOrEmpty(labelSelector))
        {
            query.Add($"labelSelector={Uri.EscapeDataString(labelSelector)}");
        }

        return _k8sFactory.OpenWatchStreamAsync(user, $"{path}?{string.Join("&", query)}", ct);
    }

    private async Task BroadcastResourceEventAsync(
        UpstreamWatch upstream,
        string eventType,
        string? ns,
        string? resourceVersion,
        JsonElement obj)
    {
        var normalizedType = eventType.ToUpperInvariant() switch
        {
            "ADDED" => "Added",
            "MODIFIED" => "Modified",
            "DELETED" => "Deleted",
            _ => eventType
        };

        var mappedObject = MapWatchObject(upstream.Kind, obj);

        foreach (var sub in upstream.Subscribers.Values)
        {
            try
            {
                await _hubContext.Clients.Client(sub.ConnectionId).SendAsync("ResourceEvent", new
                {
                    subscriptionId = sub.SubscriptionId,
                    type = normalizedType,
                    kind = upstream.Kind,
                    @namespace = ns,
                    resourceVersion,
                    @object = mappedObject
                }, upstream.Cts.Token);
            }
            catch
            {
                // Client may have disconnected concurrently; cleanup runs on OnDisconnectedAsync.
            }
        }
    }

    internal static object MapWatchObject(string kind, JsonElement rawObj)
    {
        var rawJson = rawObj.GetRawText();
        return kind switch
        {
            "Namespace" => KubernetesMappers.MapNamespace(KubernetesJson.Deserialize<V1Namespace>(rawJson)),
            "Node" => KubernetesMappers.MapNodeSummary(KubernetesJson.Deserialize<V1Node>(rawJson)),
            "Pod" => KubernetesMappers.MapPodSummary(KubernetesJson.Deserialize<V1Pod>(rawJson)),
            "Deployment" => KubernetesMappers.MapDeploymentSummary(KubernetesJson.Deserialize<V1Deployment>(rawJson)),
            "Service" => KubernetesMappers.MapServiceSummary(KubernetesJson.Deserialize<V1Service>(rawJson)),
            "Ingress" => KubernetesMappers.MapIngressSummary(KubernetesJson.Deserialize<V1Ingress>(rawJson)),
            "Event" => KubernetesMappers.MapEvent(KubernetesJson.Deserialize<Corev1Event>(rawJson)),
            _ => throw new InvalidOperationException($"Unsupported watch kind: {kind}")
        };
    }

    private async Task NotifyResyncAsync(UpstreamWatch upstream, string reason)
    {
        foreach (var sub in upstream.Subscribers.Values)
        {
            try
            {
                await _hubContext.Clients.Client(sub.ConnectionId).SendAsync("ResyncRequired", new
                {
                    subscriptionId = sub.SubscriptionId,
                    reason
                });
            }
            catch
            {
                // Ignore disconnected client
            }
        }
    }

    private static bool TryGetResourceVersion(JsonElement obj, out string? rv)
    {
        if (obj.TryGetProperty("metadata", out var meta) &&
            meta.TryGetProperty("resourceVersion", out var rvProp))
        {
            rv = rvProp.GetString();
            return !string.IsNullOrEmpty(rv);
        }

        rv = null;
        return false;
    }

    public void Dispose()
    {
        foreach (var upstream in _upstreams.Values)
        {
            upstream.Cts.Cancel();
            upstream.Cts.Dispose();
        }
        _upstreams.Clear();
        _subscriptions.Clear();
    }

    private sealed record ClientSubscription(
        string SubscriptionId,
        string ConnectionId,
        Guid UserId,
        string UpstreamKey);

    private sealed class UpstreamWatch(
        string key,
        VelaUserContext user,
        string kind,
        string? @namespace,
        string? initialRv,
        string? labelSelector)
    {
        public string Key { get; } = key;
        public VelaUserContext User { get; } = user;
        public string Kind { get; } = kind;
        public string? Namespace { get; } = @namespace;
        public string? InitialResourceVersion { get; } = initialRv;
        public string? LabelSelector { get; } = labelSelector;
        public ConcurrentDictionary<string, ClientSubscription> Subscribers { get; } = new();
        public CancellationTokenSource Cts { get; } = new();
        public Task? Task { get; set; }
    }
}
