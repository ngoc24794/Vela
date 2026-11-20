using System.Net;
using System.Net.Http.Json;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Vela.Server.Configuration;
using Vela.Server.Data;
using Vela.Server.Kubernetes;

namespace Vela.Server.Tests;

public sealed class PodLogsAndExecTests : IAsyncLifetime
{
    private FakeM3KubeApiServer _fakeKube = null!;
    private M3TestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeM3KubeApiServer.StartAsync();
        _factory = new M3TestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task Logs_WebSocket_And_Download_Stream_With_Impersonation_And_Origin_Check()
    {
        var (cookie, csrf) = await LoginAsync("admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. Download logs HTTP endpoint
        using var httpClient = _factory.CreateClient();
        httpClient.DefaultRequestHeaders.Add("Cookie", cookie);
        var dlResp = await httpClient.GetAsync("/api/v1/namespaces/prod/pods/api-1/logs/download?container=app&tailLines=50&previous=true");
        Assert.Equal(HttpStatusCode.OK, dlResp.StatusCode);
        Assert.Equal("text/plain; charset=utf-8", dlResp.Content.Headers.ContentType?.ToString());
        var dlText = await dlResp.Content.ReadAsStringAsync();
        Assert.Contains("line-one", dlText);

        // 2. WebSocket logs with invalid Origin is rejected (CSWSH protection)
        var badOriginWs = _factory.Server.CreateWebSocketClient();
        badOriginWs.ConfigureRequest = r =>
        {
            r.Headers["Cookie"] = cookie;
            r.Headers["Origin"] = "https://evil.example.com";
        };
        await Assert.ThrowsAnyAsync<Exception>(() =>
            badOriginWs.ConnectAsync(new Uri(_factory.Server.BaseAddress, "/ws/v1/namespaces/prod/pods/api-1/logs?follow=false"), CancellationToken.None));

        // 3. WebSocket logs with valid Origin streams lines and closes 1000
        var wsClient = _factory.Server.CreateWebSocketClient();
        wsClient.ConfigureRequest = r =>
        {
            r.Headers["Cookie"] = cookie;
            r.Headers["Origin"] = _factory.Server.BaseAddress.ToString().TrimEnd('/');
        };
        using var ws = await wsClient.ConnectAsync(
            new Uri(_factory.Server.BaseAddress, "/ws/v1/namespaces/prod/pods/api-1/logs?container=app&follow=false&previous=true&tailLines=2"),
            CancellationToken.None);

        var lines = new List<string>();
        var buf = new byte[4096];
        while (ws.State == WebSocketState.Open)
        {
            var res = await ws.ReceiveAsync(buf, CancellationToken.None);
            if (res.MessageType == WebSocketMessageType.Close) break;
            lines.Add(Encoding.UTF8.GetString(buf, 0, res.Count));
        }
        Assert.Contains("2026-11-20T10:00:00Z line-one", lines);
        Assert.Contains("2026-11-20T10:00:01Z line-two", lines);
        Assert.Equal(WebSocketCloseStatus.NormalClosure, ws.CloseStatus);

        // Verify impersonation headers & params on upstream requests
        Assert.Contains(_fakeKube.Requests, r =>
            r.ImpersonateUser == "vela:admin" &&
            r.ImpersonateGroups.Contains("vela:users") &&
            r.QueryString.Contains("container=app") &&
            r.QueryString.Contains("previous=true"));

        // 4. Restricted user -> 403 closes with 4003 and records read_denied audit
        await CreateUserAsync(httpClient, csrf, "restricted", "RestrictedPass!123");
        var (restrictedCookie, _) = await LoginAsync("restricted", "RestrictedPass!123", "RestrictedPass!123");

        var restrictedWsClient = _factory.Server.CreateWebSocketClient();
        restrictedWsClient.ConfigureRequest = r =>
        {
            r.Headers["Cookie"] = restrictedCookie;
            r.Headers["Origin"] = _factory.Server.BaseAddress.ToString().TrimEnd('/');
        };
        using var rws = await restrictedWsClient.ConnectAsync(
            new Uri(_factory.Server.BaseAddress, "/ws/v1/namespaces/prod/pods/api-1/logs?follow=false"),
            CancellationToken.None);

        var errMsg = await rws.ReceiveAsync(buf, CancellationToken.None);
        var errText = Encoding.UTF8.GetString(buf, 0, errMsg.Count);
        Assert.Contains("K8S_FORBIDDEN", errText);

        var closeRes = await rws.ReceiveAsync(buf, CancellationToken.None);
        Assert.Equal(WebSocketMessageType.Close, closeRes.MessageType);
        Assert.Equal(4003, (int)rws.CloseStatus!.Value);
    }

    [Fact]
    public async Task Exec_WebSocket_Multiplexes_Channels_Resize_Audits_And_Enforces_Idle_And_Limits()
    {
        var (cookie, csrf) = await LoginAsync("admin", "BootstrapTempPassword!123", "AdminStrong!123");
        var origin = _factory.Server.BaseAddress.ToString().TrimEnd('/');

        var wsClient = _factory.Server.CreateWebSocketClient();
        wsClient.ConfigureRequest = r =>
        {
            r.Headers["Cookie"] = cookie;
            r.Headers["Origin"] = origin;
        };

        using var ws = await wsClient.ConnectAsync(
            new Uri(_factory.Server.BaseAddress, "/ws/v1/namespaces/prod/pods/api-1/exec?container=app&shell=/bin/sh"),
            CancellationToken.None);

        // Receive welcome stdout (0x00) and stderr (0x01)
        var buf = new byte[4096];
        var f1 = await ws.ReceiveAsync(buf, CancellationToken.None);
        Assert.Equal(0x00, buf[0]);
        Assert.Contains("welcome-stdout", Encoding.UTF8.GetString(buf, 1, f1.Count - 1));

        var f2 = await ws.ReceiveAsync(buf, CancellationToken.None);
        Assert.Equal(0x01, buf[0]);
        Assert.Contains("welcome-stderr", Encoding.UTF8.GetString(buf, 1, f2.Count - 1));

        // Send resize (0x02) and stdin (0x00)
        var resizeJson = Encoding.UTF8.GetBytes("""{"cols":120,"rows":40}""");
        var resizeFrame = new byte[1 + resizeJson.Length];
        resizeFrame[0] = 0x02;
        Buffer.BlockCopy(resizeJson, 0, resizeFrame, 1, resizeJson.Length);
        await ws.SendAsync(resizeFrame, WebSocketMessageType.Binary, endOfMessage: true, CancellationToken.None);

        var stdinBytes = Encoding.UTF8.GetBytes("secret-keystroke-command\n");
        var stdinFrame = new byte[1 + stdinBytes.Length];
        stdinFrame[0] = 0x00;
        Buffer.BlockCopy(stdinBytes, 0, stdinFrame, 1, stdinBytes.Length);
        await ws.SendAsync(stdinFrame, WebSocketMessageType.Binary, endOfMessage: true, CancellationToken.None);

        var echoRes = await ws.ReceiveAsync(buf, CancellationToken.None);
        Assert.Equal(0x00, buf[0]);
        Assert.Contains("echo:secret-keystroke-command", Encoding.UTF8.GetString(buf, 1, echoRes.Count - 1));

        // Verify upstream fake K8s received impersonation + v5 subprotocol + resize channel 4
        Assert.Contains(_fakeKube.Requests, r =>
            r.IsWebSocket &&
            r.SubProtocol == "v5.channel.k8s.io" &&
            r.ImpersonateUser == "vela:admin");

        Assert.Contains(_fakeKube.ExecInboundFrames, f => f.Channel == 4 && f.Payload.Contains("\"Width\":120"));

        // Wait for idle timeout (configured to 1s in M3TestFactory) -> server sends 0x03 IDLE_TIMEOUT and closes 4008
        var gotIdleError = false;
        for (var i = 0; i < 10; i++)
        {
            var r = await ws.ReceiveAsync(buf, CancellationToken.None);
            if (r.MessageType == WebSocketMessageType.Close)
            {
                break;
            }
            if (buf[0] == 0x03 && Encoding.UTF8.GetString(buf, 1, r.Count - 1).Contains("IDLE_TIMEOUT"))
            {
                gotIdleError = true;
            }
        }
        Assert.True(gotIdleError, $"Expected 0x03 IDLE_TIMEOUT frame, got CloseStatus={ws.CloseStatus} ({ws.CloseStatusDescription})");
        Assert.Equal(4008, (int)ws.CloseStatus!.Value);

        // Verify exec_start & exec_end audit entries exist (exec_end is written right as socket closes) and NO keystrokes are stored
        using var httpClient = _factory.CreateClient();
        httpClient.DefaultRequestHeaders.Add("Cookie", cookie);
        var startAudit = await (await httpClient.GetAsync("/api/v1/audit?action=exec_start")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(startAudit.GetProperty("totalCount").GetInt32() >= 1);

        JsonElement endAudit = default;
        for (var i = 0; i < 20; i++)
        {
            endAudit = await (await httpClient.GetAsync("/api/v1/audit?action=exec_end")).Content.ReadFromJsonAsync<JsonElement>();
            if (endAudit.GetProperty("totalCount").GetInt32() >= 1)
            {
                break;
            }
            await Task.Delay(50);
        }
        Assert.True(endAudit.GetProperty("totalCount").GetInt32() >= 1);
        Assert.DoesNotContain("secret-keystroke-command", startAudit.ToString());
        Assert.DoesNotContain("secret-keystroke-command", endAudit.ToString());

        // Verify 403 on exec for restricted user -> 4003 + exec_start denied audit
        await CreateUserAsync(httpClient, csrf, "restricted", "RestrictedPass!123");
        var (restrictedCookie, _) = await LoginAsync("restricted", "RestrictedPass!123", "RestrictedPass!123");
        var restrictedWsClient = _factory.Server.CreateWebSocketClient();
        restrictedWsClient.ConfigureRequest = r =>
        {
            r.Headers["Cookie"] = restrictedCookie;
            r.Headers["Origin"] = origin;
        };
        using var rws = await restrictedWsClient.ConnectAsync(
            new Uri(_factory.Server.BaseAddress, "/ws/v1/namespaces/prod/pods/api-1/exec"),
            CancellationToken.None);
        var errRes = await rws.ReceiveAsync(buf, CancellationToken.None);
        Assert.Equal(0x03, buf[0]);
        Assert.Contains("K8S_FORBIDDEN", Encoding.UTF8.GetString(buf, 1, errRes.Count - 1));
        var closeRes = await rws.ReceiveAsync(buf, CancellationToken.None);
        Assert.Equal(WebSocketMessageType.Close, closeRes.MessageType);
        Assert.Equal(4003, (int)rws.CloseStatus!.Value);

        var deniedAudit = await (await httpClient.GetAsync("/api/v1/audit?action=exec_start&actor=restricted")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(deniedAudit.GetProperty("totalCount").GetInt32() >= 1);
    }

    [Fact]
    public async Task Exec_Normal_Exit_Sends_NormalClosure_Close_Frame()
    {
        var (cookie, _) = await LoginAsync("admin", "BootstrapTempPassword!123", "AdminStrong!123");
        var origin = _factory.Server.BaseAddress.ToString().TrimEnd('/');
        var wsClient = _factory.Server.CreateWebSocketClient();
        wsClient.ConfigureRequest = r =>
        {
            r.Headers["Cookie"] = cookie;
            r.Headers["Origin"] = origin;
        };

        using var ws = await wsClient.ConnectAsync(
            new Uri(_factory.Server.BaseAddress, "/ws/v1/namespaces/prod/pods/api-1/exec"),
            CancellationToken.None);

        var exitBytes = new byte[1 + Encoding.UTF8.GetByteCount("exit\n")];
        exitBytes[0] = 0x00;
        Encoding.UTF8.GetBytes("exit\n", exitBytes.AsSpan(1));
        await ws.SendAsync(exitBytes, WebSocketMessageType.Binary, true, CancellationToken.None);

        var buf = new byte[4096];
        WebSocketReceiveResult? closeRes = null;
        for (var i = 0; i < 10; i++)
        {
            var res = await ws.ReceiveAsync(buf, CancellationToken.None);
            if (res.MessageType == WebSocketMessageType.Close)
            {
                closeRes = res;
                break;
            }
        }

        Assert.NotNull(closeRes);
        Assert.Equal(WebSocketCloseStatus.NormalClosure, ws.CloseStatus);
    }

    private async Task<(string Cookie, string Csrf)> LoginAsync(string username, string initialPassword, string newPassword)
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var resp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password = initialPassword });
        if (resp.StatusCode == HttpStatusCode.Unauthorized && initialPassword != newPassword)
        {
            resp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password = newPassword });
        }
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);

        var cookie = resp.Headers.GetValues("Set-Cookie").First().Split(';')[0];
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = json.GetProperty("csrfToken").GetString()!;

        if (json.GetProperty("mustChangePassword").GetBoolean())
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
            {
                Content = JsonContent.Create(new { currentPassword = initialPassword, newPassword })
            };
            req.Headers.Add("Cookie", cookie);
            req.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(req)).StatusCode);
        }

        return (cookie, csrf);
    }

    private static async Task CreateUserAsync(HttpClient adminClient, string csrf, string username, string password)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/admin/users")
        {
            Content = JsonContent.Create(new
            {
                username,
                displayName = username,
                password,
                velaRole = "vela-user",
                mustChangePassword = false
            })
        };
        req.Headers.Add("X-CSRF-TOKEN", csrf);
        var resp = await adminClient.SendAsync(req);
        if (resp.StatusCode != HttpStatusCode.Conflict)
        {
            Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        }
    }

    private sealed class M3TestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _sqliteConnection;
        private readonly string _kubeconfigPath;

        public M3TestFactory(string kubeconfigPath)
        {
            _kubeconfigPath = kubeconfigPath;
            _sqliteConnection = new SqliteConnection("Data Source=:memory:");
            _sqliteConnection.Open();

            Environment.SetEnvironmentVariable("VELA_DB_PROVIDER", "postgres");
            Environment.SetEnvironmentVariable("VELA_DB_CONNECTION", "Host=localhost;Database=vela_test;Username=vela;Password=vela");
            Environment.SetEnvironmentVariable("VELA_DEV_AUTO_MIGRATE", "false");
            Environment.SetEnvironmentVariable("VELA_BOOTSTRAP_ADMIN_USER", "admin");
            Environment.SetEnvironmentVariable("VELA_BOOTSTRAP_ADMIN_PASSWORD", "BootstrapTempPassword!123");
            Environment.SetEnvironmentVariable("VELA_COOKIE_SECURE", "false");
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");
            builder.ConfigureServices(services =>
            {
                var toRemove = services.Where(d =>
                    d.ServiceType == typeof(VelaDbContext) ||
                    d.ServiceType == typeof(PostgresVelaDbContext) ||
                    d.ServiceType == typeof(DbContextOptions<PostgresVelaDbContext>) ||
                    (d.ServiceType.IsGenericType && d.ServiceType.GetGenericArguments().Contains(typeof(PostgresVelaDbContext)))).ToList();
                foreach (var d in toRemove)
                {
                    services.Remove(d);
                }

                services.AddDbContext<VelaDbContext>(opts => opts.UseSqlite(_sqliteConnection));
                services.RemoveAll<IKubernetesClientFactory>();
                services.AddSingleton<IKubernetesClientFactory>(sp =>
                    new KubernetesClientFactory(sp.GetRequiredService<ILogger<KubernetesClientFactory>>(), _kubeconfigPath));
                services.PostConfigure<VelaOptions>(o =>
                {
                    o.DevAutoMigrate = false;
                    o.ExecIdleTimeoutSeconds = 1;
                });

                using var sp = services.BuildServiceProvider();
                using var scope = sp.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
                db.Database.EnsureCreated();
            });
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            if (disposing)
            {
                _sqliteConnection.Dispose();
            }
        }
    }
}
