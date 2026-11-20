using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Vela.Server.Data.Entities;

namespace Vela.Server.Data;

public class VelaDbContext : DbContext, IDataProtectionKeyContext
{
    public VelaDbContext(DbContextOptions options) : base(options)
    {
    }

    public DbSet<User> Users => Set<User>();
    public DbSet<Group> Groups => Set<Group>();
    public DbSet<UserGroup> UserGroups => Set<UserGroup>();
    public DbSet<Session> Sessions => Set<Session>();
    public DbSet<UserPreference> UserPreferences => Set<UserPreference>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<User>(e =>
        {
            e.ToTable("users");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.Username).HasColumnName("username").HasMaxLength(64).IsRequired();
            e.Property(x => x.DisplayName).HasColumnName("display_name").HasMaxLength(128).IsRequired();
            e.Property(x => x.PasswordHash).HasColumnName("password_hash").HasMaxLength(256).IsRequired();
            e.Property(x => x.VelaRole).HasColumnName("vela_role").HasMaxLength(32).IsRequired();
            e.Property(x => x.IsActive).HasColumnName("is_active").HasDefaultValue(true).IsRequired();
            e.Property(x => x.MustChangePassword).HasColumnName("must_change_password").HasDefaultValue(false).IsRequired();
            e.Property(x => x.FailedLoginCount).HasColumnName("failed_login_count").HasDefaultValue(0).IsRequired();
            e.Property(x => x.LockedUntil).HasColumnName("locked_until");
            e.Property(x => x.CreatedAt).HasColumnName("created_at").IsRequired();
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at").IsRequired();
            e.HasIndex(x => x.Username).IsUnique();
        });

        modelBuilder.Entity<Group>(e =>
        {
            e.ToTable("groups");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.Name).HasColumnName("name").HasMaxLength(64).IsRequired();
            e.Property(x => x.K8sGroup).HasColumnName("k8s_group").HasMaxLength(128).IsRequired();
            e.Property(x => x.Description).HasColumnName("description").HasMaxLength(256);
            e.Property(x => x.CreatedAt).HasColumnName("created_at").IsRequired();
            e.HasIndex(x => x.Name).IsUnique();
            e.HasIndex(x => x.K8sGroup).IsUnique();
        });

        modelBuilder.Entity<UserGroup>(e =>
        {
            e.ToTable("user_groups");
            e.HasKey(x => new { x.UserId, x.GroupId });
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.GroupId).HasColumnName("group_id");
            e.Property(x => x.AssignedAt).HasColumnName("assigned_at").IsRequired();
            e.HasOne(x => x.User).WithMany(u => u.UserGroups).HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(x => x.Group).WithMany(g => g.UserGroups).HasForeignKey(x => x.GroupId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Session>(e =>
        {
            e.ToTable("sessions");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.UserId).HasColumnName("user_id").IsRequired();
            e.Property(x => x.TokenHash).HasColumnName("token_hash").HasMaxLength(64).IsRequired();
            e.Property(x => x.CsrfToken).HasColumnName("csrf_token").HasMaxLength(64).IsRequired();
            e.Property(x => x.IpAddress).HasColumnName("ip_address").HasMaxLength(64);
            e.Property(x => x.UserAgent).HasColumnName("user_agent").HasMaxLength(512);
            e.Property(x => x.CreatedAt).HasColumnName("created_at").IsRequired();
            e.Property(x => x.ExpiresAt).HasColumnName("expires_at").IsRequired();
            e.Property(x => x.LastSeenAt).HasColumnName("last_seen_at").IsRequired();
            e.Property(x => x.RevokedAt).HasColumnName("revoked_at");
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasIndex(x => x.UserId);
            e.HasIndex(x => x.ExpiresAt);
            e.HasOne(x => x.User).WithMany(u => u.Sessions).HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<UserPreference>(e =>
        {
            e.ToTable("user_preferences");
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.Theme).HasColumnName("theme").HasMaxLength(16).HasDefaultValue("system").IsRequired();
            e.Property(x => x.Language).HasColumnName("language").HasMaxLength(8).HasDefaultValue("en").IsRequired();
            e.Property(x => x.DefaultNamespace).HasColumnName("default_namespace").HasMaxLength(64);
            e.Property(x => x.UpdatedAt).HasColumnName("updated_at").IsRequired();
            e.HasOne(x => x.User).WithOne(u => u.Preference).HasForeignKey<UserPreference>(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AuditLog>(e =>
        {
            e.ToTable("audit_logs");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id").ValueGeneratedOnAdd();
            e.Property(x => x.Timestamp).HasColumnName("timestamp").IsRequired();
            e.Property(x => x.ActorUserId).HasColumnName("actor_user_id");
            e.Property(x => x.ActorUsername).HasColumnName("actor_username").HasMaxLength(64).IsRequired();
            e.Property(x => x.ActorGroupsJson).HasColumnName("actor_groups_json").IsRequired();
            e.Property(x => x.Action).HasColumnName("action").HasMaxLength(32).IsRequired();
            e.Property(x => x.ResourceKind).HasColumnName("resource_kind").HasMaxLength(64);
            e.Property(x => x.ResourceNamespace).HasColumnName("resource_namespace").HasMaxLength(64);
            e.Property(x => x.ResourceName).HasColumnName("resource_name").HasMaxLength(253);
            e.Property(x => x.RequestSummaryJson).HasColumnName("request_summary_json");
            e.Property(x => x.Status).HasColumnName("status").HasMaxLength(16).IsRequired();
            e.Property(x => x.K8sStatusCode).HasColumnName("k8s_status_code");
            e.Property(x => x.ErrorMessage).HasColumnName("error_message").HasMaxLength(1024);
            e.Property(x => x.ClientIp).HasColumnName("client_ip").HasMaxLength(64);
            e.Property(x => x.CorrelationId).HasColumnName("correlation_id").HasMaxLength(64).IsRequired();

            e.HasIndex(x => x.Timestamp).IsDescending();
            e.HasIndex(x => new { x.ActorUserId, x.Timestamp }).IsDescending(false, true);
            e.HasIndex(x => new { x.ResourceKind, x.ResourceNamespace, x.ResourceName });
            e.HasIndex(x => new { x.Action, x.Timestamp }).IsDescending(false, true);
        });

        modelBuilder.Entity<DataProtectionKey>(e =>
        {
            e.ToTable("data_protection_keys");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasColumnName("id");
            e.Property(x => x.FriendlyName).HasColumnName("friendly_name").HasMaxLength(256);
            e.Property(x => x.Xml).HasColumnName("xml");
        });

        // SQLite (used only in tests) cannot ORDER BY DateTimeOffset natively; convert to binary ticks only on SQLite.
        if (Database.ProviderName?.Contains("Sqlite", StringComparison.OrdinalIgnoreCase) == true)
        {
            var converter = new Microsoft.EntityFrameworkCore.Storage.ValueConversion.DateTimeOffsetToBinaryConverter();
            foreach (var entityType in modelBuilder.Model.GetEntityTypes())
            {
                foreach (var prop in entityType.GetProperties())
                {
                    if (prop.ClrType == typeof(DateTimeOffset) || prop.ClrType == typeof(DateTimeOffset?))
                    {
                        prop.SetValueConverter(converter);
                    }
                }
            }
        }
    }
}
