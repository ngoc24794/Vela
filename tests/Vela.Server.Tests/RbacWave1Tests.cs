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
using Vela.Server.Watch;

namespace Vela.Server.Tests;

public sealed class RbacRuleEvaluatorTests
{
    [Fact]
    public void Pods_Rule_Does_Not_Match_PodsExec_Or_PodsLog()
    {
        var rules = new List<V1ResourceRule>
        {
            new()
            {
                ApiGroups = [""],
                Resources = ["pods"],
                Verbs = ["get", "list", "create", "delete"]
            }
        };

        Assert.True(RbacRuleEvaluator.Evaluate(rules, "", "pods", "get"));
        Assert.False(RbacRuleEvaluator.Evaluate(rules, "", "pods", "create", "exec"));
        Assert.False(RbacRuleEvaluator.Evaluate(rules, "", "pods/exec", "create"));
        Assert.False(RbacRuleEvaluator.Evaluate(rules, "", "pods/log", "get"));
    }

    [Fact]
    public void Wildcard_Resource_Matches_Subresources_And_Wildcard_Subresource_Matches_Only_Subresources()
    {
        var fullWildcard = new List<V1ResourceRule>
        {
            new()
            {
                ApiGroups = ["*"],
                Resources = ["*"],
                Verbs = ["*"]
            }
        };

        Assert.True(RbacRuleEvaluator.Evaluate(fullWildcard, "", "pods", "exec", "exec"));
        Assert.True(RbacRuleEvaluator.Evaluate(fullWildcard, "", "pods/exec", "create"));
        Assert.True(RbacRuleEvaluator.Evaluate(fullWildcard, "apps", "deployments/scale", "patch"));

        var podsSubWildcard = new List<V1ResourceRule>
        {
            new()
            {
                ApiGroups = [""],
                Resources = ["pods/*"],
                Verbs = ["get", "create"]
            }
        };

        Assert.False(RbacRuleEvaluator.Evaluate(podsSubWildcard, "", "pods", "get"));
        Assert.True(RbacRuleEvaluator.Evaluate(podsSubWildcard, "", "pods/log", "get"));
        Assert.True(RbacRuleEvaluator.Evaluate(podsSubWildcard, "", "pods/exec", "create"));
    }

    [Fact]
    public void Deployments_Scale_And_ResourceNames_Are_Evaluated_Accurately()
    {
        var rules = new List<V1ResourceRule>
        {
            new()
            {
                ApiGroups = ["apps"],
                Resources = ["deployments/scale"],
                Verbs = ["update", "patch"]
            },
            new()
            {
                ApiGroups = [""],
                Resources = ["configmaps"],
                Verbs = ["get"],
                ResourceNames = ["allowed-cm"]
            }
        };

        Assert.True(RbacRuleEvaluator.Evaluate(rules, "apps", "deployments", "update", "scale"));
        Assert.True(RbacRuleEvaluator.Evaluate(rules, "apps", "deployments/scale", "patch"));
        Assert.False(RbacRuleEvaluator.Evaluate(rules, "apps", "deployments", "update"));

        Assert.False(RbacRuleEvaluator.Evaluate(rules, "", "configmaps", "get"));
        Assert.False(RbacRuleEvaluator.Evaluate(rules, "", "configmaps", "get", resourceName: "other-cm"));
        Assert.True(RbacRuleEvaluator.Evaluate(rules, "", "configmaps", "get", resourceName: "allowed-cm"));
    }
}

public sealed class GlobalExceptionHandlerDenialTests
{
    [Fact]
    public void TryParseK8sDenial_Parses_Namespaced_And_Subresource_Denials()
    {
        const string json = """
            {
              "kind": "Status",
              "apiVersion": "v1",
              "status": "Failure",
              "message": "deployments.apps \"web\" is forbidden: User \"vela:alice\" cannot patch resource \"deployments/scale\" in API group \"apps\" in the namespace \"prod\"",
              "reason": "Forbidden",
              "code": 403
            }
            """;

        var denial = GlobalExceptionHandler.TryParseK8sDenial(json);
        Assert.NotNull(denial);
        Assert.Equal("patch", denial.Verb);
        Assert.Equal("deployments/scale", denial.Resource);
        Assert.Equal("apps", denial.ApiGroup);
        Assert.Equal("prod", denial.Namespace);
    }

