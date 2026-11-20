using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Vela.Server.Configuration;
using Vela.Server.Data;

namespace Vela.Server.Tests;

[Collection("KubeEnv")]
public sealed class KubernetesReadAndWatchTests : IAsyncLifetime
{
    private FakeKubeApiServer _fakeKube = null!;
    private K2TestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeKubeApiServer.StartAsync();
        _factory = new K2TestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task All_Seven_Kinds_Overview_Yaml_Impersonation_And_Error_Mapping_Work()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // Hit all 7 kinds + detail + revisions + yaml + overview
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/nodes")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/nodes/node-1")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/events?namespace=prod&type=Warning")).StatusCode);

        var podsResp = await client.GetAsync("/api/v1/namespaces/prod/pods?labelSelector=app%3Dapi");
        Assert.Equal(HttpStatusCode.OK, podsResp.StatusCode);
        var podsJson = await podsResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(podsJson.GetProperty("items").EnumerateArray());

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/pods/api-1")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/deployments")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/deployments/api")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/deployments/api/revisions")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/services")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/services/api-svc")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/ingresses")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/ingresses/api-ing")).StatusCode);

        // YAML read strips managedFields
        var yamlResp = await client.GetAsync("/api/v1/resources/pod/api-1/yaml?namespace=prod");
        Assert.Equal(HttpStatusCode.OK, yamlResp.StatusCode);
        var yamlText = (await yamlResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("yaml").GetString()!;
        Assert.DoesNotContain("managedFields", yamlText);

        // Secret YAML read is enabled in M4 and returns masked values (never real secret data)
        var secretYaml = await client.GetAsync("/api/v1/resources/secret/db-creds/yaml?namespace=prod");
        Assert.Equal(HttpStatusCode.OK, secretYaml.StatusCode);
        var secretYamlText = (await secretYaml.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("yaml").GetString()!;
        Assert.DoesNotContain("managedFields", secretYamlText);

        // Overview aggregates
        var overviewResp = await client.GetAsync("/api/v1/overview");
        Assert.Equal(HttpStatusCode.OK, overviewResp.StatusCode);
        var ov = await overviewResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(2, ov.GetProperty("counts").GetProperty("nodes").GetProperty("total").GetInt32());
        Assert.Equal(JsonValueKind.Null, ov.GetProperty("nodeSummary").GetProperty("usageCpuCores").ValueKind);
        Assert.True(ov.GetProperty("topIssues").GetArrayLength() >= 1);

        // 404 mapping without leaking upstream address
        var notFoundResp = await client.GetAsync("/api/v1/namespaces/prod/pods/missing-pod");
        Assert.Equal(HttpStatusCode.NotFound, notFoundResp.StatusCode);
        var nfText = await notFoundResp.Content.ReadAsStringAsync();
        Assert.Contains("K8S_NOT_FOUND", nfText);
        Assert.DoesNotContain("127.0.0.1", nfText);

        // Every recorded upstream request carried Impersonate-User: vela:admin & Impersonate-Group: vela:users
        Assert.NotEmpty(_fakeKube.Requests);
        Assert.All(_fakeKube.Requests, r =>
        {
            Assert.Equal("vela:admin", r.ImpersonateUser);
            Assert.Contains("vela:users", r.ImpersonateGroups);
        });

        // Create a restricted user -> 403 on nodes is audited as read_denied and overview degrades gracefully
        using var createRestricted = new HttpRequestMessage(HttpMethod.Post, "/api/v1/admin/users")
        {
            Content = JsonContent.Create(new
            {
                username = "restricted",
                displayName = "Restricted",
                password = "RestrictedPass!123",
                velaRole = "vela-user",
                mustChangePassword = false
            })
        };
        createRestricted.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.Created, (await client.SendAsync(createRestricted)).StatusCode);

        using var restrictedClient = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await LoginAsync(restrictedClient, "restricted", "RestrictedPass!123", "RestrictedPass!123");

        var deniedNodes = await restrictedClient.GetAsync("/api/v1/nodes");
        Assert.Equal(HttpStatusCode.Forbidden, deniedNodes.StatusCode);

        var restrictedOverview = await (await restrictedClient.GetAsync("/api/v1/overview")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(restrictedOverview.GetProperty("counts").GetProperty("nodes").GetProperty("accessible").GetBoolean());
        Assert.False(restrictedOverview.GetProperty("counts").GetProperty("namespaces").GetProperty("accessible").GetBoolean());

        // Verify read_denied audit entry recorded
        var audit = await (await client.GetAsync("/api/v1/audit?action=read_denied&actor=restricted")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(audit.GetProperty("totalCount").GetInt32() >= 1);
    }

    [Fact]
    public async Task Node_And_Pod_Dtos_Expose_Addresses_PodsCapacity_OwnerReferences_And_StartTime()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // Node list
        var nodesResp = await client.GetAsync("/api/v1/nodes");
        Assert.Equal(HttpStatusCode.OK, nodesResp.StatusCode);
        var nodesJson = await nodesResp.Content.ReadFromJsonAsync<JsonElement>();
        var firstNode = nodesJson.GetProperty("items")[0];
        Assert.Equal("10.0.1.10", firstNode.GetProperty("internalIP").GetString());
        Assert.Equal(2, firstNode.GetProperty("addresses").GetArrayLength());
        Assert.Equal("InternalIP", firstNode.GetProperty("addresses")[0].GetProperty("type").GetString());
        Assert.Equal("10.0.1.10", firstNode.GetProperty("addresses")[0].GetProperty("address").GetString());
        Assert.Equal(110, firstNode.GetProperty("capacity").GetProperty("pods").GetInt32());
        Assert.Equal(105, firstNode.GetProperty("allocatable").GetProperty("pods").GetInt32());

        // Node detail
        var nodeDetailResp = await client.GetAsync("/api/v1/nodes/node-1");
        Assert.Equal(HttpStatusCode.OK, nodeDetailResp.StatusCode);
        var nodeDetail = await nodeDetailResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("10.0.1.10", nodeDetail.GetProperty("summary").GetProperty("internalIP").GetString());
        Assert.Equal(110, nodeDetail.GetProperty("summary").GetProperty("capacity").GetProperty("pods").GetInt32());
        Assert.Equal(105, nodeDetail.GetProperty("summary").GetProperty("allocatable").GetProperty("pods").GetInt32());
        Assert.Equal(2, nodeDetail.GetProperty("addresses").GetArrayLength());

        // Pod detail
        var podDetailResp = await client.GetAsync("/api/v1/namespaces/prod/pods/api-1");
        Assert.Equal(HttpStatusCode.OK, podDetailResp.StatusCode);
        var podDetail = await podDetailResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("2026-11-20T00:00:00Z", podDetail.GetProperty("startTime").GetString());
        var owners = podDetail.GetProperty("ownerReferences");
        Assert.Equal(1, owners.GetArrayLength());
        Assert.Equal("ReplicaSet", owners[0].GetProperty("kind").GetString());
        Assert.Equal("api-rs-2", owners[0].GetProperty("name").GetString());
        Assert.Equal("rs-uid-2", owners[0].GetProperty("uid").GetString());

        // Service & Ingress detail fields
        var svcDetail = await (await client.GetAsync("/api/v1/namespaces/prod/services/api-svc")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(svcDetail.TryGetProperty("labels", out _));
        Assert.True(svcDetail.TryGetProperty("annotations", out _));
        var svcSummary = svcDetail.GetProperty("summary");
        Assert.Equal("10.96.0.10", svcSummary.GetProperty("clusterIP").GetString());
        Assert.True(svcSummary.TryGetProperty("externalIPs", out _));
        Assert.True(svcSummary.TryGetProperty("loadBalancerIPs", out _));
        Assert.True(svcSummary.TryGetProperty("selector", out _));

        var ingDetail = await (await client.GetAsync("/api/v1/namespaces/prod/ingresses/api-ing")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(ingDetail.TryGetProperty("labels", out _));
        Assert.True(ingDetail.TryGetProperty("annotations", out _));
        var ingSummary = ingDetail.GetProperty("summary");
        Assert.Equal("nginx", ingSummary.GetProperty("ingressClassName").GetString());
        Assert.True(ingSummary.TryGetProperty("tls", out _));
        Assert.True(ingSummary.TryGetProperty("loadBalancerIPs", out _));
    }

    [Fact]
    public void MapNodeSummary_Handles_Missing_Addresses_And_Pods_Capacity()
    {
        var emptyNode = new k8s.Models.V1Node
        {
            Metadata = new k8s.Models.V1ObjectMeta { Name = "bare-node" },
            Status = new k8s.Models.V1NodeStatus()
        };

        var mapped = JsonSerializer.SerializeToElement(Vela.Server.Kubernetes.KubernetesMappers.MapNodeSummary(emptyNode));
        Assert.Equal(JsonValueKind.Null, mapped.GetProperty("internalIP").ValueKind);
        Assert.Equal(0, mapped.GetProperty("addresses").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, mapped.GetProperty("capacity").GetProperty("pods").ValueKind);
        Assert.Equal(JsonValueKind.Null, mapped.GetProperty("allocatable").GetProperty("pods").ValueKind);
    }

    [Fact]
    public async Task SignalR_WatchHub_Pushes_Events_Handles_410_Resync_And_Enforces_Limits()
    {
        var cookies = new CookieContainer();
        using var handler = new HttpClientHandler { CookieContainer = cookies };
        using var httpClient = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await LoginAsync(httpClient, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // Copy session cookie from WebApplicationFactory client
        var sessionCookie = httpClient.DefaultRequestHeaders;
        var baseUri = _factory.Server.BaseAddress;

        // Extract Set-Cookie by logging in via raw client on TestServer
        using var loginClient = _factory.CreateDefaultClient();
        var loginResp = await loginClient.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "BootstrapTempPassword!123" });
        if (loginResp.StatusCode == HttpStatusCode.Unauthorized)
        {
            loginResp = await loginClient.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "AdminStrong!123" });
        }
        var setCookie = loginResp.Headers.GetValues("Set-Cookie").First();
        var cookieVal = setCookie.Split(';')[0];

        var events = new ConcurrentQueue<JsonElement>();
        var resyncs = new ConcurrentQueue<JsonElement>();

        await using var hub = new HubConnectionBuilder()
            .WithUrl(new Uri(baseUri, "/hubs/watch"), opts =>
            {
                opts.HttpMessageHandlerFactory = _ => _factory.Server.CreateHandler();
                opts.Transports = HttpTransportType.ServerSentEvents;
                opts.Headers.Add("Cookie", cookieVal);
            })
            .Build();

        hub.On<JsonElement>("ResourceEvent", ev => events.Enqueue(ev));
        hub.On<JsonElement>("ResyncRequired", rs => resyncs.Enqueue(rs));

        await hub.StartAsync();

        // 1. Subscribe to Pod watch -> receives ADDED & MODIFIED (not BOOKMARK)
        var subId = await hub.InvokeAsync<string>("Subscribe", "Pod", "prod", "100", "app=api");
        Assert.False(string.IsNullOrWhiteSpace(subId));

        for (var i = 0; i < 30 && events.Count < 2; i++)
        {
            await Task.Delay(100);
        }

        var received = events.ToArray();
        Assert.Equal(2, received.Length);
        Assert.Equal("Added", received[0].GetProperty("type").GetString());
        Assert.Equal("Modified", received[1].GetProperty("type").GetString());

        await hub.InvokeAsync("Unsubscribe", subId);

        // 2. Subscribe with expired resourceVersion -> receives ResyncRequired on 410 Gone
        var expSubId = await hub.InvokeAsync<string>("Subscribe", "Pod", "prod", "expired", null);
        for (var i = 0; i < 30 && resyncs.IsEmpty; i++)
        {
            await Task.Delay(100);
        }
        Assert.True(resyncs.TryDequeue(out var resyncEv));
        Assert.Equal(expSubId, resyncEv.GetProperty("subscriptionId").GetString());
        Assert.Equal("RESOURCE_VERSION_EXPIRED", resyncEv.GetProperty("reason").GetString());
        await hub.InvokeAsync("Unsubscribe", expSubId);

        // 3. Per-connection watch limit (max 10)
        var subIds = new List<string>();
        for (var i = 0; i < 10; i++)
        {
            subIds.Add(await hub.InvokeAsync<string>("Subscribe", "Pod", $"ns-{i}", "100", null));
        }

        var ex = await Assert.ThrowsAsync<HubException>(() =>
            hub.InvokeAsync<string>("Subscribe", "Pod", "ns-11", "100", null));
        Assert.Contains("WATCH_LIMIT_EXCEEDED", ex.Message);

        foreach (var id in subIds)
        {
            await hub.InvokeAsync("Unsubscribe", id);
        }
    }

    private static async Task<string> LoginAsync(HttpClient client, string username, string initialPassword, string newPassword)
    {
        var resp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password = initialPassword });
        if (resp.StatusCode == HttpStatusCode.Unauthorized && initialPassword != newPassword)
        {
            resp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password = newPassword });
        }
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = json.GetProperty("csrfToken").GetString()!;

        if (json.GetProperty("mustChangePassword").GetBoolean())
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
            {
                Content = JsonContent.Create(new { currentPassword = initialPassword, newPassword })
            };
            req.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(req)).StatusCode);
        }

        return csrf;
    }

    private sealed class K2TestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _sqliteConnection;

        public K2TestFactory(string kubeconfigPath)
        {
            _sqliteConnection = new SqliteConnection("Data Source=:memory:");
            _sqliteConnection.Open();

            Environment.SetEnvironmentVariable("VELA_DB_PROVIDER", "postgres");
            Environment.SetEnvironmentVariable("VELA_DB_CONNECTION", "Host=localhost;Database=vela_test;Username=vela;Password=vela");
            Environment.SetEnvironmentVariable("VELA_DEV_AUTO_MIGRATE", "false");
            Environment.SetEnvironmentVariable("VELA_BOOTSTRAP_ADMIN_USER", "admin");
            Environment.SetEnvironmentVariable("VELA_BOOTSTRAP_ADMIN_PASSWORD", "BootstrapTempPassword!123");
            Environment.SetEnvironmentVariable("VELA_COOKIE_SECURE", "false");
            Environment.SetEnvironmentVariable("VELA_KUBECONFIG", kubeconfigPath);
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
                Environment.SetEnvironmentVariable("VELA_KUBECONFIG", null);
                _sqliteConnection.Dispose();
            }
        }
    }
}
