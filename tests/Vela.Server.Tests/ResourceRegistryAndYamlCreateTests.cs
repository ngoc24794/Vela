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
using Vela.Server.Kubernetes;
using Vela.Server.Watch;

namespace Vela.Server.Tests;

[Collection("KubeEnv")]
public sealed class ResourceRegistryAndYamlCreateTests : IAsyncLifetime
{
    private FakeRegistryKubeServer _fakeKube = null!;
    private RegistryTestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeRegistryKubeServer.StartAsync();
        _factory = new RegistryTestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public void Registry_Resolves_Core_And_Named_Group_Paths_And_Confirmation_Flags()
    {
        Assert.True(KubernetesResourceRegistry.TryGetByKind("pod", out var pod));
        Assert.Equal("Pod", pod.Kind);
        Assert.Equal("/api/v1/namespaces/prod/pods", pod.BuildCollectionPath("prod"));
        Assert.Equal("/api/v1/namespaces/prod/pods/api-1", pod.BuildItemPath("api-1", "prod"));
        Assert.Equal("/api/v1/pods", pod.BuildWatchPath());
        Assert.False(pod.RequiresDeleteConfirmation);

        Assert.True(KubernetesResourceRegistry.TryGetByKind("StatefulSet", out var sts));
        Assert.Equal("/apis/apps/v1/namespaces/prod/statefulsets", sts.BuildCollectionPath("prod"));
        Assert.Equal("/apis/apps/v1/namespaces/prod/statefulsets/db", sts.BuildItemPath("db", "prod"));
        Assert.Equal("/apis/apps/v1/statefulsets", sts.BuildWatchPath());

        Assert.True(KubernetesResourceRegistry.TryGetByPlural("horizontalpodautoscalers", out var hpa));
        Assert.Equal("HorizontalPodAutoscaler", hpa.Kind);
        Assert.Equal("autoscaling/v2", hpa.ExpectedApiVersion);
        Assert.Equal("/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers", hpa.BuildCollectionPath("prod"));

        Assert.True(KubernetesResourceRegistry.TryGetByKind("ClusterRole", out var cr));
        Assert.True(cr.IsClusterScoped);
        Assert.True(cr.RequiresDeleteConfirmation);
        Assert.Equal("/apis/rbac.authorization.k8s.io/v1/clusterroles/view-all", cr.BuildItemPath("view-all", "ignored"));

        string[] confirmKinds =
        [
            "Namespace", "Secret", "Node", "PersistentVolume", "PersistentVolumeClaim",
            "StorageClass", "ClusterRole", "ClusterRoleBinding", "CustomResourceDefinition"
        ];
        foreach (var k in confirmKinds)
        {
            Assert.True(KubernetesResourceRegistry.TryGetByKind(k, out var desc), $"Missing kind {k}");
            Assert.True(desc.RequiresDeleteConfirmation, $"Expected RequiresDeleteConfirmation=true for {k}");
        }
    }

    [Fact]
    public async Task Yaml_Create_Supports_DryRun_Create_Validation_And_Secret_Masking()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. Dry-run create ConfigMap
        var dryReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/resources/yaml")
        {
            Content = JsonContent.Create(new
            {
                yaml = """
                       apiVersion: v1
                       kind: ConfigMap
                       metadata:
                         name: app-cfg
                         namespace: prod
                       data:
                         ENV: production
                       """,
                dryRun = true
            })
        };
        dryReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var dryResp = await client.SendAsync(dryReq);
        Assert.Equal(HttpStatusCode.OK, dryResp.StatusCode);
        var dryJson = await dryResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(dryJson.GetProperty("dryRun").GetBoolean());
        Assert.Equal("configmap", dryJson.GetProperty("kind").GetString());
        Assert.Contains(_fakeKube.Requests, r => r.Method == "POST" && r.Path == "/api/v1/namespaces/prod/configmaps" && r.QueryString.Contains("dryRun=All"));

        // 2. Actual create Secret -> response YAML must mask data
        var secretReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/resources/yaml")
        {
            Content = JsonContent.Create(new
            {
                yaml = """
                       apiVersion: v1
                       kind: Secret
                       metadata:
                         name: db-pass
                         namespace: prod
                       type: Opaque
                       data:
                         password: c3VwZXJzZWNyZXQ=
                       """,
                dryRun = false
            })
        };
        secretReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var secretResp = await client.SendAsync(secretReq);
        Assert.Equal(HttpStatusCode.OK, secretResp.StatusCode);
        var secretJson = await secretResp.Content.ReadFromJsonAsync<JsonElement>();
        var returnedYaml = secretJson.GetProperty("yaml").GetString()!;
        Assert.DoesNotContain("c3VwZXJzZWNyZXQ=", returnedYaml);
        Assert.Contains("KioqKioqKio=", returnedYaml); // base64("********")

