using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using k8s.Autorest;
using Microsoft.Extensions.Options;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Configuration;
using Vela.Server.Errors;
using Vela.Server.Kubernetes;

namespace Vela.Server.Logs;

public static class PodLogsEndpoints
{
    private const int DefaultTailLines = 200;
    private const int MaxTailLines = 5000;
    private const int DefaultLimitBytes = 5 * 1024 * 1024;
    private const int MaxLimitBytes = 10 * 1024 * 1024;
    private const int MaxStreamsPerUser = 10;
    private const int MaxGlobalStreams = 100;

    public static IEndpointRouteBuilder MapPodLogsEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/ws/v1/namespaces/{ns}/pods/{name}/logs", StreamPodLogsWebSocketAsync)
            .WithTags("PodLogs");

        endpoints.MapGet("/api/v1/namespaces/{ns}/pods/{name}/logs/download", DownloadPodLogsAsync)
            .WithTags("PodLogs");

        return endpoints;
    }

    private static async Task StreamPodLogsWebSocketAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        StreamLimiter limiter,
        IServiceScopeFactory scopeFactory,
        IHostApplicationLifetime lifetime,
        IOptions<VelaOptions> options,
        string? container = null,
        bool follow = true,
        int? tailLines = null,
        int? sinceSeconds = null,
        bool timestamps = false,
        bool previous = false,
        int? limitBytes = null,
        CancellationToken ct = default)
    {
        if (!httpContext.WebSockets.IsWebSocketRequest)
        {
            httpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }

        var user = httpContext.GetRequiredVelaUser();
        using var ws = await httpContext.WebSockets.AcceptWebSocketAsync();

        var effectiveTail = Math.Clamp(tailLines ?? DefaultTailLines, 1, MaxTailLines);
        var effectiveLimitBytes = Math.Clamp(limitBytes ?? DefaultLimitBytes, 1024, MaxLimitBytes);

        if (sinceSeconds is <= 0)
        {
            await CloseWithErrorAsync(ws, 4000, "BAD_REQUEST", "sinceSeconds must be >= 1.", CancellationToken.None);
            return;
        }

        if (!limiter.TryAcquire("logs", user.UserId, MaxStreamsPerUser, MaxGlobalStreams))
        {
            await CloseWithErrorAsync(ws, 4010, "STREAM_LIMIT_EXCEEDED", "Maximum concurrent log streams exceeded.", CancellationToken.None);
            return;
        }

        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct, lifetime.ApplicationStopping);
        var lastActivity = DateTimeOffset.UtcNow;
        var idleTimeout = TimeSpan.FromSeconds(Math.Max(10, options.Value.LogIdleTimeoutSeconds));

        try
        {
            using var client = k8sFactory.CreateForUser(user);
            HttpOperationResponse<Stream> k8sResp;
            try
            {
                k8sResp = await client.CoreV1.ReadNamespacedPodLogWithHttpMessagesAsync(
                    name,
                    ns,
                    container: string.IsNullOrWhiteSpace(container) ? null : container.Trim(),
                    follow: follow,
                    limitBytes: effectiveLimitBytes,
                    previous: previous,
                    sinceSeconds: sinceSeconds,
                    tailLines: effectiveTail,
                    timestamps: timestamps,
                    cancellationToken: linkedCts.Token);
            }
            catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
            {
                await RecordDeniedAuditAsync(scopeFactory, httpContext, user, ns, name, container, ct);
                await CloseWithErrorAsync(ws, 4003, "K8S_FORBIDDEN", "Kubernetes RBAC denied pods/log.", CancellationToken.None);
                return;
            }
            catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.NotFound)
            {
                await CloseWithErrorAsync(ws, 4004, "K8S_NOT_FOUND", "Pod or container not found.", CancellationToken.None);
                return;
            }
            catch (HttpOperationException ex)
            {
                var status = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
                var code = status == 400 ? 4000 : 4004;
                await CloseWithErrorAsync(ws, code, "K8S_ERROR", $"Kubernetes API returned HTTP {status}.", CancellationToken.None);
                return;
            }

            using (k8sResp)
            await using (var logStream = k8sResp.Body)
            {
                var channel = Channel.CreateBounded<string>(new BoundedChannelOptions(1000)
                {
                    SingleWriter = true,
                    SingleReader = true,
                    FullMode = BoundedChannelFullMode.Wait
                });

                var closeCode = (WebSocketCloseStatus)1000;
                var closeReason = "Stream ended";

                var readerTask = Task.Run(async () =>
                {
                    try
                    {
                        using var sr = new StreamReader(logStream, Encoding.UTF8, detectEncodingFromByteOrderMarks: false, bufferSize: 4096, leaveOpen: true);
                        while (!linkedCts.IsCancellationRequested)
                        {
                            var line = await sr.ReadLineAsync(linkedCts.Token);
                            if (line is null)
                            {
                                break;
                            }
                            lastActivity = DateTimeOffset.UtcNow;
                            await channel.Writer.WriteAsync(line, linkedCts.Token);
                        }
                    }
                    catch (OperationCanceledException)
                    {
                    }
                    finally
                    {
                        channel.Writer.TryComplete();
                    }
                }, linkedCts.Token);

                var wsDrainTask = Task.Run(async () =>
                {
                    var buf = new byte[256];
                    try
                    {
                        while (ws.State == WebSocketState.Open && !linkedCts.IsCancellationRequested)
                        {
                            var res = await ws.ReceiveAsync(buf, linkedCts.Token);
                            if (res.MessageType == WebSocketMessageType.Close)
                            {
                                await linkedCts.CancelAsync();
                                break;
                            }
                            lastActivity = DateTimeOffset.UtcNow;
                        }
                    }
                    catch
                    {
                        await linkedCts.CancelAsync();
                    }
                }, linkedCts.Token);

                var watchdogTask = Task.Run(async () =>
                {
                    try
                    {
                        while (!linkedCts.IsCancellationRequested)
                        {
                            await Task.Delay(TimeSpan.FromSeconds(5), linkedCts.Token);
                            if (DateTimeOffset.UtcNow - lastActivity > idleTimeout)
                            {
                                closeCode = (WebSocketCloseStatus)4008;
                                closeReason = "IDLE_TIMEOUT";
                                await SendErrorFrameAsync(ws, "IDLE_TIMEOUT", "Log stream idle timeout.", CancellationToken.None);
                                if (ws.State == WebSocketState.Open)
                                {
                                    try { await ws.CloseOutputAsync(closeCode, closeReason, CancellationToken.None); } catch { }
                                }
                                await linkedCts.CancelAsync();
                                break;
                            }

                            if (!await SessionValidityHelper.IsSessionActiveAsync(scopeFactory, user.SessionId, linkedCts.Token))
                            {
                                closeCode = (WebSocketCloseStatus)4001;
                                closeReason = "SESSION_EXPIRED";
                                await SendErrorFrameAsync(ws, "SESSION_EXPIRED", "Session expired or revoked.", CancellationToken.None);
                                if (ws.State == WebSocketState.Open)
                                {
                                    try { await ws.CloseOutputAsync(closeCode, closeReason, CancellationToken.None); } catch { }
                                }
                                await linkedCts.CancelAsync();
                                break;
                            }
                        }
                    }
                    catch (OperationCanceledException)
                    {
                    }
                }, linkedCts.Token);

                try
                {
                    await foreach (var line in channel.Reader.ReadAllAsync(linkedCts.Token))
                    {
                        if (ws.State != WebSocketState.Open) break;
                        var bytes = Encoding.UTF8.GetBytes(line);
                        await ws.SendAsync(bytes, WebSocketMessageType.Text, endOfMessage: true, linkedCts.Token);
                    }
                }
                catch (OperationCanceledException)
                {
                }

                if (ws.State == WebSocketState.Open || ws.State == WebSocketState.CloseReceived)
                {
                    try
                    {
                        await ws.CloseOutputAsync(closeCode, closeReason, CancellationToken.None);
                    }
                    catch
                    {
                    }
                }

                await linkedCts.CancelAsync();
                await Task.WhenAll(
                    readerTask.ContinueWith(_ => { }),
                    wsDrainTask.ContinueWith(_ => { }),
                    watchdogTask.ContinueWith(_ => { }));
            }
        }
        finally
        {
            limiter.Release("logs", user.UserId);
        }
    }

    private static async Task<IResult> DownloadPodLogsAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        string? container = null,
        int? tailLines = null,
        int? sinceSeconds = null,
        bool timestamps = false,
        bool previous = false,
        int? limitBytes = null,
        CancellationToken ct = default)
    {
        var user = httpContext.GetRequiredVelaUser();
        var effectiveLimit = Math.Clamp(limitBytes ?? MaxLimitBytes, 1024, MaxLimitBytes);
        int? effectiveTail = tailLines.HasValue ? Math.Clamp(tailLines.Value, 1, 50_000) : null;

        if (sinceSeconds is <= 0)
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "BAD_REQUEST", "sinceSeconds must be >= 1.");
        }

        using var client = k8sFactory.CreateForUser(user);
        try
        {
            var resp = await client.CoreV1.ReadNamespacedPodLogWithHttpMessagesAsync(
                name,
                ns,
                container: string.IsNullOrWhiteSpace(container) ? null : container.Trim(),
                follow: false,
                limitBytes: effectiveLimit,
                previous: previous,
                sinceSeconds: sinceSeconds,
                tailLines: effectiveTail,
                timestamps: timestamps,
                cancellationToken: ct);

            await using var k8sStream = resp.Body;
            using var ms = new MemoryStream();
            await k8sStream.CopyToAsync(ms, ct);
            resp.Dispose();

            var fileName = $"{name}-{(string.IsNullOrWhiteSpace(container) ? "pod" : container.Trim())}.log";
            return Results.File(ms.ToArray(), "text/plain; charset=utf-8", fileName);
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ReadDenied,
                "Pod", ns, name, new { subresource = "log_download", container }, "denied", 403,
                "Kubernetes RBAC denied.", httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task RecordDeniedAuditAsync(
        IServiceScopeFactory scopeFactory,
        HttpContext httpContext,
        VelaUserContext user,
        string ns,
        string name,
        string? container,
        CancellationToken ct)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var audit = scope.ServiceProvider.GetRequiredService<IAuditService>();
        await audit.AppendAsync(new AuditEntryRequest(
            user.UserId, user.Username, user.K8sGroups, AuditActions.ReadDenied,
            "Pod", ns, name, new { subresource = "log", container }, "denied", 403,
            "Kubernetes RBAC denied.", httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
    }

    private static async Task SendErrorFrameAsync(WebSocket ws, string code, string message, CancellationToken ct)
    {
        if (ws.State != WebSocketState.Open) return;
        var payload = JsonSerializer.SerializeToUtf8Bytes(new { type = "error", code, message });
        await ws.SendAsync(payload, WebSocketMessageType.Text, endOfMessage: true, ct);
    }

    private static async Task CloseWithErrorAsync(WebSocket ws, int closeCode, string errorCode, string message, CancellationToken ct)
    {
        await SendErrorFrameAsync(ws, errorCode, message, ct);
        if (ws.State == WebSocketState.Open || ws.State == WebSocketState.CloseReceived)
        {
            await ws.CloseAsync((WebSocketCloseStatus)closeCode, errorCode, ct);
        }
    }
}
