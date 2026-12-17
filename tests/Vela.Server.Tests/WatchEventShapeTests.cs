using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Vela.Server.Configuration;
using Vela.Server.Data;
using Vela.Server.Kubernetes;

namespace Vela.Server.Tests;

public sealed class WatchEventShapeTests : IAsyncLifetime
{
    private FakeWatchShapeServer _fakeKube = null!;
    private WatchShapeFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeWatchShapeServer.StartAsync();
        _factory = new WatchShapeFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Theory]
    [InlineData("Namespace", null, "/api/v1/namespaces")]
    [InlineData("Node", null, "/api/v1/nodes")]
    [InlineData("Pod", "prod", "/api/v1/namespaces/prod/pods")]
    [InlineData("Deployment", "prod", "/api/v1/namespaces/prod/deployments")]
    [InlineData("Service", "prod", "/api/v1/namespaces/prod/services")]
    [InlineData("Ingress", "prod", "/api/v1/namespaces/prod/ingresses")]
    [InlineData("Event", "prod", "/api/v1/events?namespace=prod")]
    public async Task Watch_ResourceEvent_Object_Deeply_Matches_Rest_List_Item_For_Every_Kind(
        string kind,
        string? ns,
        string listPath)
    {
        var cookie = await LoginAndGetCookieAsync();

        // 1. Fetch REST list item
        using var http = _factory.CreateClient();
        http.DefaultRequestHeaders.Add("Cookie", cookie);
        var listResp = await http.GetAsync(listPath);
        Assert.Equal(HttpStatusCode.OK, listResp.StatusCode);
        var listJson = JsonNode.Parse(await listResp.Content.ReadAsStringAsync())!;
        var listItem = listJson["items"]!.AsArray().Single()!;

        // 2. Connect SignalR and receive ADDED + DELETED watch events for the exact same resource
        var events = new ConcurrentQueue<JsonElement>();
        await using var hub = new HubConnectionBuilder()
            .WithUrl(new Uri(_factory.Server.BaseAddress, "/hubs/watch"), opts =>
            {
                opts.HttpMessageHandlerFactory = _ => _factory.Server.CreateHandler();
                opts.Transports = HttpTransportType.ServerSentEvents;
                opts.Headers["Cookie"] = cookie;
            })
            .Build();

        hub.On<JsonElement>("ResourceEvent", ev => events.Enqueue(ev));
        await hub.StartAsync();

        var subId = await hub.InvokeAsync<string>("Subscribe", kind, ns, "100", null);
        for (var i = 0; i < 30 && events.Count < 2; i++)
        {
            await Task.Delay(100);
        }

        var received = events.ToArray();
        Assert.Equal(2, received.Length);
        Assert.Equal("Added", received[0].GetProperty("type").GetString());
        Assert.Equal("Deleted", received[1].GetProperty("type").GetString());

        var addedObj = JsonNode.Parse(received[0].GetProperty("object").GetRawText())!;
        var deletedObj = JsonNode.Parse(received[1].GetProperty("object").GetRawText())!;

        // Deep equality: identical property names & values as REST list item
        Assert.True(JsonNode.DeepEquals(listItem, addedObj),
            $"Watch Added shape mismatch for {kind}.\nList:  {listItem.ToJsonString()}\nWatch: {addedObj.ToJsonString()}");
        Assert.True(JsonNode.DeepEquals(listItem, deletedObj),
            $"Watch Deleted shape mismatch for {kind}.\nList:  {listItem.ToJsonString()}\nWatch: {deletedObj.ToJsonString()}");

        if (kind == "Deployment")
        {
            Assert.Equal(3, addedObj["replicas"]!.GetValue<int>());
            Assert.Equal(3, addedObj["readyReplicas"]!.GetValue<int>());
            Assert.Equal("ghcr.io/vela/api:v2", addedObj["images"]![0]!.GetValue<string>());
            Assert.Equal(7, addedObj["generation"]!.GetValue<long>());
            Assert.Equal(7, listItem["generation"]!.GetValue<long>());
        }

        await hub.InvokeAsync("Unsubscribe", subId);
    }

    [Fact]
    public async Task Watch_Rejects_Unsupported_Kind_And_Allows_Secret()
    {
        var cookie = await LoginAndGetCookieAsync();
        await using var hub = new HubConnectionBuilder()
            .WithUrl(new Uri(_factory.Server.BaseAddress, "/hubs/watch"), opts =>
            {
                opts.HttpMessageHandlerFactory = _ => _factory.Server.CreateHandler();
                opts.Transports = HttpTransportType.ServerSentEvents;
                opts.Headers["Cookie"] = cookie;
            })
            .Build();

        await hub.StartAsync();
        var ex = await Assert.ThrowsAsync<HubException>(() => hub.InvokeAsync<string>("Subscribe", "UnknownKind", "prod", null, null));
        Assert.Contains("UNSUPPORTED_KIND", ex.Message);

        var secretSubId = await hub.InvokeAsync<string>("Subscribe", "Secret", "prod", null, null);
        Assert.False(string.IsNullOrWhiteSpace(secretSubId));
        await hub.InvokeAsync("Unsubscribe", secretSubId);
    }

    private async Task<string> LoginAndGetCookieAsync()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        var resp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "BootstrapTempPassword!123" });
        if (resp.StatusCode == HttpStatusCode.Unauthorized)
        {
            resp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "AdminStrong!123" });
        }
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);

        var cookie = resp.Headers.GetValues("Set-Cookie").First().Split(';')[0];
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = json.GetProperty("csrfToken").GetString()!;

        if (json.GetProperty("mustChangePassword").GetBoolean())
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
            {
                Content = JsonContent.Create(new { currentPassword = "BootstrapTempPassword!123", newPassword = "AdminStrong!123" })
            };
            req.Headers.Add("Cookie", cookie);
            req.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(req)).StatusCode);
        }

        return cookie;
    }

    private sealed class FakeWatchShapeServer : IAsyncDisposable
    {
        private readonly WebApplication _app;
        public string KubeconfigPath { get; }

        private FakeWatchShapeServer(WebApplication app, string kubeconfigPath)
        {
            _app = app;
            KubeconfigPath = kubeconfigPath;
        }

        public static async Task<FakeWatchShapeServer> StartAsync()
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            var app = builder.Build();

            app.Map("/{**catchAll}", async context =>
            {
                var path = context.Request.Path.Value ?? "/";
                var isWatch = string.Equals(context.Request.Query["watch"], "true", StringComparison.OrdinalIgnoreCase);
                context.Response.ContentType = "application/json";

                var rawItem = GetRawObjectForPath(path);
                if (rawItem is null)
                {
                    context.Response.StatusCode = 404;
                    return;
                }

                if (isWatch)
                {
                    var added = JsonSerializer.Serialize(new { type = "ADDED", @object = rawItem });
                    var deleted = JsonSerializer.Serialize(new { type = "DELETED", @object = rawItem });
                    await context.Response.WriteAsync(added + "\n", Encoding.UTF8);
                    await context.Response.WriteAsync(deleted + "\n", Encoding.UTF8);
                    await context.Response.Body.FlushAsync();
                    try { await Task.Delay(TimeSpan.FromSeconds(5), context.RequestAborted); } catch (OperationCanceledException) { }
                    return;
                }

                var listJson = JsonSerializer.Serialize(new
                {
                    apiVersion = "v1",
                    kind = "List",
                    metadata = new { resourceVersion = "100" },
                    items = new[] { rawItem }
                });
                await context.Response.WriteAsync(listJson, Encoding.UTF8);
            });

            await app.StartAsync();
            var baseUrl = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
            var kubeconfigPath = Path.Combine(Path.GetTempPath(), $"vela-watch-shape-{Guid.NewGuid():N}.yaml");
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
                    token: fake-token
                """);

            return new FakeWatchShapeServer(app, kubeconfigPath);
        }

        private static object? GetRawObjectForPath(string path)
        {
            if (path.EndsWith("/namespaces", StringComparison.Ordinal))
            {
                return new
                {
                    apiVersion = "v1",
                    kind = "Namespace",
                    metadata = new { name = "prod", resourceVersion = "101", labels = new Dictionary<string, string> { ["env"] = "prod" } },
                    status = new { phase = "Active" }
                };
            }
            if (path.EndsWith("/nodes", StringComparison.Ordinal))
            {
                return new
                {
                    apiVersion = "v1",
                    kind = "Node",
                    metadata = new { name = "node-1", resourceVersion = "102", labels = new Dictionary<string, string> { ["node-role.kubernetes.io/worker"] = "" } },
                    status = new
                    {
                        capacity = new Dictionary<string, string> { ["cpu"] = "4", ["memory"] = "16Gi" },
                        allocatable = new Dictionary<string, string> { ["cpu"] = "3800m", ["memory"] = "15Gi" },
                        conditions = new[] { new { type = "Ready", status = "True", reason = "KubeletReady", message = "ready" } },
                        nodeInfo = new { kubeletVersion = "v1.30.0", osImage = "Ubuntu 24.04", containerRuntimeVersion = "containerd://1.7" }
                    }
                };
            }
            if (path.EndsWith("/pods", StringComparison.Ordinal))
            {
                return new
                {
                    apiVersion = "v1",
                    kind = "Pod",
                    metadata = new { name = "api-pod-1", @namespace = "prod", resourceVersion = "103", labels = new Dictionary<string, string> { ["app"] = "api" } },
                    spec = new { nodeName = "node-1", containers = new[] { new { name = "api", image = "ghcr.io/vela/api:v2" } } },
                    status = new
                    {
                        phase = "Running",
                        podIP = "10.244.1.5",
                        containerStatuses = new[] { new { name = "api", ready = true, restartCount = 1, image = "ghcr.io/vela/api:v2", state = new { running = new { startedAt = "2026-11-20T00:00:00Z" } } } }
                    }
                };
            }
            if (path.EndsWith("/deployments", StringComparison.Ordinal))
            {
                return new
                {
                    apiVersion = "apps/v1",
                    kind = "Deployment",
                    metadata = new { name = "api-deploy", @namespace = "prod", resourceVersion = "104", generation = 7L, labels = new Dictionary<string, string> { ["app"] = "api" } },
                    spec = new
                    {
                        replicas = 3,
                        template = new { spec = new { containers = new[] { new { name = "api", image = "ghcr.io/vela/api:v2" } } } }
                    },
                    status = new { replicas = 3, readyReplicas = 3, availableReplicas = 3, updatedReplicas = 3 }
                };
            }
            if (path.EndsWith("/services", StringComparison.Ordinal))
            {
                return new
                {
                    apiVersion = "v1",
                    kind = "Service",
                    metadata = new { name = "api-svc", @namespace = "prod", resourceVersion = "105" },
                    spec = new
                    {
                        type = "ClusterIP",
                        clusterIP = "10.96.1.20",
                        ports = new[] { new { name = "http", port = 80, targetPort = 8080, protocol = "TCP" } },
                        selector = new Dictionary<string, string> { ["app"] = "api" }
                    }
                };
            }
            if (path.EndsWith("/ingresses", StringComparison.Ordinal))
            {
                return new
                {
                    apiVersion = "networking.k8s.io/v1",
                    kind = "Ingress",
                    metadata = new { name = "api-ing", @namespace = "prod", resourceVersion = "106" },
                    spec = new
                    {
                        ingressClassName = "nginx",
                        rules = new[]
                        {
                            new
                            {
                                host = "vela.staging.local",
                                http = new
                                {
                                    paths = new[]
                                    {
                                        new
                                        {
                                            path = "/",
                                            pathType = "Prefix",
                                            backend = new { service = new { name = "api-svc", port = new { number = 80 } } }
                                        }
                                    }
                                }
                            }
                        }
                    }
                };
            }
            if (path.EndsWith("/events", StringComparison.Ordinal))
            {
                return new
                {
                    apiVersion = "v1",
                    kind = "Event",
                    metadata = new { name = "ev-1", @namespace = "prod", resourceVersion = "107" },
                    type = "Warning",
                    reason = "BackOff",
                    message = "Back-off restarting container",
                    count = 2,
                    involvedObject = new { kind = "Pod", name = "api-pod-1", @namespace = "prod" },
                    source = new { component = "kubelet" }
                };
            }
            return null;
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
    }

    private sealed class WatchShapeFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _sqliteConnection;
        private readonly string _kubeconfigPath;

        public WatchShapeFactory(string kubeconfigPath)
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
                services.PostConfigure<VelaOptions>(o => o.DevAutoMigrate = false);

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
