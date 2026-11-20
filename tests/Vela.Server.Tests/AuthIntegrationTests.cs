using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Vela.Server.Configuration;
using Vela.Server.Data;

namespace Vela.Server.Tests;

public sealed class AuthIntegrationTests : IClassFixture<AuthIntegrationTests.VelaTestFactory>
{
    private readonly VelaTestFactory _factory;

    public AuthIntegrationTests(VelaTestFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Health_Ready_And_OpenApi_Return_Ok()
    {
        using var client = _factory.CreateClient();

        var health = await client.GetAsync("/healthz");
        var ready = await client.GetAsync("/readyz");
        var openapi = await client.GetAsync("/openapi/v1.json");

        Assert.Equal(HttpStatusCode.OK, health.StatusCode);
        Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
        Assert.Equal(HttpStatusCode.OK, openapi.StatusCode);
    }

    [Fact]
    public async Task Bootstrap_Login_Enforces_Forced_Password_Change_And_Csrf()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            HandleCookies = true
        });

        // 1. Unauthenticated /me -> 401 AUTH_REQUIRED
        var unauth = await client.GetAsync("/api/v1/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, unauth.StatusCode);

        // 2. Login with bootstrap admin
        var loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new
        {
            username = "admin",
            password = "BootstrapTempPassword!123"
        });
        Assert.Equal(HttpStatusCode.OK, loginResp.StatusCode);

        var loginJson = await loginResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(loginJson.GetProperty("mustChangePassword").GetBoolean());
        var csrfToken = loginJson.GetProperty("csrfToken").GetString()!;
        Assert.False(string.IsNullOrWhiteSpace(csrfToken));

        // 3. Restricted endpoint while mustChangePassword == true -> 403 PASSWORD_CHANGE_REQUIRED
        var infoBlocked = await client.GetAsync("/api/v1/info");
        Assert.Equal(HttpStatusCode.Forbidden, infoBlocked.StatusCode);
        var problemJson = await infoBlocked.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("PASSWORD_CHANGE_REQUIRED", problemJson.GetProperty("errorCode").GetString());

        // 4. Allowed endpoint while mustChangePassword == true -> 200 OK
        var meResp = await client.GetAsync("/api/v1/auth/me");
        Assert.Equal(HttpStatusCode.OK, meResp.StatusCode);

        // 5. State-changing request without CSRF -> 403 CSRF_INVALID
        var noCsrfResp = await client.PostAsJsonAsync("/api/v1/auth/change-password", new
        {
            currentPassword = "BootstrapTempPassword!123",
            newPassword = "NewStrongPassword!456"
        });
        Assert.Equal(HttpStatusCode.Forbidden, noCsrfResp.StatusCode);
        var csrfProblem = await noCsrfResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("CSRF_INVALID", csrfProblem.GetProperty("errorCode").GetString());

        // 6. Change password with CSRF -> 200 OK, lifts restriction
        using var changeReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
        {
            Content = JsonContent.Create(new
            {
                currentPassword = "BootstrapTempPassword!123",
                newPassword = "NewStrongPassword!456"
            })
        };
        changeReq.Headers.Add("X-CSRF-TOKEN", csrfToken);
        var changeResp = await client.SendAsync(changeReq);
        Assert.Equal(HttpStatusCode.OK, changeResp.StatusCode);

        // 7. Previously blocked endpoint now succeeds
        var infoAllowed = await client.GetAsync("/api/v1/info");
        Assert.Equal(HttpStatusCode.OK, infoAllowed.StatusCode);
    }

    public sealed class VelaTestFactory : WebApplicationFactory<Program>, IDisposable
    {
        private readonly SqliteConnection _sqliteConnection;

        public VelaTestFactory()
        {
            _sqliteConnection = new SqliteConnection("Data Source=:memory:");
            _sqliteConnection.Open();

            // Satisfy Program.cs startup AddVelaDatabase validation before test overrides run.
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
