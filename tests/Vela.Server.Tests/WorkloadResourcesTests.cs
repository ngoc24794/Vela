using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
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
public sealed class WorkloadResourcesTests : IAsyncLifetime
{
    private FakeWorkloadKubeServer _fakeKube = null!;
    private WorkloadTestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeWorkloadKubeServer.StartAsync();
        _factory = new WorkloadTestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task List_And_Detail_For_All_Wave1_Workloads_And_Namespace_Work_With_Impersonation()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // Namespace detail
        var nsResp = await client.GetAsync("/api/v1/namespaces/prod");
        Assert.Equal(HttpStatusCode.OK, nsResp.StatusCode);
        var nsJson = await nsResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("prod", nsJson.GetProperty("name").GetString());
        Assert.Equal("Active", nsJson.GetProperty("status").GetString());
        Assert.Contains("kubernetes", nsJson.GetProperty("finalizers").EnumerateArray().Select(x => x.GetString()));

        // StatefulSet list & detail
        var stsList = await (await client.GetAsync("/api/v1/namespaces/prod/statefulsets")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(stsList.GetProperty("items").EnumerateArray());
        var stsDetail = await (await client.GetAsync("/api/v1/namespaces/prod/statefulsets/pg")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("pg-headless", stsDetail.GetProperty("serviceName").GetString());
        Assert.Single(stsDetail.GetProperty("volumeClaimTemplates").EnumerateArray());

        // DaemonSet list & detail
        var dsList = await (await client.GetAsync("/api/v1/namespaces/prod/daemonsets")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(dsList.GetProperty("items").EnumerateArray());
        var dsDetail = await (await client.GetAsync("/api/v1/namespaces/prod/daemonsets/node-exporter")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(3, dsDetail.GetProperty("numberReady").GetInt32());

        // ReplicaSet list & detail
        var rsList = await (await client.GetAsync("/api/v1/namespaces/prod/replicasets")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(rsList.GetProperty("items").EnumerateArray());
        var rsDetail = await (await client.GetAsync("/api/v1/namespaces/prod/replicasets/api-7f8c9")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Deployment", rsDetail.GetProperty("ownerReferences")[0].GetProperty("kind").GetString());

        // Job list & detail
        var jobList = await (await client.GetAsync("/api/v1/namespaces/prod/jobs")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(jobList.GetProperty("items").EnumerateArray());
        var jobDetail = await (await client.GetAsync("/api/v1/namespaces/prod/jobs/migrate-db")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Complete", jobDetail.GetProperty("status").GetString());
        Assert.True(jobDetail.GetProperty("durationSeconds").GetInt64() >= 30);

        // CronJob list & detail
        var cjList = await (await client.GetAsync("/api/v1/namespaces/prod/cronjobs")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(cjList.GetProperty("items").EnumerateArray());
        var cjDetail = await (await client.GetAsync("/api/v1/namespaces/prod/cronjobs/nightly-backup")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("0 2 * * *", cjDetail.GetProperty("schedule").GetString());
        Assert.Single(cjDetail.GetProperty("activeJobs").EnumerateArray());

        // Verify impersonation headers sent to fake kube-apiserver
        Assert.All(_fakeKube.Requests, r => Assert.Equal("vela:admin", r.ImpersonateUser));
    }

    [Fact]
    public async Task All_Six_Specialized_Workload_Actions_And_Audit_Work()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. StatefulSet scale (invalid negative -> 400, valid -> 200)
        var badScale = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/statefulsets/pg/scale")
        {
            Content = JsonContent.Create(new { replicas = -1 })
        };
        badScale.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.SendAsync(badScale)).StatusCode);

        var scaleReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/statefulsets/pg/scale")
        {
            Content = JsonContent.Create(new { replicas = 4 })
        };
        scaleReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var scaleResp = await client.SendAsync(scaleReq);
        Assert.Equal(HttpStatusCode.OK, scaleResp.StatusCode);
        Assert.Equal(4, (await scaleResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("replicas").GetInt32());

        // 2. StatefulSet restart
        var stsRestartReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/statefulsets/pg/restart")
        {
            Content = JsonContent.Create(new { })
        };
        stsRestartReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(stsRestartReq)).StatusCode);
        Assert.Contains(_fakeKube.Requests, r => r.Method == "PATCH" && r.Path == "/apis/apps/v1/namespaces/prod/statefulsets/pg" && r.Body.Contains("kubectl.kubernetes.io/restartedAt"));

        // 3. DaemonSet restart
        var dsRestartReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/daemonsets/node-exporter/restart")
        {
            Content = JsonContent.Create(new { })
        };
        dsRestartReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(dsRestartReq)).StatusCode);
        Assert.Contains(_fakeKube.Requests, r => r.Method == "PATCH" && r.Path == "/apis/apps/v1/namespaces/prod/daemonsets/node-exporter" && r.Body.Contains("kubectl.kubernetes.io/restartedAt"));

        // 4. CronJob trigger
        var triggerReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cronjobs/nightly-backup/trigger");
        triggerReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var triggerResp = await client.SendAsync(triggerReq);
        Assert.Equal(HttpStatusCode.Created, triggerResp.StatusCode);
        var triggerJson = await triggerResp.Content.ReadFromJsonAsync<JsonElement>();
        var triggeredName = triggerJson.GetProperty("name").GetString()!;
        Assert.StartsWith("nightly-backup-manual-", triggeredName);
        Assert.True(triggeredName.Length <= 63);
        Assert.Contains(_fakeKube.Requests, r =>
            r.Method == "POST" &&
            r.Path == "/apis/batch/v1/namespaces/prod/jobs" &&
            r.Body.Contains("cronjob.kubernetes.io/instantiate") &&
            r.Body.Contains("nightly-backup"));

        // 5. CronJob suspend
        var suspendReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cronjobs/nightly-backup/suspend")
        {
            Content = JsonContent.Create(new { suspend = true })
        };
        suspendReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var suspendResp = await client.SendAsync(suspendReq);
        Assert.Equal(HttpStatusCode.OK, suspendResp.StatusCode);
        Assert.True((await suspendResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("suspend").GetBoolean());

        // 6. Job rerun (strips controller-uid / job-name labels and selector)
        var rerunReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/jobs/migrate-db/rerun");
        rerunReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var rerunResp = await client.SendAsync(rerunReq);
        Assert.Equal(HttpStatusCode.Created, rerunResp.StatusCode);
        var rerunJson = await rerunResp.Content.ReadFromJsonAsync<JsonElement>();
        var rerunName = rerunJson.GetProperty("name").GetString()!;
        Assert.StartsWith("migrate-db-rerun-", rerunName);
        Assert.True(rerunName.Length <= 63);

        var rerunK8sReq = _fakeKube.Requests.Last(r => r.Method == "POST" && r.Path == "/apis/batch/v1/namespaces/prod/jobs");
        Assert.DoesNotContain("controller-uid", rerunK8sReq.Body);
        Assert.DoesNotContain("job-name", rerunK8sReq.Body);
        Assert.DoesNotContain("\"selector\"", rerunK8sReq.Body);

        // Verify audit entries
        var auditResp = await client.GetAsync("/api/v1/audit?pageSize=50");
        Assert.Equal(HttpStatusCode.OK, auditResp.StatusCode);
        var actions = (await auditResp.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("items")
            .EnumerateArray()
            .Select(i => i.GetProperty("action").GetString())
            .ToList();
        Assert.Contains("scale", actions);
        Assert.Contains("restart", actions);
        Assert.Contains("cronjob_trigger", actions);
        Assert.Contains("cronjob_suspend", actions);
        Assert.Contains("job_rerun", actions);
    }

    [Fact]
    public void Watch_MapWatchObject_Uses_Typed_Workload_Mappers()
    {
        using var jobDoc = JsonDocument.Parse("""
            {
              "apiVersion": "batch/v1",
              "kind": "Job",
              "metadata": { "name": "nightly-1", "namespace": "prod", "resourceVersion": "77" },
              "spec": { "completions": 1, "parallelism": 1, "template": { "spec": { "containers": [{ "name": "c", "image": "busybox:1.36" }] } } },
              "status": { "succeeded": 1, "conditions": [{ "type": "Complete", "status": "True" }] }
            }
            """);

        var mapped = WatchSubscriptionManager.MapWatchObject("Job", jobDoc.RootElement);
        var json = JsonSerializer.Serialize(mapped);
        Assert.Contains("nightly-1", json);
        Assert.Contains("Complete", json);
        Assert.Contains("busybox:1.36", json);
    }

    private static async Task<string> LoginAsync(HttpClient client, string username, string password, string? newPassword = null)
    {
        var resp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password });
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = json.GetProperty("csrfToken").GetString()!;

        if (newPassword is not null && json.GetProperty("mustChangePassword").GetBoolean())
        {
            var cpReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
            {
                Content = JsonContent.Create(new { currentPassword = password, newPassword })
            };
            cpReq.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(cpReq)).StatusCode);
        }

        return csrf;
    }

    private sealed class FakeWorkloadKubeServer : IAsyncDisposable
    {
        public sealed record RecordedRequest(string Method, string Path, string? ImpersonateUser, string Body);

        private readonly WebApplication _app;
        public ConcurrentQueue<RecordedRequest> Requests { get; }
        public string KubeconfigPath { get; }

        private FakeWorkloadKubeServer(WebApplication app, string kubeconfigPath, ConcurrentQueue<RecordedRequest> requests)
        {
            _app = app;
            KubeconfigPath = kubeconfigPath;
            Requests = requests;
        }

        public static async Task<FakeWorkloadKubeServer> StartAsync()
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            var app = builder.Build();
            var requests = new ConcurrentQueue<RecordedRequest>();

            app.Map("/{**catchAll}", async ctx =>
            {
                var path = ctx.Request.Path.Value ?? "/";
                var impUser = ctx.Request.Headers["Impersonate-User"].FirstOrDefault();
                string body = string.Empty;
                if (ctx.Request.ContentLength is > 0 || ctx.Request.Method is "POST" or "PUT" or "PATCH")
                {
                    using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
                    body = await reader.ReadToEndAsync();
                }

                requests.Enqueue(new RecordedRequest(ctx.Request.Method, path, impUser, body));
                ctx.Response.ContentType = "application/json";

                if (ctx.Request.Method == "GET" && path == "/api/v1/namespaces/prod")
                {
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "v1",
                        kind = "Namespace",
                        metadata = new { name = "prod", uid = "ns-1", resourceVersion = "10", labels = new Dictionary<string, string> { ["env"] = "prod" } },
                        spec = new { finalizers = new[] { "kubernetes" } },
                        status = new { phase = "Active" }
                    });
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/apps/v1/namespaces/prod/statefulsets")
                {
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "apps/v1",
                        kind = "StatefulSetList",
                        metadata = new { resourceVersion = "20" },
                        items = new[] { BuildStatefulSet() }
                    });
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/apps/v1/namespaces/prod/statefulsets/pg")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildStatefulSet());
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/apps/v1/namespaces/prod/statefulsets/pg/scale")
                {
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "autoscaling/v1",
                        kind = "Scale",
                        metadata = new { name = "pg", @namespace = "prod", resourceVersion = "21" },
                        spec = new { replicas = 3 }
                    });
                    return;
                }

