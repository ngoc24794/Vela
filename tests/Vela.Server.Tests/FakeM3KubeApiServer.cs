using System.Collections.Concurrent;
using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace Vela.Server.Tests;

public sealed class FakeM3KubeApiServer : IAsyncDisposable
{
    public sealed record RecordedM3Request(
        string Method,
        string Path,
        string QueryString,
        string? ImpersonateUser,
        IReadOnlyList<string> ImpersonateGroups,
        bool IsWebSocket,
        string? SubProtocol);

    private readonly WebApplication _app;
    public ConcurrentQueue<RecordedM3Request> Requests { get; } = new();
    public ConcurrentQueue<(byte Channel, string Payload)> ExecInboundFrames { get; } = new();
    public string BaseUrl { get; }
    public string KubeconfigPath { get; }

    private FakeM3KubeApiServer(WebApplication app, string baseUrl, string kubeconfigPath)
    {
        _app = app;
        BaseUrl = baseUrl;
        KubeconfigPath = kubeconfigPath;
    }

    public static async Task<FakeM3KubeApiServer> StartAsync()
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");

        var app = builder.Build();
        app.UseWebSockets();

        var state = new FakeM3State();

        app.Map("/{**catchAll}", async context =>
        {
            var req = context.Request;
            var impUser = req.Headers["Impersonate-User"].FirstOrDefault();
            var impGroups = req.Headers["Impersonate-Group"].OfType<string>().ToArray();
            var isWs = context.WebSockets.IsWebSocketRequest;
            var subProto = isWs ? context.WebSockets.WebSocketRequestedProtocols.FirstOrDefault() : null;

            state.Requests.Enqueue(new RecordedM3Request(
                req.Method,
                req.Path.Value ?? "/",
                req.QueryString.Value ?? string.Empty,
                impUser,
                impGroups,
                isWs,
                subProto));

            var path = req.Path.Value ?? "/";

            // Simulate RBAC 403 for restricted user on logs or exec
            if (string.Equals(impUser, "vela:restricted", StringComparison.Ordinal))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                context.Response.ContentType = "application/json";
                await context.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    kind = "Status",
                    apiVersion = "v1",
                    status = "Failure",
                    message = "forbidden",
                    reason = "Forbidden",
                    code = 403
                }));
                return;
            }

            if (path.EndsWith("/log", StringComparison.Ordinal))
            {
                context.Response.StatusCode = StatusCodes.Status200OK;
                context.Response.ContentType = "text/plain";
                await context.Response.WriteAsync("2026-11-20T10:00:00Z line-one\n2026-11-20T10:00:01Z line-two\n");
                await context.Response.Body.FlushAsync();
                return;
            }

            if (path.EndsWith("/exec", StringComparison.Ordinal) && isWs)
            {
                var proto = context.WebSockets.WebSocketRequestedProtocols.Contains("v5.channel.k8s.io")
                    ? "v5.channel.k8s.io"
                    : "v4.channel.k8s.io";

                using var ws = await context.WebSockets.AcceptWebSocketAsync(proto);

                // Send initial stdout (ch 1) and stderr (ch 2) greeting
                await SendK8sFrameAsync(ws, 1, "welcome-stdout\n");
                await SendK8sFrameAsync(ws, 2, "welcome-stderr\n");

                var buf = new byte[4096];
                while (ws.State == WebSocketState.Open && !context.RequestAborted.IsCancellationRequested)
                {
                    WebSocketReceiveResult res;
                    try
                    {
                        res = await ws.ReceiveAsync(buf, context.RequestAborted);
                    }
                    catch
                    {
                        break;
                    }

                    if (res.MessageType == WebSocketMessageType.Close)
                    {
                        break;
                    }

                    if (res.Count > 0)
                    {
                        var ch = buf[0];
                        var text = res.Count > 1 ? Encoding.UTF8.GetString(buf, 1, res.Count - 1) : string.Empty;
                        state.ExecInboundFrames.Enqueue((ch, text));

                        if (ch == 0 && text.Contains("exit", StringComparison.Ordinal))
                        {
                            await ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "exit", CancellationToken.None);
                            break;
                        }
                        if (ch == 0)
                        {
                            await SendK8sFrameAsync(ws, 1, $"echo:{text}");
                        }
                    }
                }
                return;
            }

            context.Response.StatusCode = StatusCodes.Status404NotFound;
        });

        await app.StartAsync();
        var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!;
        var baseUrl = addresses.Addresses.First();

        var kubeconfigPath = Path.Combine(Path.GetTempPath(), $"vela-fake-m3-{Guid.NewGuid():N}.yaml");
        await File.WriteAllTextAsync(kubeconfigPath, $$"""
            apiVersion: v1
            kind: Config
            clusters:
            - name: fake
              cluster:
                server: {{baseUrl}}
            contexts:
            - name: fake-ctx
              context:
                cluster: fake
                user: vela-sa
            current-context: fake-ctx
            users:
            - name: vela-sa
              user:
                token: fake-sa-token-never-leaked
            """);

        var instance = new FakeM3KubeApiServer(app, baseUrl, kubeconfigPath);
        state.Requests = instance.Requests;
        state.ExecInboundFrames = instance.ExecInboundFrames;
        return instance;
    }

    private static Task SendK8sFrameAsync(WebSocket ws, byte channel, string text)
    {
        var textBytes = Encoding.UTF8.GetBytes(text);
        var frame = new byte[1 + textBytes.Length];
        frame[0] = channel;
        Buffer.BlockCopy(textBytes, 0, frame, 1, textBytes.Length);
        return ws.SendAsync(frame, WebSocketMessageType.Binary, endOfMessage: true, CancellationToken.None);
    }

    public async ValueTask DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
        if (File.Exists(KubeconfigPath))
        {
            File.Delete(KubeconfigPath);
        }
    }

    private sealed class FakeM3State
    {
        public ConcurrentQueue<RecordedM3Request> Requests { get; set; } = new();
        public ConcurrentQueue<(byte Channel, string Payload)> ExecInboundFrames { get; set; } = new();
    }
}
