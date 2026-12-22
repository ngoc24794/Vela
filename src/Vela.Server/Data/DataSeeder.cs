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

    private static readonly (string Name, string K8sGroup, string Description)[] StarterGroups =
    [
        ("Admins", "vela:admins", "Platform administrators with full operational & CRD access"),
        ("SRE / Operators", "vela:sre", "SRE and cluster operators for workload operations & triage"),
        ("Developers", "vela:developers", "Application developers with namespace-scoped workload access"),
        ("QA / Support", "vela:qa", "QA and support engineers with read, logs, and job trigger access"),
        ("Auditors", "vela:auditors", "Security & compliance auditors with cluster-wide read-only access"),
        ("Viewers", "vela:viewers", "Read-only cluster and workload observers")
    ];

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
            await SeedStarterGroupsAsync(cancellationToken);

            var bootstrapUsername = string.IsNullOrWhiteSpace(_options.BootstrapAdminUser)
                ? "admin"
                : _options.BootstrapAdminUser.Trim().ToLowerInvariant();

            if (!await _db.Users.AnyAsync(cancellationToken))
            {
                if (string.IsNullOrWhiteSpace(_options.BootstrapAdminPassword))
                {
                    _logger.LogWarning(
                        "Users table is empty and VELA_BOOTSTRAP_ADMIN_PASSWORD is not set; skipping bootstrap admin creation.");
                    return;
                }

                var now = DateTimeOffset.UtcNow;
                var admin = new User
                {
                    Id = Guid.NewGuid(),
                    Username = bootstrapUsername,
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
                _logger.LogInformation("Bootstrapped initial admin user '{Username}' (must_change_password=true).", bootstrapUsername);
            }

            await EnsureBootstrapAdminGroupAsync(bootstrapUsername, cancellationToken);
        }
        catch (DbException ex)
        {
            _logger.LogWarning(ex, "Database schema is not ready for bootstrap seeding; ensure Vela.DbMigrator has run.");
        }
    }

    private async Task SeedStarterGroupsAsync(CancellationToken cancellationToken)
    {
        var existingK8sGroups = await _db.Groups
            .Select(g => g.K8sGroup)
            .ToHashSetAsync(StringComparer.Ordinal, cancellationToken);

        var existingNames = await _db.Groups
            .Select(g => g.Name)
            .ToHashSetAsync(StringComparer.Ordinal, cancellationToken);

        var now = DateTimeOffset.UtcNow;
        var added = 0;

        foreach (var (name, k8sGroup, description) in StarterGroups)
        {
            if (existingK8sGroups.Contains(k8sGroup) || existingNames.Contains(name))
            {
                continue;
            }

            _db.Groups.Add(new Group
            {
                Id = Guid.NewGuid(),
                Name = name,
                K8sGroup = k8sGroup,
                Description = description,
                CreatedAt = now
            });
            existingK8sGroups.Add(k8sGroup);
            existingNames.Add(name);
            added++;
        }

        if (added > 0)
        {
            await _db.SaveChangesAsync(cancellationToken);
            _logger.LogInformation("Seeded {Count} starter Vela groups.", added);
        }
    }

    private async Task EnsureBootstrapAdminGroupAsync(string bootstrapUsername, CancellationToken cancellationToken)
    {
        var adminUser = await _db.Users
            .Include(u => u.UserGroups)
            .FirstOrDefaultAsync(u => u.Username == bootstrapUsername, cancellationToken);

        if (adminUser is null || adminUser.UserGroups.Count > 0)
        {
            return;
        }

        var adminsGroup = await _db.Groups
            .FirstOrDefaultAsync(g => g.K8sGroup == "vela:admins", cancellationToken);

        if (adminsGroup is null)
        {
            return;
        }

        _db.UserGroups.Add(new UserGroup
        {
            UserId = adminUser.Id,
            GroupId = adminsGroup.Id,
            AssignedAt = DateTimeOffset.UtcNow
        });
        await _db.SaveChangesAsync(cancellationToken);
        _logger.LogInformation("Linked bootstrap admin '{Username}' to group 'vela:admins'.", bootstrapUsername);
    }
}