                if (ctx.Request.Method == "PATCH" && path == "/apis/apps/v1/namespaces/prod/statefulsets/pg/scale")
                {
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "autoscaling/v1",
                        kind = "Scale",
                        metadata = new { name = "pg", @namespace = "prod", resourceVersion = "22" },
                        spec = new { replicas = 4 }
                    });
                    return;
                }

                if (ctx.Request.Method == "PATCH" && path == "/apis/apps/v1/namespaces/prod/statefulsets/pg")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildStatefulSet("23"));
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/apps/v1/namespaces/prod/daemonsets")
                {
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "apps/v1",
                        kind = "DaemonSetList",
                        metadata = new { resourceVersion = "30" },
                        items = new[] { BuildDaemonSet() }
                    });
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/apps/v1/namespaces/prod/daemonsets/node-exporter")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildDaemonSet());
                    return;
                }

                if (ctx.Request.Method == "PATCH" && path == "/apis/apps/v1/namespaces/prod/daemonsets/node-exporter")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildDaemonSet("31"));
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/apps/v1/namespaces/prod/replicasets")
                {
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "apps/v1",
                        kind = "ReplicaSetList",
                        metadata = new { resourceVersion = "40" },
                        items = new[] { BuildReplicaSet() }
                    });
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/apps/v1/namespaces/prod/replicasets/api-7f8c9")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildReplicaSet());
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/batch/v1/namespaces/prod/jobs")
                {
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "batch/v1",
                        kind = "JobList",
                        metadata = new { resourceVersion = "50" },
                        items = new[] { BuildJob() }
                    });
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/batch/v1/namespaces/prod/jobs/migrate-db")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildJob());
                    return;
                }

                if (ctx.Request.Method == "POST" && path == "/apis/batch/v1/namespaces/prod/jobs")
                {
                    using var doc = JsonDocument.Parse(body);
                    var jobName = doc.RootElement.GetProperty("metadata").GetProperty("name").GetString()!;
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "batch/v1",
                        kind = "Job",
                        metadata = new { name = jobName, @namespace = "prod", uid = "job-new-1", resourceVersion = "55" },
                        spec = new { completions = 1, parallelism = 1, template = new { spec = new { containers = new[] { new { name = "run", image = "alpine:3.20" } } } } },
                        status = new { active = 1 }
                    });
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/batch/v1/namespaces/prod/cronjobs")
                {
                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion = "batch/v1",
                        kind = "CronJobList",
                        metadata = new { resourceVersion = "60" },
                        items = new[] { BuildCronJob() }
                    });
                    return;
                }

                if (ctx.Request.Method == "GET" && path == "/apis/batch/v1/namespaces/prod/cronjobs/nightly-backup")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildCronJob());
                    return;
                }

                if (ctx.Request.Method == "PATCH" && path == "/apis/batch/v1/namespaces/prod/cronjobs/nightly-backup")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildCronJob(suspend: true, rv: "61"));
                    return;
                }

                ctx.Response.StatusCode = 404;
            });

            await app.StartAsync();
            var baseUrl = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First().TrimEnd('/');
            var kcPath = Path.Combine(Path.GetTempPath(), $"vela-w1-kc-{Guid.NewGuid():N}.yaml");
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

            return new FakeWorkloadKubeServer(app, kcPath, requests);
        }

        private static object BuildStatefulSet(string rv = "20") => new
        {
            apiVersion = "apps/v1",
            kind = "StatefulSet",
            metadata = new { name = "pg", @namespace = "prod", uid = "sts-1", resourceVersion = rv },
            spec = new
            {
                replicas = 3,
                serviceName = "pg-headless",
                updateStrategy = new { type = "RollingUpdate" },
                selector = new { matchLabels = new Dictionary<string, string> { ["app"] = "pg" } },
                template = new { spec = new { containers = new[] { new { name = "pg", image = "postgres:16" } } } },
                volumeClaimTemplates = new[]
                {
                    new
                    {
                        metadata = new { name = "data" },
                        spec = new { storageClassName = "fast-ssd", accessModes = new[] { "ReadWriteOnce" }, resources = new { requests = new Dictionary<string, string> { ["storage"] = "20Gi" } } }
                    }
                }
            },
            status = new { readyReplicas = 3, currentReplicas = 3, updatedReplicas = 3 }
        };

        private static object BuildDaemonSet(string rv = "30") => new
        {
            apiVersion = "apps/v1",
            kind = "DaemonSet",
            metadata = new { name = "node-exporter", @namespace = "prod", uid = "ds-1", resourceVersion = rv },
            spec = new
            {
                updateStrategy = new { type = "RollingUpdate" },
                selector = new { matchLabels = new Dictionary<string, string> { ["app"] = "node-exporter" } },
                template = new { spec = new { nodeSelector = new Dictionary<string, string> { ["os"] = "linux" }, containers = new[] { new { name = "exp", image = "prom/node-exporter:v1.8" } } } }
            },
            status = new { desiredNumberScheduled = 3, currentNumberScheduled = 3, numberReady = 3, updatedNumberScheduled = 3, numberAvailable = 3 }
        };

        private static object BuildReplicaSet() => new
        {
            apiVersion = "apps/v1",
            kind = "ReplicaSet",
            metadata = new
            {
                name = "api-7f8c9",
                @namespace = "prod",
                uid = "rs-1",
                resourceVersion = "40",
                ownerReferences = new[] { new { kind = "Deployment", name = "api", uid = "dep-1", controller = true } }
            },
            spec = new
            {
                replicas = 2,
                selector = new { matchLabels = new Dictionary<string, string> { ["app"] = "api" } },
                template = new { spec = new { containers = new[] { new { name = "api", image = "nginx:1.27" } } } }
            },
            status = new { readyReplicas = 2, availableReplicas = 2 }
        };

        private static object BuildJob() => new
        {
            apiVersion = "batch/v1",
            kind = "Job",
            metadata = new { name = "migrate-db", @namespace = "prod", uid = "job-1", resourceVersion = "50" },
            spec = new
            {
                completions = 1,
                parallelism = 1,
                selector = new { matchLabels = new Dictionary<string, string> { ["controller-uid"] = "job-1" } },
                template = new
                {
                    metadata = new
                    {
                        labels = new Dictionary<string, string>
                        {
                            ["controller-uid"] = "job-1",
                            ["batch.kubernetes.io/controller-uid"] = "job-1",
                            ["job-name"] = "migrate-db",
                            ["batch.kubernetes.io/job-name"] = "migrate-db",
                            ["app"] = "migrate"
                        }
                    },
                    spec = new { containers = new[] { new { name = "migrate", image = "migrate:v4" } } }
                }
            },
            status = new
            {
                succeeded = 1,
                startTime = "2026-12-17T10:00:00Z",
                completionTime = "2026-12-17T10:00:35Z",
                conditions = new[] { new { type = "Complete", status = "True" } }
            }
        };

        private static object BuildCronJob(bool suspend = false, string rv = "60") => new
        {
            apiVersion = "batch/v1",
            kind = "CronJob",
            metadata = new { name = "nightly-backup", @namespace = "prod", uid = "cj-1", resourceVersion = rv },
            spec = new
            {
                schedule = "0 2 * * *",
                suspend,
                concurrencyPolicy = "Forbid",
                successfulJobsHistoryLimit = 3,
                failedJobsHistoryLimit = 1,
                jobTemplate = new
                {
                    metadata = new { labels = new Dictionary<string, string> { ["job"] = "backup" } },
                    spec = new { template = new { spec = new { containers = new[] { new { name = "backup", image = "backup:1.0" } } } } }
                }
            },
            status = new
            {
                active = new[] { new { name = "nightly-backup-123", @namespace = "prod", uid = "j-123" } },
                lastScheduleTime = "2026-12-17T02:00:00Z",
                lastSuccessfulTime = "2026-12-17T02:01:00Z"
            }
        };

        public async ValueTask DisposeAsync()
        {
            await _app.DisposeAsync();
            if (File.Exists(KubeconfigPath)) File.Delete(KubeconfigPath);
        }
    }

    private sealed class WorkloadTestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _connection;

        public WorkloadTestFactory(string kubeconfigPath)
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
