using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using k8s.Models;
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
using Vela.Server.Errors;
using Vela.Server.Kubernetes.Rbac;

namespace Vela.Server.Tests;

public sealed class RbacMutationValidatorTests
{
    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("Invalid-Upper")]
    [InlineData("-leading-dash")]
    [InlineData("trailing-dash-")]
    [InlineData("has space")]
    public void ValidateK8sName_Rejects_Invalid_Names(string badName)
    {
        var ex = Assert.Throws<VelaException>(() => RbacMutationValidator.ValidateK8sName(badName));
        Assert.Equal("INVALID_RESOURCE_NAME", ex.ErrorCode);
    }

    [Theory]
    [InlineData("app-dev-role")]
    [InlineData("vela.role-1")]
    [InlineData("a")]
    public void ValidateK8sName_Accepts_Valid_Rfc1123_Names(string goodName)
    {
        Assert.Equal(goodName, RbacMutationValidator.ValidateK8sName(goodName));
    }

    [Fact]
    public void ValidateAndMapRules_Rejects_Empty_Or_Incomplete_Rules()
    {
        Assert.Equal("INVALID_RBAC_RULES", Assert.Throws<VelaException>(() =>
            RbacMutationValidator.ValidateAndMapRules([])).ErrorCode);

        Assert.Equal("INVALID_RBAC_RULES", Assert.Throws<VelaException>(() =>
            RbacMutationValidator.ValidateAndMapRules([new PolicyRuleInput([""], ["pods"], [])])).ErrorCode);

        Assert.Equal("INVALID_RBAC_RULES", Assert.Throws<VelaException>(() =>
            RbacMutationValidator.ValidateAndMapRules([new PolicyRuleInput([""], [], ["get"])])).ErrorCode);
    }

    [Fact]
    public void ValidateAndMapRoleRef_Rejects_Role_For_ClusterRoleBinding()
    {
        var ex = Assert.Throws<VelaException>(() =>
            RbacMutationValidator.ValidateAndMapRoleRef(new RoleRefInput("Role", "pod-reader"), allowRole: false));
        Assert.Equal("INVALID_ROLE_REF", ex.ErrorCode);

        var ok = RbacMutationValidator.ValidateAndMapRoleRef(new RoleRefInput("Role", "pod-reader"), allowRole: true);
        Assert.Equal("Role", ok.Kind);
        Assert.Equal("rbac.authorization.k8s.io", ok.ApiGroup);
    }

    [Fact]
    public void ValidateAndMapSubjects_Rejects_SystemMasters_And_ServiceAccount_Without_Namespace()
    {
        Assert.Equal("INVALID_SUBJECTS", Assert.Throws<VelaException>(() =>
            RbacMutationValidator.ValidateAndMapSubjects([])).ErrorCode);

        Assert.Equal("FORBIDDEN_K8S_GROUP", Assert.Throws<VelaException>(() =>
            RbacMutationValidator.ValidateAndMapSubjects([new SubjectInput("Group", "system:masters")])).ErrorCode);

        Assert.Equal("INVALID_SUBJECT", Assert.Throws<VelaException>(() =>
            RbacMutationValidator.ValidateAndMapSubjects([new SubjectInput("ServiceAccount", "deployer")])).ErrorCode);

        var valid = RbacMutationValidator.ValidateAndMapSubjects([
            new SubjectInput("Group", "vela:developers"),
            new SubjectInput("ServiceAccount", "deployer", "cicd")
        ]);
        Assert.Equal(2, valid.Count);
        Assert.Equal("cicd", valid[1].NamespaceProperty);
    }
}

