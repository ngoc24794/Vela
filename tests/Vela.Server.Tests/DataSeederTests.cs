using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Vela.Server.Auth;
using Vela.Server.Configuration;
using Vela.Server.Data;

namespace Vela.Server.Tests;

public sealed class DataSeederTests : IDisposable
{
    private readonly SqliteConnection _connection;
    private readonly DbContextOptions<VelaDbContext> _dbOptions;

    public DataSeederTests()
    {
        _connection = new SqliteConnection("Data Source=:memory:");
        _connection.Open();
        _dbOptions = new DbContextOptionsBuilder<VelaDbContext>()
            .UseSqlite(_connection)
            .Options;

        using var db = new VelaDbContext(_dbOptions);
        db.Database.EnsureCreated();
    }

    [Fact]
    public async Task InitializeAsync_Creates_Bootstrap_Admin_With_MustChangePassword()
    {
        await using var db = new VelaDbContext(_dbOptions);
        var hasher = new Argon2PasswordHasher();
        var options = Options.Create(new VelaOptions
        {
            DevAutoMigrate = false,
            BootstrapAdminUser = "admin",
            BootstrapAdminPassword = "TempBootstrapPassword!123"
        });

        var seeder = new DataSeeder(db, hasher, options, new StubHostEnvironment("Development"), NullLogger<DataSeeder>.Instance);
        await seeder.InitializeAsync();
        await seeder.InitializeAsync(); // Idempotent second run

        var users = await db.Users.ToListAsync();
        var admin = Assert.Single(users);
        Assert.Equal("admin", admin.Username);
        Assert.Equal("vela-admin", admin.VelaRole);
        Assert.True(admin.MustChangePassword);
        Assert.True(hasher.Verify("TempBootstrapPassword!123", admin.PasswordHash));
    }

    [Fact]
    public async Task InitializeAsync_Skips_When_Bootstrap_Password_Missing()
    {
        await using var db = new VelaDbContext(_dbOptions);
        var options = Options.Create(new VelaOptions
        {
            DevAutoMigrate = false,
            BootstrapAdminUser = "admin",
            BootstrapAdminPassword = ""
        });

        var seeder = new DataSeeder(db, new Argon2PasswordHasher(), options, new StubHostEnvironment("Development"), NullLogger<DataSeeder>.Instance);
        await seeder.InitializeAsync();

        Assert.Empty(await db.Users.ToListAsync());
    }

    [Fact]
    public async Task InitializeAsync_Refuses_DevAutoMigrate_In_Production()
    {
        await using var db = new VelaDbContext(_dbOptions);
        var options = Options.Create(new VelaOptions
        {
            DevAutoMigrate = true,
            BootstrapAdminPassword = "TempBootstrapPassword!123"
        });

        var seeder = new DataSeeder(db, new Argon2PasswordHasher(), options, new StubHostEnvironment("Production"), NullLogger<DataSeeder>.Instance);
        await Assert.ThrowsAsync<InvalidOperationException>(() => seeder.InitializeAsync());
    }

    [Fact]
    public async Task InitializeAsync_Seeds_Starter_Groups_Idempotently_And_Links_Bootstrap_Admin()
    {
        await using var db = new VelaDbContext(_dbOptions);
        var options = Options.Create(new VelaOptions
        {
            DevAutoMigrate = false,
            BootstrapAdminUser = "admin",
            BootstrapAdminPassword = "TempBootstrapPassword!123"
        });

        var seeder = new DataSeeder(db, new Argon2PasswordHasher(), options, new StubHostEnvironment("Development"), NullLogger<DataSeeder>.Instance);
        await seeder.InitializeAsync();
        await seeder.InitializeAsync();

        var groups = await db.Groups.OrderBy(g => g.K8sGroup).ToListAsync();
        Assert.Equal(6, groups.Count);
        Assert.Contains(groups, g => g.K8sGroup == "vela:admins" && g.Name == "Admins");
        Assert.Contains(groups, g => g.K8sGroup == "vela:sre" && g.Name == "SRE / Operators");
        Assert.Contains(groups, g => g.K8sGroup == "vela:developers" && g.Name == "Developers");
        Assert.Contains(groups, g => g.K8sGroup == "vela:qa" && g.Name == "QA / Support");
        Assert.Contains(groups, g => g.K8sGroup == "vela:auditors" && g.Name == "Auditors");
        Assert.Contains(groups, g => g.K8sGroup == "vela:viewers" && g.Name == "Viewers");

        var admin = await db.Users.Include(u => u.UserGroups).ThenInclude(ug => ug.Group).SingleAsync();
        var membership = Assert.Single(admin.UserGroups);
        Assert.Equal("vela:admins", membership.Group.K8sGroup);
    }

    public void Dispose() => _connection.Dispose();

    private sealed class StubHostEnvironment(string envName) : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = envName;
        public string ApplicationName { get; set; } = "Vela.Server";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