        // 3. Validation failures
        var emptyReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/resources/yaml")
        {
            Content = JsonContent.Create(new { yaml = "   " })
        };
        emptyReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.SendAsync(emptyReq)).StatusCode);

        var noNsReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/resources/yaml")
        {
            Content = JsonContent.Create(new
            {
                yaml = """
                       apiVersion: v1
                       kind: ConfigMap
                       metadata:
                         name: missing-ns
                       """
            })
        };
        noNsReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.SendAsync(noNsReq)).StatusCode);

        var unsupportedReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/resources/yaml")
        {
            Content = JsonContent.Create(new
            {
                yaml = """
                       apiVersion: v1
                       kind: UnknownKind
                       metadata:
                         name: foo
                       """
            })
        };
        unsupportedReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.SendAsync(unsupportedReq)).StatusCode);
    }

    [Fact]
    public async Task Generalized_Delete_Enforces_ConfirmName_For_High_Impact_Kinds()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // PVC without confirmName -> 400 CONFIRMATION_REQUIRED
        var noConfirm = new HttpRequestMessage(HttpMethod.Delete, "/api/v1/resources/PersistentVolumeClaim/data-pvc?namespace=prod");
        noConfirm.Headers.Add("X-CSRF-TOKEN", csrf);
        var noConfirmResp = await client.SendAsync(noConfirm);
        Assert.Equal(HttpStatusCode.BadRequest, noConfirmResp.StatusCode);

        // PVC with confirmName -> 200 OK
        var withConfirm = new HttpRequestMessage(HttpMethod.Delete, "/api/v1/resources/PersistentVolumeClaim/data-pvc?namespace=prod")
        {
            Content = JsonContent.Create(new { confirmName = "data-pvc" })
        };
        withConfirm.Headers.Add("X-CSRF-TOKEN", csrf);
        var okResp = await client.SendAsync(withConfirm);
        Assert.Equal(HttpStatusCode.OK, okResp.StatusCode);
        Assert.Contains(_fakeKube.Requests, r => r.Method == "DELETE" && r.Path == "/api/v1/namespaces/prod/persistentvolumeclaims/data-pvc");

        // ClusterRole with confirmName -> 200 OK
        var crDelete = new HttpRequestMessage(HttpMethod.Delete, "/api/v1/resources/ClusterRole/custom-reader")
        {
            Content = JsonContent.Create(new { confirmName = "custom-reader" })
        };
        crDelete.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(crDelete)).StatusCode);
        Assert.Contains(_fakeKube.Requests, r => r.Method == "DELETE" && r.Path == "/apis/rbac.authorization.k8s.io/v1/clusterroles/custom-reader");
    }

    [Fact]
    public void Watch_MapWatchObject_Masks_Secret_Data_And_Supports_ConfigMap_And_Generic_Kinds()
    {
        using var secretDoc = JsonDocument.Parse("""
            {
              "apiVersion": "v1",
              "kind": "Secret",
              "metadata": { "name": "api-secret", "namespace": "prod", "resourceVersion": "55" },
              "type": "Opaque",
              "data": { "token": "c3VwZXJzZWNyZXQ=" }
            }
            """);

        var mappedSecret = WatchSubscriptionManager.MapWatchObject("Secret", secretDoc.RootElement);
        var secretJson = JsonSerializer.Serialize(mappedSecret);
        Assert.DoesNotContain("c3VwZXJzZWNyZXQ=", secretJson);
        Assert.DoesNotContain("\"data\"", secretJson, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("api-secret", secretJson);
        Assert.Contains("token", secretJson);

        using var cmDoc = JsonDocument.Parse("""
            {
              "apiVersion": "v1",
              "kind": "ConfigMap",
              "metadata": { "name": "app-cfg", "namespace": "prod", "resourceVersion": "56" },
              "data": { "MODE": "prod" }
            }
            """);
        var mappedCm = WatchSubscriptionManager.MapWatchObject("ConfigMap", cmDoc.RootElement);
        var cmJson = JsonSerializer.Serialize(mappedCm);
        Assert.Contains("app-cfg", cmJson);
        Assert.Contains("MODE", cmJson);

        using var stsDoc = JsonDocument.Parse("""
            {
              "apiVersion": "apps/v1",
              "kind": "StatefulSet",
              "metadata": { "name": "pg-primary", "namespace": "prod", "resourceVersion": "57", "labels": { "app": "pg" } },
              "status": { "replicas": 1, "readyReplicas": 1 }
            }
            """);
        var mappedSts = WatchSubscriptionManager.MapWatchObject("StatefulSet", stsDoc.RootElement);
        var stsJson = JsonSerializer.Serialize(mappedSts);
        Assert.Contains("pg-primary", stsJson);
        Assert.Contains("readyReplicas", stsJson);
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

    private sealed class FakeRegistryKubeServer : IAsyncDisposable
    {
        public sealed record RecordedRequest(string Method, string Path, string QueryString);

        private readonly WebApplication _app;
        public ConcurrentQueue<RecordedRequest> Requests { get; }
        public string KubeconfigPath { get; }

        private FakeRegistryKubeServer(WebApplication app, string kubeconfigPath, ConcurrentQueue<RecordedRequest> requests)
        {
            _app = app;
            KubeconfigPath = kubeconfigPath;
            Requests = requests;
        }

        public static async Task<FakeRegistryKubeServer> StartAsync()
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            var app = builder.Build();
            var requests = new ConcurrentQueue<RecordedRequest>();

            app.Map("/{**catchAll}", async ctx =>
            {
                var path = ctx.Request.Path.Value ?? "/";
                var qs = ctx.Request.QueryString.Value ?? string.Empty;
                requests.Enqueue(new RecordedRequest(ctx.Request.Method, path, qs));

                ctx.Response.ContentType = "application/json";
                if (ctx.Request.Method == "POST")
                {
                    using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
                    var body = await reader.ReadToEndAsync();
                    using var doc = JsonDocument.Parse(body);
                    var root = doc.RootElement.Clone();
                    var kind = root.GetProperty("kind").GetString();
                    var apiVersion = root.GetProperty("apiVersion").GetString();
                    var meta = root.GetProperty("metadata");
                    var name = meta.GetProperty("name").GetString();
                    var ns = meta.TryGetProperty("namespace", out var nsEl) ? nsEl.GetString() : null;

                    if (string.Equals(kind, "Secret", StringComparison.Ordinal))
                    {
                        await ctx.Response.WriteAsJsonAsync(new
                        {
                            apiVersion,
                            kind,
                            metadata = new { name, @namespace = ns, resourceVersion = "901" },
                            type = "Opaque",
                            data = new Dictionary<string, string> { ["password"] = "c3VwZXJzZWNyZXQ=" }
                        });
                        return;
                    }

                    await ctx.Response.WriteAsJsonAsync(new
                    {
                        apiVersion,
                        kind,
                        metadata = new { name, @namespace = ns, resourceVersion = "900" }
                    });
                    return;
                }

                if (ctx.Request.Method == "DELETE")
                {
                    await ctx.Response.WriteAsJsonAsync(new { kind = "Status", status = "Success" });
                    return;
                }

                ctx.Response.StatusCode = 404;
            });

            await app.StartAsync();
            var addresses = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses;
            var baseUrl = addresses.First().TrimEnd('/');

            var kcPath = Path.Combine(Path.GetTempPath(), $"vela-reg-kc-{Guid.NewGuid():N}.yaml");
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

            return new FakeRegistryKubeServer(app, kcPath, requests);
        }

        public async ValueTask DisposeAsync()
        {
            await _app.DisposeAsync();
            if (File.Exists(KubeconfigPath))
            {
                File.Delete(KubeconfigPath);
            }
        }
    }

    private sealed class RegistryTestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _connection;
        private readonly string _kubeconfigPath;

        public RegistryTestFactory(string kubeconfigPath)
        {
            _kubeconfigPath = kubeconfigPath;
            _connection = new SqliteConnection("Data Source=:memory:");
            _connection.Open();

            Environment.SetEnvironmentVariable("VELA_DB_PROVIDER", "postgres");
            Environment.SetEnvironmentVariable("VELA_DB_CONNECTION", "Host=localhost;Database=vela_test;Username=vela;Password=vela");
            Environment.SetEnvironmentVariable("VELA_DEV_AUTO_MIGRATE", "false");
            Environment.SetEnvironmentVariable("VELA_BOOTSTRAP_ADMIN_USER", "admin");
            Environment.SetEnvironmentVariable("VELA_BOOTSTRAP_ADMIN_PASSWORD", "BootstrapTempPassword!123");
            Environment.SetEnvironmentVariable("VELA_COOKIE_SECURE", "false");
            Environment.SetEnvironmentVariable("VELA_KUBECONFIG", _kubeconfigPath);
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
