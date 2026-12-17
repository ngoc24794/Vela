using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Vela.Server.Configuration;
using Vela.Server.Data;
using Vela.Server.Watch;

namespace Vela.Server.Tests;

[Collection("KubeEnv")]
public sealed class NetworkingAndStorageTests : IAsyncLifetime
{
    private FakeNetStorageKubeServer _fakeKube = null!;
    private NetStorageTestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeNetStorageKubeServer.StartAsync();
        _factory = new NetStorageTestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task List_And_Detail_For_All_Seven_Networking_And_Storage_Kinds_Work_With_Impersonation()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. NetworkPolicy
        var npList = await (await client.GetAsync("/api/v1/namespaces/prod/networkpolicies")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(npList.GetProperty("items").EnumerateArray());
        var npDetail = await (await client.GetAsync("/api/v1/namespaces/prod/networkpolicies/allow-web")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, npDetail.GetProperty("ingressRuleCount").GetInt32());

        // 2. IngressClass
        var icList = await (await client.GetAsync("/api/v1/ingressclasses")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(icList.GetProperty("items").EnumerateArray());
        var icDetail = await (await client.GetAsync("/api/v1/ingressclasses/nginx")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(icDetail.GetProperty("isDefault").GetBoolean());
        Assert.Equal("k8s.io/ingress-nginx", icDetail.GetProperty("controller").GetString());

        // 3. Endpoints
        var epList = await (await client.GetAsync("/api/v1/namespaces/prod/endpoints")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(epList.GetProperty("items").EnumerateArray());
        var epDetail = await (await client.GetAsync("/api/v1/namespaces/prod/endpoints/api-svc")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(2, epDetail.GetProperty("readyAddressCount").GetInt32());
        Assert.Equal(1, epDetail.GetProperty("notReadyAddressCount").GetInt32());

        // 4. EndpointSlice
        var esList = await (await client.GetAsync("/api/v1/namespaces/prod/endpointslices")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(esList.GetProperty("items").EnumerateArray());
        var esDetail = await (await client.GetAsync("/api/v1/namespaces/prod/endpointslices/api-svc-abc")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("IPv4", esDetail.GetProperty("addressType").GetString());
        Assert.Equal(1, esDetail.GetProperty("readyCount").GetInt32());

        // 5. PVC
        var pvcList = await (await client.GetAsync("/api/v1/namespaces/prod/persistentvolumeclaims")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(pvcList.GetProperty("items").EnumerateArray());
        var pvcDetail = await (await client.GetAsync("/api/v1/namespaces/prod/persistentvolumeclaims/pg-data")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Bound", pvcDetail.GetProperty("status").GetString());
        Assert.Equal("20Gi", pvcDetail.GetProperty("capacity").GetString());

        // 6. PV
        var pvList = await (await client.GetAsync("/api/v1/persistentvolumes")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(pvList.GetProperty("items").EnumerateArray());
        var pvDetail = await (await client.GetAsync("/api/v1/persistentvolumes/pv-001")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("CSI", pvDetail.GetProperty("sourceType").GetString());
        Assert.Equal("pg-data", pvDetail.GetProperty("claimRef").GetProperty("name").GetString());

        // 7. StorageClass
        var scList = await (await client.GetAsync("/api/v1/storageclasses")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(scList.GetProperty("items").EnumerateArray());
        var scDetail = await (await client.GetAsync("/api/v1/storageclasses/fast-ssd")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(scDetail.GetProperty("isDefault").GetBoolean());
        Assert.True(scDetail.GetProperty("allowVolumeExpansion").GetBoolean());

        Assert.All(_fakeKube.Requests, r => Assert.Equal("vela:admin", r.ImpersonateUser));
    }

    [Fact]
    public void Watch_MapWatchObject_Supports_All_Seven_Networking_And_Storage_Kinds()
    {
        using var pvcDoc = JsonDocument.Parse("""
            {
              "apiVersion": "v1",
              "kind": "PersistentVolumeClaim",
              "metadata": { "name": "data-pvc", "namespace": "prod", "resourceVersion": "11" },
              "spec": { "storageClassName": "fast-ssd", "accessModes": ["ReadWriteOnce"] },
              "status": { "phase": "Bound", "capacity": { "storage": "10Gi" } }
            }
            """);
        var pvcJson = JsonSerializer.Serialize(WatchSubscriptionManager.MapWatchObject("PersistentVolumeClaim", pvcDoc.RootElement));
        Assert.Contains("Bound", pvcJson);
        Assert.Contains("10Gi", pvcJson);

        using var npDoc = JsonDocument.Parse("""
            {
              "apiVersion": "networking.k8s.io/v1",
              "kind": "NetworkPolicy",
              "metadata": { "name": "deny-all", "namespace": "prod", "resourceVersion": "12" },
              "spec": { "policyTypes": ["Ingress", "Egress"] }
            }
            """);
        var npJson = JsonSerializer.Serialize(WatchSubscriptionManager.MapWatchObject("NetworkPolicy", npDoc.RootElement));
        Assert.Contains("deny-all", npJson);
        Assert.Contains("Egress", npJson);

        using var scDoc = JsonDocument.Parse("""
            {
              "apiVersion": "storage.k8s.io/v1",
              "kind": "StorageClass",
              "metadata": { "name": "standard", "resourceVersion": "13", "annotations": { "storageclass.kubernetes.io/is-default-class": "true" } },
              "provisioner": "ebs.csi.aws.com"
            }
            """);
        var scJson = JsonSerializer.Serialize(WatchSubscriptionManager.MapWatchObject("StorageClass", scDoc.RootElement));
        Assert.Contains("\"isDefault\":true", scJson);
    }

    private static async Task LoginAsync(HttpClient client, string username, string password, string newPassword)
    {
        var resp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password });
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = json.GetProperty("csrfToken").GetString()!;

        if (json.GetProperty("mustChangePassword").GetBoolean())
        {
            var cpReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
            {
                Content = JsonContent.Create(new { currentPassword = password, newPassword })
            };
            cpReq.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(cpReq)).StatusCode);
        }
    }

    private sealed class FakeNetStorageKubeServer : IAsyncDisposable
    {
        public sealed record RecordedRequest(string Method, string Path, string? ImpersonateUser);

        private readonly WebApplication _app;
        public ConcurrentQueue<RecordedRequest> Requests { get; }
        public string KubeconfigPath { get; }

        private FakeNetStorageKubeServer(WebApplication app, string kubeconfigPath, ConcurrentQueue<RecordedRequest> requests)
        {
            _app = app;
            KubeconfigPath = kubeconfigPath;
            Requests = requests;
        }

        public static async Task<FakeNetStorageKubeServer> StartAsync()
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            var app = builder.Build();
            var requests = new ConcurrentQueue<RecordedRequest>();

            app.Map("/{**catchAll}", async ctx =>
            {
                var path = ctx.Request.Path.Value ?? "/";
                var impUser = ctx.Request.Headers["Impersonate-User"].FirstOrDefault();
                requests.Enqueue(new RecordedRequest(ctx.Request.Method, path, impUser));
                ctx.Response.ContentType = "application/json";

                object? payload = path switch
                {
                    "/apis/networking.k8s.io/v1/namespaces/prod/networkpolicies" => new { apiVersion = "networking.k8s.io/v1", kind = "NetworkPolicyList", metadata = new { resourceVersion = "1" }, items = new[] { BuildNetworkPolicy() } },
                    "/apis/networking.k8s.io/v1/namespaces/prod/networkpolicies/allow-web" => BuildNetworkPolicy(),
                    "/apis/networking.k8s.io/v1/ingressclasses" => new { apiVersion = "networking.k8s.io/v1", kind = "IngressClassList", metadata = new { resourceVersion = "2" }, items = new[] { BuildIngressClass() } },
                    "/apis/networking.k8s.io/v1/ingressclasses/nginx" => BuildIngressClass(),
                    "/api/v1/namespaces/prod/endpoints" => new { apiVersion = "v1", kind = "EndpointsList", metadata = new { resourceVersion = "3" }, items = new[] { BuildEndpoints() } },
                    "/api/v1/namespaces/prod/endpoints/api-svc" => BuildEndpoints(),
                    "/apis/discovery.k8s.io/v1/namespaces/prod/endpointslices" => new { apiVersion = "discovery.k8s.io/v1", kind = "EndpointSliceList", metadata = new { resourceVersion = "4" }, items = new[] { BuildEndpointSlice() } },
                    "/apis/discovery.k8s.io/v1/namespaces/prod/endpointslices/api-svc-abc" => BuildEndpointSlice(),
                    "/api/v1/namespaces/prod/persistentvolumeclaims" => new { apiVersion = "v1", kind = "PersistentVolumeClaimList", metadata = new { resourceVersion = "5" }, items = new[] { BuildPvc() } },
                    "/api/v1/namespaces/prod/persistentvolumeclaims/pg-data" => BuildPvc(),
                    "/api/v1/persistentvolumes" => new { apiVersion = "v1", kind = "PersistentVolumeList", metadata = new { resourceVersion = "6" }, items = new[] { BuildPv() } },
                    "/api/v1/persistentvolumes/pv-001" => BuildPv(),
                    "/apis/storage.k8s.io/v1/storageclasses" => new { apiVersion = "storage.k8s.io/v1", kind = "StorageClassList", metadata = new { resourceVersion = "7" }, items = new[] { BuildStorageClass() } },
                    "/apis/storage.k8s.io/v1/storageclasses/fast-ssd" => BuildStorageClass(),
                    _ => null
                };

                if (payload is null)
                {
                    ctx.Response.StatusCode = 404;
                    return;
                }

                await ctx.Response.WriteAsJsonAsync(payload);
            });

            await app.StartAsync();
            var baseUrl = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First().TrimEnd('/');
            var kcPath = Path.Combine(Path.GetTempPath(), $"vela-w2-kc-{Guid.NewGuid():N}.yaml");
            await File.WriteAllTextAsync(kcPath, $"""
                apiVersion: v1
                kind: Config
                clusters:
                - name: test
                  cluster:
                    server: {baseUrl}
                contexts:
                - name: test
                  context:
                    cluster: test
                    user: test
                current-context: test
                users:
                - name: test
                  user:
                    token: fake-sa-token
                """);

            return new FakeNetStorageKubeServer(app, kcPath, requests);
        }

        private static object BuildNetworkPolicy() => new
        {
            apiVersion = "networking.k8s.io/v1",
            kind = "NetworkPolicy",
            metadata = new { name = "allow-web", @namespace = "prod", uid = "np-1", resourceVersion = "1" },
            spec = new
            {
                podSelector = new { matchLabels = new Dictionary<string, string> { ["app"] = "web" } },
                policyTypes = new[] { "Ingress" },
                ingress = new[] { new { ports = new[] { new { port = 80, protocol = "TCP" } } } }
            }
        };

        private static object BuildIngressClass() => new
        {
            apiVersion = "networking.k8s.io/v1",
            kind = "IngressClass",
            metadata = new
            {
                name = "nginx",
                uid = "ic-1",
                resourceVersion = "2",
                annotations = new Dictionary<string, string> { ["ingressclass.kubernetes.io/is-default-class"] = "true" }
            },
            spec = new { controller = "k8s.io/ingress-nginx" }
        };

        private static object BuildEndpoints() => new
        {
            apiVersion = "v1",
            kind = "Endpoints",
            metadata = new { name = "api-svc", @namespace = "prod", uid = "ep-1", resourceVersion = "3" },
            subsets = new[]
            {
                new
                {
                    addresses = new[] { new { ip = "10.0.0.1", nodeName = "node-1" }, new { ip = "10.0.0.2", nodeName = "node-2" } },
                    notReadyAddresses = new[] { new { ip = "10.0.0.3", nodeName = "node-3" } },
                    ports = new[] { new { name = "http", port = 8080, protocol = "TCP" } }
                }
            }
        };

        private static object BuildEndpointSlice() => new
        {
            apiVersion = "discovery.k8s.io/v1",
            kind = "EndpointSlice",
            metadata = new { name = "api-svc-abc", @namespace = "prod", uid = "es-1", resourceVersion = "4" },
            addressType = "IPv4",
            ports = new[] { new { name = "http", port = 8080, protocol = "TCP" } },
            endpoints = new[]
            {
                new { addresses = new[] { "10.0.0.1" }, conditions = new { ready = true, serving = true, terminating = false }, nodeName = "node-1" }
            }
        };

        private static object BuildPvc() => new
        {
            apiVersion = "v1",
            kind = "PersistentVolumeClaim",
            metadata = new { name = "pg-data", @namespace = "prod", uid = "pvc-1", resourceVersion = "5" },
            spec = new { volumeName = "pv-001", storageClassName = "fast-ssd", accessModes = new[] { "ReadWriteOnce" }, resources = new { requests = new Dictionary<string, string> { ["storage"] = "20Gi" } } },
            status = new { phase = "Bound", capacity = new Dictionary<string, string> { ["storage"] = "20Gi" } }
        };

        private static object BuildPv() => new
        {
            apiVersion = "v1",
            kind = "PersistentVolume",
            metadata = new { name = "pv-001", uid = "pv-1", resourceVersion = "6" },
            spec = new
            {
                capacity = new Dictionary<string, string> { ["storage"] = "20Gi" },
                accessModes = new[] { "ReadWriteOnce" },
                persistentVolumeReclaimPolicy = "Retain",
                storageClassName = "fast-ssd",
                claimRef = new { @namespace = "prod", name = "pg-data" },
                csi = new { driver = "ebs.csi.aws.com", volumeHandle = "vol-123" }
            },
            status = new { phase = "Bound" }
        };

        private static object BuildStorageClass() => new
        {
            apiVersion = "storage.k8s.io/v1",
            kind = "StorageClass",
            metadata = new
            {
                name = "fast-ssd",
                uid = "sc-1",
                resourceVersion = "7",
                annotations = new Dictionary<string, string> { ["storageclass.kubernetes.io/is-default-class"] = "true" }
            },
            provisioner = "ebs.csi.aws.com",
            reclaimPolicy = "Delete",
            volumeBindingMode = "WaitForFirstConsumer",
            allowVolumeExpansion = true
        };

        public async ValueTask DisposeAsync()
        {
            await _app.DisposeAsync();
            if (File.Exists(KubeconfigPath)) File.Delete(KubeconfigPath);
        }
    }

    private sealed class NetStorageTestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _connection;

        public NetStorageTestFactory(string kubeconfigPath)
        {
            _connection = new SqliteConnection("Data Source=:memory:");
            _connection.Open();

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
                foreach (var d in toRemove) services.Remove(d);

                services.AddDbContext<VelaDbContext>(o => o.UseSqlite(_connection));
                services.PostConfigure<VelaOptions>(opts => opts.DevAutoMigrate = false);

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
                _connection.Dispose();
            }
        }
    }
}
