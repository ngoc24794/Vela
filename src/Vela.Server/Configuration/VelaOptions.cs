namespace Vela.Server.Configuration;

public sealed class VelaOptions
{
    public const string SectionName = "Vela";

    public string DbProvider { get; set; } = string.Empty;
    public string DbConnectionString { get; set; } = string.Empty;
    public bool DevAutoMigrate { get; set; }

    public string BootstrapAdminUser { get; set; } = "admin";
    public string BootstrapAdminPassword { get; set; } = string.Empty;

    public int SessionTtlHours { get; set; } = 12;
    public int SessionIdleTimeoutMinutes { get; set; } = 60;
    public int ExecIdleTimeoutSeconds { get; set; } = 900;
    public int ExecMaxDurationSeconds { get; set; } = 7200;
    public int LogIdleTimeoutSeconds { get; set; } = 3600;
    public bool CookieSecure { get; set; } = true;
    public int AuditRetentionDays { get; set; } = 90;
    public string AllowedOrigins { get; set; } = string.Empty;
}
