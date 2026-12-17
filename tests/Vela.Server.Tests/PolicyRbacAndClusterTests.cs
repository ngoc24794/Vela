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
public sealed class PolicyRbacAndClusterTests : IAsyncLifetime
{
    private FakeW3KubeServer _fakeKube = null!;
    private W3TestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeW3KubeServer.StartAsync();
        _factory = new W3TestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task List_And_Detail_For_All_Eleven_Wave3_Kinds_Work_With_Impersonation()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. HPA
        var hpaList = await (await client.GetAsync("/api/v1/namespaces/prod/horizontalpodautoscalers")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(hpaList.GetProperty("items").EnumerateArray());
        var hpaDetail = await (await client.GetAsync("/api/v1/namespaces/prod/horizontalpodautoscalers/api-hpa")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Deployment", hpaDetail.GetProperty("scaleTargetRef").GetProperty("kind").GetString());
        Assert.Equal("80%", hpaDetail.GetProperty("metrics")[0].GetProperty("target").GetString());

        // 2. PDB
        var pdbList = await (await client.GetAsync("/api/v1/namespaces/prod/poddisruptionbudgets")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(pdbList.GetProperty("items").EnumerateArray());
        var pdbDetail = await (await client.GetAsync("/api/v1/namespaces/prod/poddisruptionbudgets/api-pdb")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(2, pdbDetail.GetProperty("currentHealthy").GetInt32());

        // 3. ResourceQuota
        var rqList = await (await client.GetAsync("/api/v1/namespaces/prod/resourcequotas")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(rqList.GetProperty("items").EnumerateArray());
        var rqDetail = await (await client.GetAsync("/api/v1/namespaces/prod/resourcequotas/prod-quota")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("10", rqDetail.GetProperty("hard").GetProperty("pods").GetString());

        // 4. LimitRange
        var lrList = await (await client.GetAsync("/api/v1/namespaces/prod/limitranges")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(lrList.GetProperty("items").EnumerateArray());
        var lrDetail = await (await client.GetAsync("/api/v1/namespaces/prod/limitranges/default-limits")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Container", lrDetail.GetProperty("limits")[0].GetProperty("type").GetString());

        // 5. ServiceAccount
        var saList = await (await client.GetAsync("/api/v1/namespaces/prod/serviceaccounts")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(saList.GetProperty("items").EnumerateArray());
        var saDetail = await (await client.GetAsync("/api/v1/namespaces/prod/serviceaccounts/api-sa")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, saDetail.GetProperty("secretsCount").GetInt32());

        // 6. Role
        var roleList = await (await client.GetAsync("/api/v1/namespaces/prod/roles")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(roleList.GetProperty("items").EnumerateArray());
        var roleDetail = await (await client.GetAsync("/api/v1/namespaces/prod/roles/pod-reader")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, roleDetail.GetProperty("ruleCount").GetInt32());

        // 7. RoleBinding
        var rbList = await (await client.GetAsync("/api/v1/namespaces/prod/rolebindings")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(rbList.GetProperty("items").EnumerateArray());
        var rbDetail = await (await client.GetAsync("/api/v1/namespaces/prod/rolebindings/read-pods")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("pod-reader", rbDetail.GetProperty("roleRef").GetProperty("name").GetString());

        // 8. ClusterRole
        var crList = await (await client.GetAsync("/api/v1/clusterroles")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(crList.GetProperty("items").EnumerateArray());
        var crDetail = await (await client.GetAsync("/api/v1/clusterroles/view-nodes")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, crDetail.GetProperty("ruleCount").GetInt32());

        // 9. ClusterRoleBinding
        var crbList = await (await client.GetAsync("/api/v1/clusterrolebindings")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(crbList.GetProperty("items").EnumerateArray());
        var crbDetail = await (await client.GetAsync("/api/v1/clusterrolebindings/view-nodes-binding")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, crbDetail.GetProperty("subjectCount").GetInt32());

        // 10. PriorityClass
        var pcList = await (await client.GetAsync("/api/v1/priorityclasses")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(pcList.GetProperty("items").EnumerateArray());
        var pcDetail = await (await client.GetAsync("/api/v1/priorityclasses/high-priority")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1000000, pcDetail.GetProperty("value").GetInt32());

        // 11. Lease
        var leaseList = await (await client.GetAsync("/api/v1/namespaces/prod/leases")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(leaseList.GetProperty("items").EnumerateArray());
        var leaseDetail = await (await client.GetAsync("/api/v1/namespaces/prod/leases/leader-1")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("pod-1", leaseDetail.GetProperty("holderIdentity").GetString());

        Assert.All(_fakeKube.Requests, r => Assert.Equal("vela:admin", r.ImpersonateUser));
    }

    [Fact]
    public void Watch_MapWatchObject_Supports_Wave3_Kinds()
    {
        using var hpaDoc = JsonDocument.Parse("""
            {
              "apiVersion": "autoscaling/v2",
              "kind": "HorizontalPodAutoscaler",
              "metadata": { "name": "web-hpa", "namespace": "prod", "resourceVersion": "11" },
              "spec": { "scaleTargetRef": { "kind": "Deployment", "name": "web" }, "minReplicas": 2, "maxReplicas": 10 },
              "status": { "currentReplicas": 3, "desiredReplicas": 4 }
            }
            """);
        var hpaJson = JsonSerializer.Serialize(WatchSubscriptionManager.MapWatchObject("HorizontalPodAutoscaler", hpaDoc.RootElement));
        Assert.Contains("web-hpa", hpaJson);
        Assert.Contains("\"desiredReplicas\":4", hpaJson);

        using var crDoc = JsonDocument.Parse("""
            {
              "apiVersion": "rbac.authorization.k8s.io/v1",
              "kind": "ClusterRole",
              "metadata": { "name": "admin-ro", "resourceVersion": "12" },
              "rules": [{ "apiGroups": [""], "resources": ["pods"], "verbs": ["get", "list"] }]
            }
            """);
        var crJson = JsonSerializer.Serialize(WatchSubscriptionManager.MapWatchObject("ClusterRole", crDoc.RootElement));
        Assert.Contains("admin-ro", crJson);
        Assert.Contains("\"ruleCount\":1", crJson);

        using var pcDoc = JsonDocument.Parse("""
            {
              "apiVersion": "scheduling.k8s.io/v1",
              "kind": "PriorityClass",
              "metadata": { "name": "critical", "resourceVersion": "13" },
              "value": 500000,
              "globalDefault": false
            }
            """);
        var pcJson = JsonSerializer.Serialize(WatchSubscriptionManager.MapWatchObject("PriorityClass", pcDoc.RootElement));
        Assert.Contains("500000", pcJson);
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

    private sealed class FakeW3KubeServer : IAsyncDisposable
    {
        public sealed record RecordedRequest(string Method, string Path, string? ImpersonateUser);

        private readonly WebApplication _app;
        public ConcurrentQueue<RecordedRequest> Requests { get; }
        public string KubeconfigPath { get; }

        private FakeW3KubeServer(WebApplication app, string kubeconfigPath, ConcurrentQueue<RecordedRequest> requests)
        {
            _app = app;
            KubeconfigPath = kubeconfigPath;
            Requests = requests;
        }

        public static async Task<FakeW3KubeServer> StartAsync()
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
                    "/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers" => new { apiVersion = "autoscaling/v2", kind = "HorizontalPodAutoscalerList", metadata = new { resourceVersion = "1" }, items = new[] { BuildHpa() } },
                    "/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers/api-hpa" => BuildHpa(),
                    "/apis/policy/v1/namespaces/prod/poddisruptionbudgets" => new { apiVersion = "policy/v1", kind = "PodDisruptionBudgetList", metadata = new { resourceVersion = "2" }, items = new[] { BuildPdb() } },
                    "/apis/policy/v1/namespaces/prod/poddisruptionbudgets/api-pdb" => BuildPdb(),
                    "/api/v1/namespaces/prod/resourcequotas" => new { apiVersion = "v1", kind = "ResourceQuotaList", metadata = new { resourceVersion = "3" }, items = new[] { BuildResourceQuota() } },
                    "/api/v1/namespaces/prod/resourcequotas/prod-quota" => BuildResourceQuota(),
                    "/api/v1/namespaces/prod/limitranges" => new { apiVersion = "v1", kind = "LimitRangeList", metadata = new { resourceVersion = "4" }, items = new[] { BuildLimitRange() } },
                    "/api/v1/namespaces/prod/limitranges/default-limits" => BuildLimitRange(),
                    "/api/v1/namespaces/prod/serviceaccounts" => new { apiVersion = "v1", kind = "ServiceAccountList", metadata = new { resourceVersion = "5" }, items = new[] { BuildServiceAccount() } },
                    "/api/v1/namespaces/prod/serviceaccounts/api-sa" => BuildServiceAccount(),
                    "/apis/rbac.authorization.k8s.io/v1/namespaces/prod/roles" => new { apiVersion = "rbac.authorization.k8s.io/v1", kind = "RoleList", metadata = new { resourceVersion = "6" }, items = new[] { BuildRole() } },
                    "/apis/rbac.authorization.k8s.io/v1/namespaces/prod/roles/pod-reader" => BuildRole(),
                    "/apis/rbac.authorization.k8s.io/v1/namespaces/prod/rolebindings" => new { apiVersion = "rbac.authorization.k8s.io/v1", kind = "RoleBindingList", metadata = new { resourceVersion = "7" }, items = new[] { BuildRoleBinding() } },
                    "/apis/rbac.authorization.k8s.io/v1/namespaces/prod/rolebindings/read-pods" => BuildRoleBinding(),
                    "/apis/rbac.authorization.k8s.io/v1/clusterroles" => new { apiVersion = "rbac.authorization.k8s.io/v1", kind = "ClusterRoleList", metadata = new { resourceVersion = "8" }, items = new[] { BuildClusterRole() } },
                    "/apis/rbac.authorization.k8s.io/v1/clusterroles/view-nodes" => BuildClusterRole(),
                    "/apis/rbac.authorization.k8s.io/v1/clusterrolebindings" => new { apiVersion = "rbac.authorization.k8s.io/v1", kind = "ClusterRoleBindingList", metadata = new { resourceVersion = "9" }, items = new[] { BuildClusterRoleBinding() } },
                    "/apis/rbac.authorization.k8s.io/v1/clusterrolebindings/view-nodes-binding" => BuildClusterRoleBinding(),
                    "/apis/scheduling.k8s.io/v1/priorityclasses" => new { apiVersion = "scheduling.k8s.io/v1", kind = "PriorityClassList", metadata = new { resourceVersion = "10" }, items = new[] { BuildPriorityClass() } },
                    "/apis/scheduling.k8s.io/v1/priorityclasses/high-priority" => BuildPriorityClass(),
                    "/apis/coordination.k8s.io/v1/namespaces/prod/leases" => new { apiVersion = "coordination.k8s.io/v1", kind = "LeaseList", metadata = new { resourceVersion = "11" }, items = new[] { BuildLease() } },
                    "/apis/coordination.k8s.io/v1/namespaces/prod/leases/leader-1" => BuildLease(),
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
            var kcPath = Path.Combine(Path.GetTempPath(), $"vela-w3-kc-{Guid.NewGuid():N}.yaml");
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

            return new FakeW3KubeServer(app, kcPath, requests);
        }

        private static object BuildHpa() => new
        {
            apiVersion = "autoscaling/v2",
            kind = "HorizontalPodAutoscaler",
            metadata = new { name = "api-hpa", @namespace = "prod", uid = "hpa-1", resourceVersion = "1" },
            spec = new
            {
                scaleTargetRef = new { apiVersion = "apps/v1", kind = "Deployment", name = "api" },
                minReplicas = 2,
                maxReplicas = 10,
                metrics = new[] { new { type = "Resource", resource = new { name = "cpu", target = new { type = "Utilization", averageUtilization = 80 } } } }
            },
            status = new { currentReplicas = 2, desiredReplicas = 2 }
        };

        private static object BuildPdb() => new
        {
            apiVersion = "policy/v1",
            kind = "PodDisruptionBudget",
            metadata = new { name = "api-pdb", @namespace = "prod", uid = "pdb-1", resourceVersion = "2" },
            spec = new { minAvailable = 1, selector = new { matchLabels = new Dictionary<string, string> { ["app"] = "api" } } },
            status = new { currentHealthy = 2, desiredHealthy = 1, disruptionsAllowed = 1, expectedPods = 2 }
        };

        private static object BuildResourceQuota() => new
        {
            apiVersion = "v1",
            kind = "ResourceQuota",
            metadata = new { name = "prod-quota", @namespace = "prod", uid = "rq-1", resourceVersion = "3" },
            spec = new { hard = new Dictionary<string, string> { ["pods"] = "10" } },
            status = new { hard = new Dictionary<string, string> { ["pods"] = "10" }, used = new Dictionary<string, string> { ["pods"] = "4" } }
        };

        private static object BuildLimitRange() => new
        {
            apiVersion = "v1",
            kind = "LimitRange",
            metadata = new { name = "default-limits", @namespace = "prod", uid = "lr-1", resourceVersion = "4" },
            spec = new { limits = new[] { new { type = "Container", @default = new Dictionary<string, string> { ["cpu"] = "500m" } } } }
        };

        private static object BuildServiceAccount() => new
        {
            apiVersion = "v1",
            kind = "ServiceAccount",
            metadata = new { name = "api-sa", @namespace = "prod", uid = "sa-1", resourceVersion = "5" },
            secrets = new[] { new { name = "api-sa-token" } },
            imagePullSecrets = new[] { new { name = "regcred" } },
            automountServiceAccountToken = true
        };

        private static object BuildRole() => new
        {
            apiVersion = "rbac.authorization.k8s.io/v1",
            kind = "Role",
            metadata = new { name = "pod-reader", @namespace = "prod", uid = "role-1", resourceVersion = "6" },
            rules = new[] { new { apiGroups = new[] { "" }, resources = new[] { "pods" }, verbs = new[] { "get", "list" } } }
        };

        private static object BuildRoleBinding() => new
        {
            apiVersion = "rbac.authorization.k8s.io/v1",
            kind = "RoleBinding",
            metadata = new { name = "read-pods", @namespace = "prod", uid = "rb-1", resourceVersion = "7" },
            roleRef = new { apiGroup = "rbac.authorization.k8s.io", kind = "Role", name = "pod-reader" },
            subjects = new[] { new { kind = "ServiceAccount", name = "api-sa", @namespace = "prod" } }
        };

        private static object BuildClusterRole() => new
        {
            apiVersion = "rbac.authorization.k8s.io/v1",
            kind = "ClusterRole",
            metadata = new { name = "view-nodes", uid = "cr-1", resourceVersion = "8" },
            rules = new[] { new { apiGroups = new[] { "" }, resources = new[] { "nodes" }, verbs = new[] { "get", "list" } } }
        };

        private static object BuildClusterRoleBinding() => new
        {
            apiVersion = "rbac.authorization.k8s.io/v1",
            kind = "ClusterRoleBinding",
            metadata = new { name = "view-nodes-binding", uid = "crb-1", resourceVersion = "9" },
            roleRef = new { apiGroup = "rbac.authorization.k8s.io", kind = "ClusterRole", name = "view-nodes" },
            subjects = new[] { new { kind = "Group", name = "vela:users" } }
        };

        private static object BuildPriorityClass() => new
        {
            apiVersion = "scheduling.k8s.io/v1",
            kind = "PriorityClass",
            metadata = new { name = "high-priority", uid = "pc-1", resourceVersion = "10" },
            value = 1000000,
            globalDefault = false,
            preemptionPolicy = "PreemptLowerPriority",
            description = "High priority workloads"
        };

        private static object BuildLease() => new
        {
            apiVersion = "coordination.k8s.io/v1",
            kind = "Lease",
            metadata = new { name = "leader-1", @namespace = "prod", uid = "lease-1", resourceVersion = "11" },
            spec = new { holderIdentity = "pod-1", leaseDurationSeconds = 15, leaseTransitions = 2 }
        };

        public async ValueTask DisposeAsync()
        {
            await _app.DisposeAsync();
            if (File.Exists(KubeconfigPath)) File.Delete(KubeconfigPath);
        }
    }

    private sealed class W3TestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _connection;

        public W3TestFactory(string kubeconfigPath)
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
