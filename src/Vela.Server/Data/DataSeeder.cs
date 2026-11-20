using System.Data.Common;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Vela.Server.Auth;
using Vela.Server.Configuration;
using Vela.Server.Data.Entities;

namespace Vela.Server.Data;

public sealed class DataSeeder
{
    private readonly VelaDbContext _db;
    private readonly IPasswordHasher _passwordHasher;
    private readonly VelaOptions _options;
    private readonly IHostEnvironment _env;
    private readonly ILogger<DataSeeder> _logger;

    public DataSeeder(
        VelaDbContext db,
        IPasswordHasher passwordHasher,
        IOptions<VelaOptions> options,
        IHostEnvironment env,
        ILogger<DataSeeder> logger)
    {
        _db = db;
        _passwordHasher = passwordHasher;
        _options = options.Value;
        _env = env;
        _logger = logger;
    }

    public async Task InitializeAsync(CancellationToken cancellationToken = default)
    {
        if (_options.DevAutoMigrate)
        {
            if (_env.IsProduction())
            {
                throw new InvalidOperationException(
                    "VELA_DEV_AUTO_MIGRATE=true is forbidden in Production. Run Vela.DbMigrator instead.");
            }

            if (_db.Database.IsRelational())
            {
                _logger.LogWarning("VELA_DEV_AUTO_MIGRATE=true in {Environment}: applying migrations...", _env.EnvironmentName);
                await _db.Database.MigrateAsync(cancellationToken);
            }
        }

        try
        {
            if (!await _db.Users.AnyAsync(cancellationToken))
            {
                if (string.IsNullOrWhiteSpace(_options.BootstrapAdminPassword))
                {
                    _logger.LogWarning(
                        "Users table is empty and VELA_BOOTSTRAP_ADMIN_PASSWORD is not set; skipping bootstrap admin creation.");
                    return;
                }

                var username = string.IsNullOrWhiteSpace(_options.BootstrapAdminUser)
                    ? "admin"
                    : _options.BootstrapAdminUser.Trim().ToLowerInvariant();

                var now = DateTimeOffset.UtcNow;
                var admin = new User
                {
                    Id = Guid.NewGuid(),
                    Username = username,
                    DisplayName = "Vela Administrator",
                    PasswordHash = _passwordHasher.Hash(_options.BootstrapAdminPassword),
                    VelaRole = "vela-admin",
                    IsActive = true,
                    MustChangePassword = true,
                    CreatedAt = now,
                    UpdatedAt = now,
                    Preference = new UserPreference
                    {
                        Theme = "system",
                        Language = "en",
                        UpdatedAt = now
                    }
                };

                _db.Users.Add(admin);
                await _db.SaveChangesAsync(cancellationToken);
                _logger.LogInformation("Bootstrapped initial admin user '{Username}' (must_change_password=true).", username);
            }
        }
        catch (DbException ex)
        {
            _logger.LogWarning(ex, "Database schema is not ready for bootstrap seeding; ensure Vela.DbMigrator has run.");
        }
    }
}