    [Fact]
    public void TryParseK8sDenial_Parses_ClusterScoped_Denial_With_Null_Namespace()
    {
        const string json = """
            {
              "kind": "Status",
              "apiVersion": "v1",
              "status": "Failure",
              "message": "nodes is forbidden: User \"vela:viewer\" cannot list resource \"nodes\" in API group \"\" at the cluster scope",
              "reason": "Forbidden",
              "code": 403
            }
            """;

        var denial = GlobalExceptionHandler.TryParseK8sDenial(json);
        Assert.NotNull(denial);
        Assert.Equal("list", denial.Verb);
        Assert.Equal("nodes", denial.Resource);
        Assert.Equal("", denial.ApiGroup);
        Assert.Null(denial.Namespace);
    }

    [Fact]
    public void TryParseK8sDenial_Returns_Null_For_Malformed_Or_Empty_Content()
    {
        Assert.Null(GlobalExceptionHandler.TryParseK8sDenial(null));
        Assert.Null(GlobalExceptionHandler.TryParseK8sDenial(""));
        Assert.Null(GlobalExceptionHandler.TryParseK8sDenial("{not-json"));
        Assert.Null(GlobalExceptionHandler.TryParseK8sDenial("""{"message":"some other error"}"""));
    }
}

public sealed class AdminGroupAndSessionTests : IClassFixture<AuthIntegrationTests.VelaTestFactory>
{
    private readonly AuthIntegrationTests.VelaTestFactory _factory;

    public AdminGroupAndSessionTests(AuthIntegrationTests.VelaTestFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Admin_Can_Patch_Group_Members_And_Revoke_User_Session()
    {
        using var adminClient = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAdminAsync(adminClient);

        // Create a user to test group membership and session revocation
        using var createUser = new HttpRequestMessage(HttpMethod.Post, "/api/v1/admin/users")
        {
            Content = JsonContent.Create(new
            {
                username = "w1_member",
                displayName = "Wave1 Member",
                password = "MemberStrongPass!123",
                velaRole = "vela-user",
                mustChangePassword = false
            })
        };
        createUser.Headers.Add("X-CSRF-TOKEN", csrf);
        var userResp = await adminClient.SendAsync(createUser);
        Assert.Equal(HttpStatusCode.Created, userResp.StatusCode);
        var userId = (await userResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        // Create a group
        using var createGroup = new HttpRequestMessage(HttpMethod.Post, "/api/v1/admin/groups")
        {
            Content = JsonContent.Create(new
            {
                name = "Wave1 QA",
                k8sGroup = "vela:w1-qa",
                description = "Initial desc"
            })
        };
        createGroup.Headers.Add("X-CSRF-TOKEN", csrf);
        var groupResp = await adminClient.SendAsync(createGroup);
        Assert.Equal(HttpStatusCode.Created, groupResp.StatusCode);
        var groupId = (await groupResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        // PATCH group name, description, and memberUserIds
        using var patchGroup = new HttpRequestMessage(HttpMethod.Patch, $"/api/v1/admin/groups/{groupId}")
        {
            Content = JsonContent.Create(new
            {
                name = "Wave1 QA Updated",
                description = "Updated desc",
                memberUserIds = new[] { userId }
            })
        };
        patchGroup.Headers.Add("X-CSRF-TOKEN", csrf);
        var patchResp = await adminClient.SendAsync(patchGroup);
        Assert.Equal(HttpStatusCode.OK, patchResp.StatusCode);
        var patchJson = await patchResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Wave1 QA Updated", patchJson.GetProperty("name").GetString());
        Assert.Equal(1, patchJson.GetProperty("memberCount").GetInt32());

        // GET group members
        var membersJson = await (await adminClient.GetAsync($"/api/v1/admin/groups/{groupId}/members")).Content.ReadFromJsonAsync<JsonElement>();
        var members = membersJson.GetProperty("items").EnumerateArray().ToList();
        var member = Assert.Single(members);
        Assert.Equal("w1_member", member.GetProperty("username").GetString());

        // User logs in on a separate client so a session exists
        using var memberClient = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var memberLogin = await memberClient.PostAsJsonAsync("/api/v1/auth/login", new { username = "w1_member", password = "MemberStrongPass!123" });
        Assert.Equal(HttpStatusCode.OK, memberLogin.StatusCode);

        // Admin lists user's sessions
        var sessionsJson = await (await adminClient.GetAsync($"/api/v1/admin/users/{userId}/sessions")).Content.ReadFromJsonAsync<JsonElement>();
        var sessions = sessionsJson.GetProperty("items").EnumerateArray().ToList();
        Assert.NotEmpty(sessions);
        var sessionId = sessions[0].GetProperty("id").GetGuid();
        Assert.False(sessions[0].GetProperty("isRevoked").GetBoolean());

        // Admin revokes user's session
        using var revokeReq = new HttpRequestMessage(HttpMethod.Delete, $"/api/v1/admin/users/{userId}/sessions/{sessionId}");
        revokeReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var revokeResp = await adminClient.SendAsync(revokeReq);
        Assert.Equal(HttpStatusCode.NoContent, revokeResp.StatusCode);

        // Verify session is now marked revoked and member client gets 401
        var sessionsAfter = await (await adminClient.GetAsync($"/api/v1/admin/users/{userId}/sessions")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(sessionsAfter.GetProperty("items")[0].GetProperty("isRevoked").GetBoolean());
        var meResp = await memberClient.GetAsync("/api/v1/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, meResp.StatusCode);
    }

    private static async Task<string> LoginAdminAsync(HttpClient client)
    {
        var loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "BootstrapTempPassword!123" });
        if (loginResp.StatusCode == HttpStatusCode.Unauthorized)
        {
            loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "AdminStrongPass!999" });
        }

        Assert.Equal(HttpStatusCode.OK, loginResp.StatusCode);
        var loginJson = await loginResp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = loginJson.GetProperty("csrfToken").GetString()!;

        if (loginJson.GetProperty("mustChangePassword").GetBoolean())
        {
            using var chg = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
            {
                Content = JsonContent.Create(new { currentPassword = "BootstrapTempPassword!123", newPassword = "AdminStrongPass!999" })
            };
            chg.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(chg)).StatusCode);
        }

