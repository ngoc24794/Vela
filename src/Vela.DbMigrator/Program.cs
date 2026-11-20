using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Vela.Server.Data;

var dryRun = args.Contains("--dry-run", StringComparer.OrdinalIgnoreCase);
var scriptMode = args.Contains("--script", StringComparer.OrdinalIgnoreCase);

if (args.Contains("--help", StringComparer.OrdinalIgnoreCase) || args.Contains("-h", StringComparer.OrdinalIgnoreCase))
{
    Console.WriteLine("Usage: Vela.DbMigrator [--dry-run] [--script]");
    Console.WriteLine("Env: VELA_DB_PROVIDER=postgres|sqlserver, VELA_MIGRATOR_DB_CONNECTION=<conn>");
    return 0;
}

var provider = (Environment.GetEnvironmentVariable("VELA_DB_PROVIDER") ?? string.Empty).Trim().ToLowerInvariant();
var connectionString = Environment.GetEnvironmentVariable("VELA_MIGRATOR_DB_CONNECTION") ?? string.Empty;

if (string.IsNullOrWhiteSpace(provider))
{
    Console.Error.WriteLine("ERROR: VELA_DB_PROVIDER is required ('postgres' or 'sqlserver').");
    return 1;
}

if (!scriptMode && string.IsNullOrWhiteSpace(connectionString))
{
    Console.Error.WriteLine("ERROR: VELA_MIGRATOR_DB_CONNECTION is required.");
    return 1;
}

VelaDbContext CreateContext()
{
    var conn = string.IsNullOrWhiteSpace(connectionString)
        ? (provider is "postgres" or "postgresql"
            ? "Host=localhost;Database=vela_script;Username=vela;Password=vela"
            : "Server=localhost;Database=vela_script;User Id=sa;Password=ScriptOnly!123;TrustServerCertificate=True")
        : connectionString;

    return provider switch
    {
        "postgres" or "postgresql" => new PostgresVelaDbContext(
            new DbContextOptionsBuilder<PostgresVelaDbContext>()
                .UseNpgsql(conn, npgsql => npgsql.MigrationsHistoryTable("__ef_migrations_history"))
                .Options),
        "sqlserver" or "mssql" => new SqlServerVelaDbContext(
            new DbContextOptionsBuilder<SqlServerVelaDbContext>()
                .UseSqlServer(conn, sql => sql.MigrationsHistoryTable("__ef_migrations_history"))
                .Options),
        _ => throw new InvalidOperationException(
            $"Unsupported VELA_DB_PROVIDER '{provider}'. Supported values: 'postgres', 'sqlserver'.")
    };
}

try
{
    await using var db = CreateContext();

    if (scriptMode)
    {
        var migrator = db.GetInfrastructure().GetRequiredService<IMigrator>();
        var sql = migrator.GenerateScript(options: MigrationsSqlGenerationOptions.Idempotent);
        Console.WriteLine(sql);
        return 0;
    }

    var pending = (await db.Database.GetPendingMigrationsAsync()).ToList();

    if (dryRun)
    {
        var applied = (await db.Database.GetAppliedMigrationsAsync()).ToList();
        Console.WriteLine($"Provider: {provider}");
        Console.WriteLine($"Applied migrations ({applied.Count}):");
        foreach (var m in applied)
        {
            Console.WriteLine($"  [applied] {m}");
        }

        Console.WriteLine($"Pending migrations ({pending.Count}):");
        foreach (var m in pending)
        {
            Console.WriteLine($"  [pending] {m}");
        }

        return 0;
    }

    if (pending.Count == 0)
    {
        Console.WriteLine($"Database schema is already up to date for provider '{provider}'.");
        return 0;
    }

    Console.WriteLine($"Applying {pending.Count} pending migration(s) for provider '{provider}'...");
    foreach (var m in pending)
    {
        Console.WriteLine($"  -> {m}");
    }

    await db.Database.MigrateAsync();
    Console.WriteLine("Migrations applied successfully.");
    return 0;
}
catch (Exception ex)
{
    Console.Error.WriteLine($"ERROR: Migration failed: {ex.Message}");
    return 2;
}
