using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Vela.Server.Data;

public sealed class PostgresDesignTimeFactory : IDesignTimeDbContextFactory<PostgresVelaDbContext>
{
    public PostgresVelaDbContext CreateDbContext(string[] args)
    {
        var builder = new DbContextOptionsBuilder<PostgresVelaDbContext>();
        builder.UseNpgsql("Host=localhost;Database=vela_design;Username=vela;Password=vela",
            npgsql => npgsql.MigrationsHistoryTable("__ef_migrations_history"));
        return new PostgresVelaDbContext(builder.Options);
    }
}

public sealed class SqlServerDesignTimeFactory : IDesignTimeDbContextFactory<SqlServerVelaDbContext>
{
    public SqlServerVelaDbContext CreateDbContext(string[] args)
    {
        var builder = new DbContextOptionsBuilder<SqlServerVelaDbContext>();
        builder.UseSqlServer("Server=localhost;Database=vela_design;User Id=sa;Password=DesignOnly!123;TrustServerCertificate=True",
            sql => sql.MigrationsHistoryTable("__ef_migrations_history"));
        return new SqlServerVelaDbContext(builder.Options);
    }
}
