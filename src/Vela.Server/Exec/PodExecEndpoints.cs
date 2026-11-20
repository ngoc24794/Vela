using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using k8s.Autorest;
using Microsoft.Extensions.Options;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Configuration;
using Vela.Server.Kubernetes;
using Vela.Server.Logs;

namespace Vela.Server.Exec;

public static class PodExecEndpoints
{
    private const int MaxExecPerUser = 5;
    private const int MaxGlobalExec = 50;

    private static readonly string[] AllowedShells = ["/bin/sh", "/bin/bash", "/bin/ash"];

    public static IEndpointRouteBuilder MapPodExecEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/ws/v1/namespaces/{ns}/pods/{name}/exec", ExecPodWebSocketAsync)
            .WithTags("PodExec");

        return endpoints;
    }

    private static async Task ExecPodWebSocketAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        StreamLimiter limiter,
        IServiceScopeFactory scopeFactory,
        IHostApplicationLifetime lifetime,
        IOptions<VelaOptions> options,
        string? container = null,
        string? shell = null,
        CancellationToken ct = default)
    {
        if (!httpContext.WebSockets.IsWebSocketRequest)
        {
            httpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }

        var user = httpContext.GetRequiredVelaUser();
        using var clientWs = await httpContext.WebSockets.AcceptWebSocketAsync();

        var requestedShell = string.IsNullOrWhiteSpace(shell) ? "/bin/sh" : shell.Trim();
        if (!AllowedShells.Contains(requestedShell, StringComparer.Ordinal))
        {
            await CloseWithControlErrorAsync(clientWs, 4000, "BAD_REQUEST", $"Shell '{requestedShell}' is not allowed.", CancellationToken.None);
            return;
        }

        if (!limiter.TryAcquire("exec", user.UserId, MaxExecPerUser, MaxGlobalExec))
        {
            await CloseWithControlErrorAsync(clientWs, 4010, "EXEC_LIMIT_EXCEEDED", "Maximum concurrent exec sessions exceeded.", CancellationToken.None);
            return;
        }

        var startTime = DateTimeOffset.UtcNow;
        var closeReason = "normal_exit";
        var closeStatus = (WebSocketCloseStatus)1000;
        var effectiveContainer = string.IsNullOrWhiteSpace(container) ? null : container.Trim();
        var clientIp = httpContext.Connection.RemoteIpAddress?.ToString();

        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(ct, lifetime.ApplicationStopping);

        try
        {
            var pathAndQuery = BuildExecPathAndQuery(ns, name, effectiveContainer, requestedShell);
            WebSocket k8sWs;
            try
            {
                k8sWs = await k8sFactory.OpenExecWebSocketAsync(user, pathAndQuery, linkedCts.Token);
            }
            catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
            {
                await AppendAuditAsync(scopeFactory, user, AuditActions.ExecStart, ns, name,
                    new { container = effectiveContainer, shell = requestedShell, impersonatedUser = user.ImpersonatedUser },
                    "denied", 403, "Kubernetes RBAC denied pods/exec.", clientIp, httpContext.TraceIdentifier);
                await CloseWithControlErrorAsync(clientWs, 4003, "K8S_FORBIDDEN", "Kubernetes RBAC denied pods/exec.", CancellationToken.None);
                return;
            }
            catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.NotFound)
            {
                await AppendAuditAsync(scopeFactory, user, AuditActions.ExecStart, ns, name,
                    new { container = effectiveContainer, shell = requestedShell, impersonatedUser = user.ImpersonatedUser },
                    "error", 404, "Pod or container not found.", clientIp, httpContext.TraceIdentifier);
                await CloseWithControlErrorAsync(clientWs, 4004, "K8S_NOT_FOUND", "Pod or container not found.", CancellationToken.None);
                return;
            }
            catch (Exception ex)
            {
                await AppendAuditAsync(scopeFactory, user, AuditActions.ExecStart, ns, name,
                    new { container = effectiveContainer, shell = requestedShell, impersonatedUser = user.ImpersonatedUser },
                    "error", null, ex.Message, clientIp, httpContext.TraceIdentifier);
                await CloseWithControlErrorAsync(clientWs, 4000, "EXEC_CONNECT_FAILED", "Failed to connect to pod exec.", CancellationToken.None);
                return;
            }

            await AppendAuditAsync(scopeFactory, user, AuditActions.ExecStart, ns, name,
                new { container = effectiveContainer, shell = requestedShell, impersonatedUser = user.ImpersonatedUser },
                "success", null, null, clientIp, httpContext.TraceIdentifier);

            using (k8sWs)
            {
                var lastActivity = DateTimeOffset.UtcNow;
                var idleTimeout = TimeSpan.FromSeconds(Math.Max(1, options.Value.ExecIdleTimeoutSeconds));
                var maxDuration = TimeSpan.FromSeconds(Math.Max(5, options.Value.ExecMaxDurationSeconds));

                // Pump K8s -> Browser
                var k8sToClient = Task.Run(async () =>
                {
                    var buffer = new byte[8192];
                    try
                    {
                        while (k8sWs.State == WebSocketState.Open && clientWs.State == WebSocketState.Open && !linkedCts.IsCancellationRequested)
                        {
                            var result = await k8sWs.ReceiveAsync(buffer, linkedCts.Token);
                            if (result.MessageType == WebSocketMessageType.Close)
                            {
                                break;
                            }

                            if (result.Count == 0) continue;
                            lastActivity = DateTimeOffset.UtcNow;

                            var channel = buffer[0];
                            var payloadLen = result.Count - 1;
                            if (payloadLen <= 0) continue;

                            if (channel == 1) // K8s stdout -> Browser 0x00
                            {
                                var frame = new byte[1 + payloadLen];
                                frame[0] = 0x00;
                                Buffer.BlockCopy(buffer, 1, frame, 1, payloadLen);
                                await clientWs.SendAsync(frame, WebSocketMessageType.Binary, result.EndOfMessage, linkedCts.Token);
                            }
                            else if (channel == 2) // K8s stderr -> Browser 0x01
                            {
                                var frame = new byte[1 + payloadLen];
                                frame[0] = 0x01;
                                Buffer.BlockCopy(buffer, 1, frame, 1, payloadLen);
                                await clientWs.SendAsync(frame, WebSocketMessageType.Binary, result.EndOfMessage, linkedCts.Token);
                            }
                            else if (channel == 3) // K8s error/status -> Browser 0x03
                            {
                                var msgText = Encoding.UTF8.GetString(buffer, 1, payloadLen);
                                await SendControlErrorAsync(clientWs, "EXEC_STATUS", msgText, linkedCts.Token);
                            }
                        }
                    }
                    catch (OperationCanceledException)
                    {
                    }
                    catch
                    {
                        closeReason = "upstream_closed";
                    }
                    finally
                    {
                        if (clientWs.State == WebSocketState.Open || clientWs.State == WebSocketState.CloseReceived)
                        {
                            try { await clientWs.CloseOutputAsync(closeStatus, closeReason, CancellationToken.None); } catch { }
                        }
                        await linkedCts.CancelAsync();
                    }
                }, linkedCts.Token);

                // Pump Browser -> K8s
                var clientToK8s = Task.Run(async () =>
                {
                    var buffer = new byte[8192];
                    try
                    {
                        while (clientWs.State == WebSocketState.Open && k8sWs.State == WebSocketState.Open && !linkedCts.IsCancellationRequested)
                        {
                            var result = await clientWs.ReceiveAsync(buffer, linkedCts.Token);
                            if (result.MessageType == WebSocketMessageType.Close)
                            {
                                closeReason = "client_disconnected";
                                break;
                            }

                            if (result.Count == 0) continue;
                            lastActivity = DateTimeOffset.UtcNow;

                            var prefix = buffer[0];
                            if (prefix == 0x00 && result.Count > 1) // stdin -> K8s channel 0
                            {
                                var k8sFrame = new byte[result.Count];
                                k8sFrame[0] = 0x00;
                                Buffer.BlockCopy(buffer, 1, k8sFrame, 1, result.Count - 1);
                                await k8sWs.SendAsync(k8sFrame, WebSocketMessageType.Binary, result.EndOfMessage, linkedCts.Token);
                            }
                            else if (prefix == 0x02 && result.Count > 1) // resize -> K8s channel 4
                            {
                                if (TryTranslateResizeFrame(buffer.AsSpan(1, result.Count - 1), out var k8sResizeBytes))
                                {
                                    var k8sFrame = new byte[1 + k8sResizeBytes.Length];
                                    k8sFrame[0] = 0x04;
                                    Buffer.BlockCopy(k8sResizeBytes, 0, k8sFrame, 1, k8sResizeBytes.Length);
                                    await k8sWs.SendAsync(k8sFrame, WebSocketMessageType.Binary, endOfMessage: true, linkedCts.Token);
                                }
                            }
                        }
                    }
                    catch (OperationCanceledException)
                    {
                    }
                    catch
                    {
                        closeReason = "client_disconnected";
                    }
                    finally
                    {
                        await linkedCts.CancelAsync();
                    }
                }, linkedCts.Token);

                // Watchdog for idle timeout, max duration, and session revocation/expiry
                var watchdog = Task.Run(async () =>
                {
                    try
                    {
                        var checkInterval = idleTimeout < TimeSpan.FromSeconds(5)
                            ? TimeSpan.FromMilliseconds(200)
                            : TimeSpan.FromSeconds(5);

                        while (!linkedCts.IsCancellationRequested)
                        {
                            await Task.Delay(checkInterval, linkedCts.Token);
                            var now = DateTimeOffset.UtcNow;

                            if (now - startTime > maxDuration)
                            {
                                closeStatus = (WebSocketCloseStatus)4009;
                                closeReason = "max_duration_exceeded";
                                await SendControlErrorAsync(clientWs, "MAX_DURATION_EXCEEDED", "Maximum exec session duration reached.", CancellationToken.None);
                                if (clientWs.State == WebSocketState.Open)
                                {
                                    try { await clientWs.CloseOutputAsync(closeStatus, closeReason, CancellationToken.None); } catch { }
                                }
                                await linkedCts.CancelAsync();
                                break;
                            }

                            if (now - lastActivity > idleTimeout)
                            {
                                closeStatus = (WebSocketCloseStatus)4008;
                                closeReason = "idle_timeout";
                                await SendControlErrorAsync(clientWs, "IDLE_TIMEOUT", "Exec session closed due to inactivity.", CancellationToken.None);
                                if (clientWs.State == WebSocketState.Open)
                                {
                                    try { await clientWs.CloseOutputAsync(closeStatus, closeReason, CancellationToken.None); } catch { }
                                }
                                await linkedCts.CancelAsync();
                                break;
                            }

                            if (!await SessionValidityHelper.IsSessionActiveAsync(scopeFactory, user.SessionId, linkedCts.Token))
                            {
                                closeStatus = (WebSocketCloseStatus)4001;
                                closeReason = "session_expired";
                                await SendControlErrorAsync(clientWs, "SESSION_EXPIRED", "Session expired or revoked.", CancellationToken.None);
                                if (clientWs.State == WebSocketState.Open)
                                {
                                    try { await clientWs.CloseOutputAsync(closeStatus, closeReason, CancellationToken.None); } catch { }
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

                await Task.WhenAll(
                    k8sToClient.ContinueWith(_ => { }),
                    clientToK8s.ContinueWith(_ => { }),
                    watchdog.ContinueWith(_ => { }));

                if (k8sWs.State == WebSocketState.Open)
                {
                    try { await k8sWs.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "Session ended", CancellationToken.None); } catch { }
                }

                if (clientWs.State == WebSocketState.Open || clientWs.State == WebSocketState.CloseReceived)
                {
                    try { await clientWs.CloseOutputAsync(closeStatus, closeReason, CancellationToken.None); } catch { }
                }

                var durationSeconds = Math.Round((DateTimeOffset.UtcNow - startTime).TotalSeconds, 2);
                await AppendAuditAsync(scopeFactory, user, AuditActions.ExecEnd, ns, name,
                    new
                    {
                        container = effectiveContainer,
                        shell = requestedShell,
                        impersonatedUser = user.ImpersonatedUser,
                        durationSeconds,
                        closeReason
                    },
                    "success", null, null, clientIp, httpContext.TraceIdentifier);
            }
        }
        finally
        {
            limiter.Release("exec", user.UserId);
        }
    }

    private static string BuildExecPathAndQuery(string ns, string name, string? container, string shell)
    {
        var query = new List<string>
        {
            $"command={Uri.EscapeDataString(shell)}",
            "stdin=true",
            "stdout=true",
            "stderr=true",
            "tty=true"
        };
        if (!string.IsNullOrEmpty(container))
        {
            query.Add($"container={Uri.EscapeDataString(container)}");
        }

        return $"/api/v1/namespaces/{Uri.EscapeDataString(ns)}/pods/{Uri.EscapeDataString(name)}/exec?{string.Join("&", query)}";
    }

    private static bool TryTranslateResizeFrame(ReadOnlySpan<byte> jsonBytes, out byte[] k8sResizeBytes)
    {
        k8sResizeBytes = [];
        try
        {
            using var doc = JsonDocument.Parse(jsonBytes.ToArray());
            var root = doc.RootElement;
            if (!root.TryGetProperty("cols", out var colsProp) || !root.TryGetProperty("rows", out var rowsProp))
            {
                return false;
            }

            var cols = Math.Clamp(colsProp.GetInt32(), 1, 500);
            var rows = Math.Clamp(rowsProp.GetInt32(), 1, 500);
            k8sResizeBytes = JsonSerializer.SerializeToUtf8Bytes(new { Width = cols, Height = rows });
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static async Task AppendAuditAsync(
        IServiceScopeFactory scopeFactory,
        VelaUserContext user,
        string action,
        string ns,
        string name,
        object summary,
        string status,
        int? k8sStatusCode,
        string? errorMessage,
        string? clientIp,
        string correlationId)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var audit = scope.ServiceProvider.GetRequiredService<IAuditService>();
        await audit.AppendAsync(new AuditEntryRequest(
            user.UserId, user.Username, user.K8sGroups, action,
            "Pod", ns, name, summary, status, k8sStatusCode, errorMessage, clientIp, correlationId));
    }

    private static async Task SendControlErrorAsync(WebSocket ws, string code, string message, CancellationToken ct)
    {
        if (ws.State != WebSocketState.Open) return;
        var json = JsonSerializer.SerializeToUtf8Bytes(new { code, message });
        var frame = new byte[1 + json.Length];
        frame[0] = 0x03;
        Buffer.BlockCopy(json, 0, frame, 1, json.Length);
        await ws.SendAsync(frame, WebSocketMessageType.Binary, endOfMessage: true, ct);
    }

    private static async Task CloseWithControlErrorAsync(WebSocket ws, int closeCode, string code, string message, CancellationToken ct)
    {
        try
        {
            await SendControlErrorAsync(ws, code, message, ct);
            if (ws.State == WebSocketState.Open || ws.State == WebSocketState.CloseReceived)
            {
                await ws.CloseOutputAsync((WebSocketCloseStatus)closeCode, code, ct);
            }
        }
        catch (WebSocketException)
        {
            // Peer already closed before close handshake completed.
        }
    }
}
