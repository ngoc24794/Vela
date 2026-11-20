using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Vela.Server.Configuration;

namespace Vela.Server.Data;

public static class DataServiceCollectionExtensions
{
    public static IServiceCollection AddVelaDatabase(this IServiceCollection services, VelaOptions options)
    {
        var provider = options.DbProvider.Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(options.DbConnectionString))
        {
            throw new InvalidOperationException("Database connection string (VELA_DB_CONNECTION) must be configured.");
        }

        switch (provider)
        {
            case "postgres":
            case "postgresql":
                services.AddDbContextPool<PostgresVelaDbContext>(db =>
                    db.UseNpgsql(options.DbConnectionString,
                        npgsql => npgsql.MigrationsHistoryTable("__ef_migrations_history")));
                services.AddScoped<VelaDbContext>(sp => sp.GetRequiredService<PostgresVelaDbContext>());
                break;

            case "sqlserver":
            case "mssql":
                services.AddDbContextPool<SqlServerVelaDbContext>(db =>
                    db.UseSqlServer(options.DbConnectionString,
                        sql => sql.MigrationsHistoryTable("__ef_migrations_history")));
                services.AddScoped<VelaDbContext>(sp => sp.GetRequiredService<SqlServerVelaDbContext>());
                break;

            default:
                throw new InvalidOperationException(
                    $"Unsupported VELA_DB_PROVIDER '{options.DbProvider}'. Supported values: 'postgres', 'sqlserver'.");
        }

        services.AddDataProtection()
            .SetApplicationName("Vela")
            .PersistKeysToDbContext<VelaDbContext>();

        return services;
    }
}