public sealed class RbacMappersTests
{
    [Fact]
    public void MapClusterRoleDetail_Includes_ResourceNames_NonResourceURLs_And_AggregationRule()
    {
        var cr = new V1ClusterRole
        {
            Metadata = new V1ObjectMeta { Name = "agg-view" },
            Rules =
            [
                new V1PolicyRule
                {
                    ApiGroups = [""],
                    Resources = ["configmaps"],
                    ResourceNames = ["app-cfg"],
                    NonResourceURLs = ["/healthz"],
                    Verbs = ["get"]
                }
            ],
            AggregationRule = new V1AggregationRule
            {
                ClusterRoleSelectors =
                [
                    new V1LabelSelector
                    {
                        MatchLabels = new Dictionary<string, string> { ["rbac.authorization.k8s.io/aggregate-to-view"] = "true" },
                        MatchExpressions =
                        [
                            new V1LabelSelectorRequirement { Key = "env", OperatorProperty = "In", Values = ["prod"] }
                        ]
                    }
                ]
            }
        };

        var json = JsonSerializer.SerializeToElement(RbacMappers.MapClusterRoleDetail(cr));
        var rule = json.GetProperty("rules")[0];
        Assert.Equal("app-cfg", rule.GetProperty("resourceNames")[0].GetString());
        Assert.Equal("/healthz", rule.GetProperty("nonResourceURLs")[0].GetString());

        var agg = json.GetProperty("aggregationRule");
        var selector = agg.GetProperty("clusterRoleSelectors")[0];
        Assert.Equal("true", selector.GetProperty("matchLabels").GetProperty("rbac.authorization.k8s.io/aggregate-to-view").GetString());
        Assert.Equal("env", selector.GetProperty("matchExpressions")[0].GetProperty("key").GetString());
    }
}

public sealed class RbacLookupFilterTests
{
    [Fact]
    public void MatchesRoleRef_And_MatchesSubject_Work_Accurately()
    {
        var roleRef = new V1RoleRef { Kind = "ClusterRole", Name = "edit", ApiGroup = "rbac.authorization.k8s.io" };
        Assert.True(RbacLookupFilter.MatchesRoleRef(roleRef, "ClusterRole", "edit"));
        Assert.False(RbacLookupFilter.MatchesRoleRef(roleRef, "Role", "edit"));

        var subjects = new List<Rbacv1Subject>
        {
            new() { Kind = "Group", Name = "vela:developers" },
            new() { Kind = "ServiceAccount", Name = "deployer", NamespaceProperty = "cicd" }
        };

        Assert.True(RbacLookupFilter.MatchesSubject(subjects, "Group", "vela:developers"));
        Assert.False(RbacLookupFilter.MatchesSubject(subjects, "User", "vela:developers"));
        Assert.True(RbacLookupFilter.MatchesSubject(subjects, "ServiceAccount", "deployer", "cicd"));
        Assert.False(RbacLookupFilter.MatchesSubject(subjects, "ServiceAccount", "deployer", "prod"));
        Assert.True(RbacLookupFilter.MatchesSubject(subjects, "ServiceAccount", "deployer"));
    }
}