        return csrf;
    }
}

[Collection("KubeEnv")]
public sealed class RbacCapabilityEndpointsTests : IAsyncLifetime
{
    private FakeRbacKubeServer _fakeKube = null!;
    private RbacTestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeRbacKubeServer.StartAsync();
        _factory = new RbacTestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task CanI_Capabilities_And_MyPermissions_Work_With_Impersonation_And_Fallback()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client);

        // 1. POST /api/v1/rbac/can-i validation (empty verb)
        using var invalidCanI = new HttpRequestMessage(HttpMethod.Post, "/api/v1/rbac/can-i")
        {
            Content = JsonContent.Create(new { verb = "", resource = "pods" })
        };
        invalidCanI.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.SendAsync(invalidCanI)).StatusCode);

        // 2. POST /api/v1/rbac/can-i valid
        using var canIReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/rbac/can-i")
        {
            Content = JsonContent.Create(new { verb = "create", resource = "pods", subresource = "exec", @namespace = "cicd" })
        };
        canIReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var canIResp = await client.SendAsync(canIReq);
        Assert.Equal(HttpStatusCode.OK, canIResp.StatusCode);
        var canIJson = await canIResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(canIJson.GetProperty("allowed").GetBoolean());
        Assert.Equal("vela:admin", canIJson.GetProperty("impersonatedUser").GetString());

        // 3. GET /api/v1/rbac/capabilities?namespace=cicd
        var capResp = await client.GetAsync("/api/v1/rbac/capabilities?namespace=cicd");
        Assert.Equal(HttpStatusCode.OK, capResp.StatusCode);
        var capJson = await capResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("cicd", capJson.GetProperty("namespace").GetString());
        Assert.True(capJson.GetProperty("canManageUsers").GetBoolean());
        Assert.True(capJson.GetProperty("canListNamespaces").GetBoolean());
        Assert.True(capJson.GetProperty("namespaced").GetProperty("pods/exec").GetProperty("create").GetBoolean());
        Assert.False(capJson.GetProperty("namespaced").GetProperty("secrets").GetProperty("get").GetBoolean());

        // 4. GET /api/v1/rbac/my-permissions?namespace=cicd (allowed namespaces)
        var permResp = await client.GetAsync("/api/v1/rbac/my-permissions?namespace=cicd");
        Assert.Equal(HttpStatusCode.OK, permResp.StatusCode);
        var permJson = await permResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("cicd", permJson.GetProperty("namespace").GetString());
        var nsItems = permJson.GetProperty("accessibleNamespaces").EnumerateArray().Select(e => e.GetString()).ToList();
        Assert.Equal(["cicd", "default"], nsItems);

        // 5. GET /api/v1/rbac/my-permissions when ListNamespace returns 403 -> graceful fallback
        _fakeKube.DenyNamespaceList = true;
        var permFallbackResp = await client.GetAsync("/api/v1/rbac/my-permissions?namespace=cicd");
        Assert.Equal(HttpStatusCode.OK, permFallbackResp.StatusCode);
        var permFallbackJson = await permFallbackResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Empty(permFallbackJson.GetProperty("accessibleNamespaces").EnumerateArray());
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

    private sealed class FakeRbacKubeServer : IAsyncDisposable
    {
        private readonly WebApplication _app;
        public string KubeconfigPath { get; }
        public bool DenyNamespaceList { get; set; }

        private FakeRbacKubeServer(WebApplication app, string kubeconfigPath)
        {
            _app = app;
            KubeconfigPath = kubeconfigPath;
        }

        public static async Task<FakeRbacKubeServer> StartAsync()
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            var app = builder.Build();

            FakeRbacKubeServer? holder = null;

            app.MapPost("/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", async (HttpContext ctx) =>
            {
                using var doc = await JsonDocument.ParseAsync(ctx.Request.Body);
                var attrs = doc.RootElement.GetProperty("spec").GetProperty("resourceAttributes");
                var resource = attrs.GetProperty("resource").GetString();
                var subresource = attrs.TryGetProperty("subresource", out var sub) ? sub.GetString() : null;
                var allowed = resource == "pods" && subresource == "exec";

                ctx.Response.ContentType = "application/json";
                await ctx.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    apiVersion = "authorization.k8s.io/v1",
                    kind = "SelfSubjectAccessReview",
                    status = new
                    {
                        allowed,
                        denied = !allowed,
                        reason = allowed ? "RBAC: allowed" : ""
                    }
                }));
            });

            app.MapPost("/apis/authorization.k8s.io/v1/selfsubjectrulesreviews", async (HttpContext ctx) =>
            {
                ctx.Response.ContentType = "application/json";
                await ctx.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    apiVersion = "authorization.k8s.io/v1",
                    kind = "SelfSubjectRulesReview",
                    status = new
                    {
                        incomplete = false,
                        resourceRules = new object[]
                        {
                            new { apiGroups = new[] { "" }, resources = new[] { "namespaces" }, verbs = new[] { "get", "list" } },
                            new { apiGroups = new[] { "" }, resources = new[] { "pods", "pods/exec", "pods/log" }, verbs = new[] { "get", "list", "create" } },
                            new { apiGroups = new[] { "apps" }, resources = new[] { "deployments", "deployments/scale" }, verbs = new[] { "get", "list", "update", "patch" } }
                        },
                        nonResourceRules = new object[]
                        {
                            new { nonResourceURLs = new[] { "/healthz" }, verbs = new[] { "get" } }
                        }
                    }
                }));
            });

            app.MapGet("/api/v1/namespaces", async (HttpContext ctx) =>
            {
                if (holder?.DenyNamespaceList == true)
                {
                    ctx.Response.StatusCode = 403;
                    ctx.Response.ContentType = "application/json";
                    await ctx.Response.WriteAsync("""{"kind":"Status","apiVersion":"v1","status":"Failure","message":"namespaces is forbidden","reason":"Forbidden","code":403}""");
                    return;
                }

                ctx.Response.ContentType = "application/json";
                await ctx.Response.WriteAsync(JsonSerializer.Serialize(new
                {
                    apiVersion = "v1",
                    kind = "NamespaceList",
                    metadata = new { resourceVersion = "1" },
                    items = new[]
                    {
                        new { apiVersion = "v1", kind = "Namespace", metadata = new { name = "default" } },
                        new { apiVersion = "v1", kind = "Namespace", metadata = new { name = "cicd" } }
                    }
                }));
            });

            await app.StartAsync();
            var url = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
            var kubeconfigPath = Path.Combine(Path.GetTempPath(), $"vela-rbac-w1-kube-{Guid.NewGuid():N}.yaml");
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

            holder = new FakeRbacKubeServer(app, kubeconfigPath);
            return holder;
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

    private sealed class RbacTestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _connection;

        public RbacTestFactory(string kubeconfigPath)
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
                foreach (var d in toRemove)
                {
                    services.Remove(d);
                }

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
