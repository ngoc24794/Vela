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
public sealed class CustomResourceTests : IAsyncLifetime
{
    private FakeCrdKubeServer _fakeKube = null!;
    private CrdTestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeCrdKubeServer.StartAsync();
        _factory = new CrdTestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task Crds_And_Generic_Custom_Resources_Namespaced_And_ClusterScoped_Work_With_Audit()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. CRDs list & detail
        var crdList = await (await client.GetAsync("/api/v1/crds")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(crdList.GetProperty("items").EnumerateArray());
        var crdDetail = await (await client.GetAsync("/api/v1/crds/certificates.cert-manager.io")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Certificate", crdDetail.GetProperty("kind").GetString());
        Assert.True(crdDetail.GetProperty("established").GetBoolean());
        Assert.Equal("Ready", crdDetail.GetProperty("versions")[0].GetProperty("additionalPrinterColumns")[0].GetProperty("name").GetString());

        // 2. Namespaced CR list, detail, YAML get
        var nsCrList = await (await client.GetAsync("/api/v1/custom-resources/cert-manager.io/v1/certificates?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(nsCrList.GetProperty("items").EnumerateArray());
        var nsCrDetail = await (await client.GetAsync("/api/v1/custom-resources/cert-manager.io/v1/certificates/app-tls?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Ready", nsCrDetail.GetProperty("conditions")[0].GetProperty("type").GetString());

        var nsCrYaml = await (await client.GetAsync("/api/v1/custom-resources/cert-manager.io/v1/certificates/app-tls/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("kind: Certificate", nsCrYaml.GetProperty("yaml").GetString()!);

        // 3. Namespaced CR YAML apply (success & 409 conflict)
        var applyReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/custom-resources/cert-manager.io/v1/certificates/app-tls/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new
            {
                yaml = """
                       apiVersion: cert-manager.io/v1
                       kind: Certificate
                       metadata:
                         name: app-tls
                         namespace: prod
                       spec:
                         secretName: app-tls-secret
                       """,
                resourceVersion = "200",
                dryRun = false
            })
        };
        applyReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(applyReq)).StatusCode);

        var conflictReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/custom-resources/cert-manager.io/v1/certificates/app-tls/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new
            {
                yaml = """
                       apiVersion: cert-manager.io/v1
                       kind: Certificate
                       metadata:
                         name: app-tls
                         namespace: prod
                       """,
                resourceVersion = "999",
                dryRun = false
            })
        };
        conflictReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.Conflict, (await client.SendAsync(conflictReq)).StatusCode);

        // 4. Cluster-scoped CR list, detail, create, delete
        var clList = await (await client.GetAsync("/api/v1/custom-resources/cert-manager.io/v1/clusterissuers")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Single(clList.GetProperty("items").EnumerateArray());
        var clDetail = await (await client.GetAsync("/api/v1/custom-resources/cert-manager.io/v1/clusterissuers/letsencrypt")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("letsencrypt", clDetail.GetProperty("name").GetString());

        var createReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/custom-resources/cert-manager.io/v1/clusterissuers/yaml")
        {
            Content = JsonContent.Create(new
            {
                yaml = """
                       apiVersion: cert-manager.io/v1
                       kind: ClusterIssuer
                       metadata:
                         name: staging-issuer
                       spec:
                         selfSigned: {}
                       """,
                dryRun = false
            })
        };
        createReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(createReq)).StatusCode);