[Collection("KubeEnv")]
public sealed class RbacWave3IntegrationTests : IAsyncLifetime
{
    private FakeRbacW3KubeServer _fakeKube = null!;
    private W3RbacTestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeRbacW3KubeServer.StartAsync();
        _factory = new W3RbacTestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task Structured_Rbac_Crud_Grant_And_Lookup_Work_EndToEnd()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client);

        // 1. Create Role with dryRun=true
        using var createRole = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/cicd/roles?dryRun=true")
        {
            Content = JsonContent.Create(new
            {
                name = "app-dev",
                rules = new[]
                {
                    new { apiGroups = new[] { "" }, resources = new[] { "pods", "pods/log" }, verbs = new[] { "get", "list" } }
                }
            })
        };
        createRole.Headers.Add("X-CSRF-TOKEN", csrf);
        var roleResp = await client.SendAsync(createRole);
        Assert.Equal(HttpStatusCode.Created, roleResp.StatusCode);
        var roleJson = await roleResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(roleJson.GetProperty("dryRun").GetBoolean());
        Assert.Equal("All", _fakeKube.LastDryRun);

        // 2. PUT RoleBinding rejecting immutable roleRef change
        using var putRb = new HttpRequestMessage(HttpMethod.Put, "/api/v1/namespaces/cicd/rolebindings/dev-bind")
        {
            Content = JsonContent.Create(new
            {
                name = "dev-bind",
                roleRef = new { kind = "ClusterRole", name = "admin" },
                subjects = new[] { new { kind = "Group", name = "vela:developers" } }
            })
        };
        putRb.Headers.Add("X-CSRF-TOKEN", csrf);
        var putRbResp = await client.SendAsync(putRb);
        Assert.Equal(HttpStatusCode.Conflict, putRbResp.StatusCode);

        // 3. POST /api/v1/rbac/grant across 2 namespaces (1 succeeds, 1 returns 403)
        using var grantReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/rbac/grant")
        {
            Content = JsonContent.Create(new
            {
                scope = "namespace",
                namespaces = new[] { "cicd", "kube-system" },
                bindingName = "team-grant",
                roleRef = new { kind = "ClusterRole", name = "edit" },
                subjects = new[] { new { kind = "Group", name = "vela:developers" } }
            })
        };
        grantReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var grantResp = await client.SendAsync(grantReq);
        Assert.Equal(HttpStatusCode.OK, grantResp.StatusCode);
        var grantJson = await grantResp.Content.ReadFromJsonAsync<JsonElement>();
        var results = grantJson.GetProperty("results").EnumerateArray().ToList();
        Assert.Equal(2, results.Count);
        Assert.Equal("created", results[0].GetProperty("status").GetString());
        Assert.Equal("error", results[1].GetProperty("status").GetString());

        // 4. Reverse lookup: bindings-by-role & subject-access (with partialAccess when CRB list is 403)
        _fakeKube.DenyClusterRoleBindingList = true;
        var byRoleJson = await (await client.GetAsync("/api/v1/rbac/bindings-by-role?kind=ClusterRole&name=edit")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(byRoleJson.GetProperty("partialAccess").GetBoolean());
        Assert.Single(byRoleJson.GetProperty("roleBindings").EnumerateArray());

        var subjJson = await (await client.GetAsync("/api/v1/rbac/subject-access?kind=Group&name=vela:developers")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(subjJson.GetProperty("partialAccess").GetBoolean());
        Assert.Single(subjJson.GetProperty("roleBindings").EnumerateArray());
    }

    private static async Task<string> LoginAsync(HttpClient client)
    {
        var loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "BootstrapTempPassword!123" });
        Assert.Equal(HttpStatusCode.OK, loginResp.StatusCode);
        var loginJson = await loginResp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = loginJson.GetProperty("csrfToken").GetString()!;

        using var chg = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
        {
            Content = JsonContent.Create(new { currentPassword = "BootstrapTempPassword!123", newPassword = "AdminStrong!123" })
        };
        chg.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(chg)).StatusCode);
        return csrf;
    }

    private sealed class FakeRbacW3KubeServer : IAsyncDisposable
    {
        private readonly WebApplication _app;
        public string KubeconfigPath { get; }
        public string? LastDryRun { get; private set; }
        public bool DenyClusterRoleBindingList { get; set; }

        private FakeRbacW3KubeServer(WebApplication app, string kubeconfigPath)
        {
            _app = app;
            KubeconfigPath = kubeconfigPath;
        }

        public static async Task<FakeRbacW3KubeServer> StartAsync()
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            var app = builder.Build();
            FakeRbacW3KubeServer? holder = null;

            app.MapPost("/apis/rbac.authorization.k8s.io/v1/namespaces/{ns}/roles", async (string ns, HttpContext ctx) =>
            {
                if (holder is not null) holder.LastDryRun = ctx.Request.Query["dryRun"].FirstOrDefault();
                ctx.Response.ContentType = "application/json";
                await ctx.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    apiVersion = "rbac.authorization.k8s.io/v1",
                    kind = "Role",
                    metadata = new { name = "app-dev", @namespace = ns, resourceVersion = "10" }
                }));
            });

            app.MapGet("/apis/rbac.authorization.k8s.io/v1/namespaces/{ns}/rolebindings/{name}", async (string ns, string name, HttpContext ctx) =>
            {
                ctx.Response.ContentType = "application/json";
                await ctx.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    apiVersion = "rbac.authorization.k8s.io/v1",
                    kind = "RoleBinding",
                    metadata = new { name, @namespace = ns, resourceVersion = "5" },
                    roleRef = new { apiGroup = "rbac.authorization.k8s.io", kind = "ClusterRole", name = "edit" },
                    subjects = new[] { new { kind = "Group", name = "vela:developers" } }
                }));
            });

            app.MapPost("/apis/rbac.authorization.k8s.io/v1/namespaces/{ns}/rolebindings", async (string ns, HttpContext ctx) =>
            {
                if (ns == "kube-system")
                {
                    ctx.Response.StatusCode = 403;
                    ctx.Response.ContentType = "application/json";
                    await ctx.Response.WriteAsync("""{"kind":"Status","apiVersion":"v1","status":"Failure","message":"rolebindings.rbac.authorization.k8s.io is forbidden: User \"vela:admin\" cannot create resource \"rolebindings\" in API group \"rbac.authorization.k8s.io\" in the namespace \"kube-system\"","reason":"Forbidden","code":403}""");
                    return;
                }

                ctx.Response.ContentType = "application/json";
                await ctx.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    apiVersion = "rbac.authorization.k8s.io/v1",
                    kind = "RoleBinding",
                    metadata = new { name = "team-grant", @namespace = ns, resourceVersion = "11" }
                }));
            });

            app.MapGet("/apis/rbac.authorization.k8s.io/v1/clusterrolebindings", async (HttpContext ctx) =>
            {
                if (holder?.DenyClusterRoleBindingList == true)
                {
                    ctx.Response.StatusCode = 403;
                    ctx.Response.ContentType = "application/json";
                    await ctx.Response.WriteAsync("""{"kind":"Status","apiVersion":"v1","status":"Failure","message":"clusterrolebindings is forbidden","reason":"Forbidden","code":403}""");
                    return;
                }

                ctx.Response.ContentType = "application/json";
                await ctx.Response.WriteAsync("""{"apiVersion":"rbac.authorization.k8s.io/v1","kind":"ClusterRoleBindingList","items":[]}""");
            });

            app.MapGet("/apis/rbac.authorization.k8s.io/v1/rolebindings", async (HttpContext ctx) =>
            {
                ctx.Response.ContentType = "application/json";
                await ctx.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    apiVersion = "rbac.authorization.k8s.io/v1",
                    kind = "RoleBindingList",
                    items = new[]
                    {
                        new
                        {
                            apiVersion = "rbac.authorization.k8s.io/v1",
                            kind = "RoleBinding",
                            metadata = new { name = "dev-bind", @namespace = "cicd" },
                            roleRef = new { apiGroup = "rbac.authorization.k8s.io", kind = "ClusterRole", name = "edit" },
                            subjects = new[] { new { kind = "Group", name = "vela:developers" } }
                        }
                    }
                }));
            });

            await app.StartAsync();
            var url = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
            var kubeconfigPath = Path.Combine(Path.GetTempPath(), $"vela-rbac-w3-kube-{Guid.NewGuid():N}.yaml");
            await File.WriteAllTextAsync(kubeconfigPath, $"""
                apiVersion: v1
                kind: Config
                clusters:
                - name: fake
                  cluster:
                    server: {url}
                contexts:
                - name: fake
                  context:
                    cluster: fake
                    user: fake
                current-context: fake
                users:
                - name: fake
                  user:
                    token: fake-token
                """);

            holder = new FakeRbacW3KubeServer(app, kubeconfigPath);
            return holder;
        }

        public async ValueTask DisposeAsync()
        {
            await _app.StopAsync();
            await _app.DisposeAsync();
            if (File.Exists(KubeconfigPath)) File.Delete(KubeconfigPath);
        }
    }

    private sealed class W3RbacTestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _connection;

        public W3RbacTestFactory(string kubeconfigPath)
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
                scope.ServiceProvider.GetRequiredService<VelaDbContext>().Database.EnsureCreated();
            });
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            if (disposing)
            {
                _connection.Dispose();
                Environment.SetEnvironmentVariable("VELA_KUBECONFIG", null);
            }
        }
    }
}
