using Microsoft.Extensions.DependencyInjection;
using Vela.Server.Configuration;
using Vela.Server.Data;

namespace Vela.Server.Tests;

public sealed class ProviderSelectionTests
{
    [Fact]
    public void AddVelaDatabase_Registers_Postgres_Provider()
    {
        var services = new ServiceCollection();
        services.AddVelaDatabase(new VelaOptions
        {
            DbProvider = "postgres",
            DbConnectionString = "Host=localhost;Database=vela;Username=vela;Password=vela"
        });

        using var sp = services.BuildServiceProvider();
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
        Assert.IsType<PostgresVelaDbContext>(db);
    }

    [Fact]
    public void AddVelaDatabase_Registers_SqlServer_Provider()
    {
        var services = new ServiceCollection();
        services.AddVelaDatabase(new VelaOptions
        {
            DbProvider = "sqlserver",
            DbConnectionString = "Server=localhost;Database=vela;User Id=sa;Password=Test!123;TrustServerCertificate=True"
        });

        using var sp = services.BuildServiceProvider();
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
        Assert.IsType<SqlServerVelaDbContext>(db);
    }

    [Fact]
    public void AddVelaDatabase_Throws_On_Invalid_Provider()
    {
        var services = new ServiceCollection();
        Assert.Throws<InvalidOperationException>(() =>
            services.AddVelaDatabase(new VelaOptions
            {
                DbProvider = "sqlite",
                DbConnectionString = "Data Source=test.db"
            }));
    }
}
