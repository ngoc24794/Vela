using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Vela.Server.Configuration;
using Vela.Server.Data;

namespace Vela.Server.Tests;

public sealed class MigratorAndReadinessTests
{
    [Theory]
    [InlineData("postgres", "CREATE TABLE IF NOT EXISTS __ef_migrations_history")]
    [InlineData("sqlserver", "IF OBJECT_ID(N'[__ef_migrations_history]') IS NULL")]
    public async Task DbMigrator_Script_Generates_Idempotent_Sql_For_Both_Providers(string provider, string expectedSnippet)
    {
        var migratorDll = FindMigratorDll();
        var psi = new ProcessStartInfo("dotnet", $"\"{migratorDll}\" --script")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false
        };
        psi.Environment["VELA_DB_PROVIDER"] = provider;

        using var proc = Process.Start(psi)!;
        var stdout = await proc.StandardOutput.ReadToEndAsync();
        var stderr = await proc.StandardError.ReadToEndAsync();
        await proc.WaitForExitAsync();

        Assert.True(proc.ExitCode == 0, $"Migrator exited {proc.ExitCode}: {stderr}");
        Assert.Contains(expectedSnippet, stdout);
        Assert.Contains("audit_logs", stdout);
    }

    [Fact]
    public async Task DbMigrator_Fails_With_ExitCode_1_When_Provider_Missing()
    {
        var migratorDll = FindMigratorDll();
        var psi = new ProcessStartInfo("dotnet", $"\"{migratorDll}\" --dry-run")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false
        };
        psi.Environment.Remove("VELA_DB_PROVIDER");
        psi.Environment.Remove("VELA_MIGRATOR_DB_CONNECTION");

        using var proc = Process.Start(psi)!;
        var stderr = await proc.StandardError.ReadToEndAsync();
        await proc.WaitForExitAsync();

        Assert.Equal(1, proc.ExitCode);
        Assert.Contains("VELA_DB_PROVIDER", stderr);
    }

    [Fact]
    public async Task Readyz_Returns_503_When_Relational_Db_Has_Pending_Migrations()
    {
        using var emptySqlite = new SqliteConnection("Data Source=:memory:");
        emptySqlite.Open();

        using var factory = new PendingMigrationFactory(emptySqlite);
        using var client = factory.CreateClient();

        var health = await client.GetAsync("/healthz");
        Assert.Equal(HttpStatusCode.OK, health.StatusCode);

        var ready = await client.GetAsync("/readyz");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, ready.StatusCode);

        var json = await ready.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("unready", json.GetProperty("status").GetString());
        Assert.False(json.GetProperty("migrationsUpToDate").GetBoolean());
    }

    private static string FindMigratorDll()
    {
        var baseDir = AppContext.BaseDirectory;
        var repoRoot = Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "..", ".."));
        var dll = Path.Combine(repoRoot, "src", "Vela.DbMigrator", "bin", "Debug", "net9.0", "Vela.DbMigrator.dll");
        if (!File.Exists(dll))
        {
            dll = Path.Combine(repoRoot, "src", "Vela.DbMigrator", "bin", "Release", "net9.0", "Vela.DbMigrator.dll");
        }
        Assert.True(File.Exists(dll), $"Vela.DbMigrator.dll not found at {dll}");
        return dll;
    }

    private sealed class PendingMigrationFactory(SqliteConnection conn) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            Environment.SetEnvironmentVariable("VELA_DB_PROVIDER", "postgres");
            Environment.SetEnvironmentVariable("VELA_DB_CONNECTION", "Host=localhost;Database=vela_test;Username=vela;Password=vela");
            Environment.SetEnvironmentVariable("VELA_DEV_AUTO_MIGRATE", "false");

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

                // Point VelaDbContext at an un-migrated relational SQLite DB.
                services.AddDbContext<VelaDbContext>(opts => opts.UseSqlite(conn));
                services.PostConfigure<VelaOptions>(o => o.DevAutoMigrate = false);
            });
        }
    }
}