        var delReq = new HttpRequestMessage(HttpMethod.Delete, "/api/v1/custom-resources/cert-manager.io/v1/clusterissuers/staging-issuer");
        delReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(delReq)).StatusCode);

        // 5. Path traversal validation -> 400
        Assert.Equal(HttpStatusCode.BadRequest, (await client.GetAsync("/api/v1/custom-resources/..%2F..%2Fapi/v1/secrets")).StatusCode);

        // 6. Impersonation & Audit verification
        Assert.All(_fakeKube.Requests, r => Assert.Equal("vela:admin", r.ImpersonateUser));

        var auditResp = await client.GetAsync("/api/v1/audit?pageSize=50");
        var actions = (await auditResp.Content.ReadFromJsonAsync<JsonElement>())
            .GetProperty("items")
            .EnumerateArray()
            .Select(i => i.GetProperty("action").GetString())
            .ToList();
        Assert.Contains("yaml_apply", actions);
        Assert.Contains("yaml_create", actions);
        Assert.Contains("delete", actions);
    }

    [Fact]
    public void Watch_MapWatchObject_Supports_CustomResourceDefinition()
    {
        using var crdDoc = JsonDocument.Parse("""
            {
              "apiVersion": "apiextensions.k8s.io/v1",
              "kind": "CustomResourceDefinition",
              "metadata": { "name": "certificates.cert-manager.io", "resourceVersion": "10" },
              "spec": {
                "group": "cert-manager.io",
                "scope": "Namespaced",
                "names": { "kind": "Certificate", "plural": "certificates", "shortNames": ["cert"] },
                "versions": [{ "name": "v1", "served": true, "storage": true }]
              },
              "status": { "conditions": [{ "type": "Established", "status": "True" }] }
            }
            """);

        var json = JsonSerializer.Serialize(WatchSubscriptionManager.MapWatchObject("CustomResourceDefinition", crdDoc.RootElement));
        Assert.Contains("certificates.cert-manager.io", json);
        Assert.Contains("\"established\":true", json);
    }

    private static async Task<string> LoginAsync(HttpClient client, string username, string password, string newPassword)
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

        return csrf;
    }

    private sealed class FakeCrdKubeServer : IAsyncDisposable
    {
        public sealed record RecordedRequest(string Method, string Path, string? ImpersonateUser);

        private readonly WebApplication _app;
        public ConcurrentQueue<RecordedRequest> Requests { get; }
        public string KubeconfigPath { get; }

        private FakeCrdKubeServer(WebApplication app, string kubeconfigPath, ConcurrentQueue<RecordedRequest> requests)
        {
            _app = app;
            KubeconfigPath = kubeconfigPath;
            Requests = requests;
        }

        public static async Task<FakeCrdKubeServer> StartAsync()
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

                if (ctx.Request.Method == "GET" && path == "/apis/apiextensions.k8s.io/v1/customresourcedefinitions")
                {
                    await ctx.Response.WriteAsJsonAsync(new { apiVersion = "apiextensions.k8s.io/v1", kind = "CustomResourceDefinitionList", metadata = new { resourceVersion = "10" }, items = new[] { BuildCrd() } });
                    return;
                }
                if (ctx.Request.Method == "GET" && path == "/apis/apiextensions.k8s.io/v1/customresourcedefinitions/certificates.cert-manager.io")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildCrd());
                    return;
                }
                if (ctx.Request.Method == "GET" && path == "/apis/cert-manager.io/v1/namespaces/prod/certificates")
                {
                    await ctx.Response.WriteAsJsonAsync(new { apiVersion = "cert-manager.io/v1", kind = "CertificateList", metadata = new { resourceVersion = "200" }, items = new[] { BuildCertificate() } });
                    return;
                }
                if (ctx.Request.Method == "GET" && path == "/apis/cert-manager.io/v1/namespaces/prod/certificates/app-tls")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildCertificate());
                    return;
                }
                if (ctx.Request.Method == "PUT" && path == "/apis/cert-manager.io/v1/namespaces/prod/certificates/app-tls")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildCertificate("201"));
                    return;
                }
                if (ctx.Request.Method == "GET" && path == "/apis/cert-manager.io/v1/clusterissuers")
                {
                    await ctx.Response.WriteAsJsonAsync(new { apiVersion = "cert-manager.io/v1", kind = "ClusterIssuerList", metadata = new { resourceVersion = "300" }, items = new[] { BuildClusterIssuer("letsencrypt") } });
                    return;
                }
                if (ctx.Request.Method == "GET" && path == "/apis/cert-manager.io/v1/clusterissuers/letsencrypt")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildClusterIssuer("letsencrypt"));
                    return;
                }
                if (ctx.Request.Method == "POST" && path == "/apis/cert-manager.io/v1/clusterissuers")
                {
                    await ctx.Response.WriteAsJsonAsync(BuildClusterIssuer("staging-issuer", "301"));
                    return;
                }
                if (ctx.Request.Method == "DELETE" && path == "/apis/cert-manager.io/v1/clusterissuers/staging-issuer")
                {
                    await ctx.Response.WriteAsJsonAsync(new { kind = "Status", status = "Success" });
                    return;
                }

                ctx.Response.StatusCode = 404;
            });

            await app.StartAsync();
            var baseUrl = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First().TrimEnd('/');
            var kcPath = Path.Combine(Path.GetTempPath(), $"vela-w4-kc-{Guid.NewGuid():N}.yaml");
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

            return new FakeCrdKubeServer(app, kcPath, requests);
        }

        private static object BuildCrd() => new
        {
            apiVersion = "apiextensions.k8s.io/v1",
            kind = "CustomResourceDefinition",
            metadata = new { name = "certificates.cert-manager.io", uid = "crd-1", resourceVersion = "10" },
            spec = new
            {
                group = "cert-manager.io",
                scope = "Namespaced",
                names = new { kind = "Certificate", plural = "certificates", singular = "certificate", shortNames = new[] { "cert", "certs" } },
                versions = new[]
                {
                    new
                    {
                        name = "v1",
                        served = true,
                        storage = true,
                        additionalPrinterColumns = new[]
                        {
                            new { name = "Ready", type = "string", jsonPath = ".status.conditions[?(@.type==\"Ready\")].status", description = "Certificate ready status" }
                        }
                    }
                }
            },
            status = new { conditions = new[] { new { type = "Established", status = "True" } } }
        };

        private static object BuildCertificate(string rv = "200") => new
        {
            apiVersion = "cert-manager.io/v1",
            kind = "Certificate",
            metadata = new { name = "app-tls", @namespace = "prod", uid = "cert-1", resourceVersion = rv },
            spec = new { secretName = "app-tls-secret" },
            status = new { conditions = new[] { new { type = "Ready", status = "True", reason = "Ready", message = "Certificate is up to date" } } }
        };

        private static object BuildClusterIssuer(string name, string rv = "300") => new
        {
            apiVersion = "cert-manager.io/v1",
            kind = "ClusterIssuer",
            metadata = new { name, uid = "ci-1", resourceVersion = rv },
            spec = new { selfSigned = new { } },
            status = new { conditions = new[] { new { type = "Ready", status = "True" } } }
        };

        public async ValueTask DisposeAsync()
        {
            await _app.DisposeAsync();
            if (File.Exists(KubeconfigPath)) File.Delete(KubeconfigPath);
        }
    }

    private sealed class CrdTestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _connection;

        public CrdTestFactory(string kubeconfigPath)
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
