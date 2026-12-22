using Microsoft.AspNetCore.HttpOverrides;
using Vela.Server.Admin;
using Vela.Server.Api;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Config;
using Vela.Server.Configuration;
using Vela.Server.Data;
using Vela.Server.Errors;
using Vela.Server.Exec;
using Vela.Server.Kubernetes;
using Vela.Server.Kubernetes.Cluster;
using Vela.Server.Kubernetes.CustomResources;
using Vela.Server.Kubernetes.Networking;
using Vela.Server.Kubernetes.Policy;
using Vela.Server.Kubernetes.Rbac;
using Vela.Server.Kubernetes.Storage;
using Vela.Server.Kubernetes.Workloads;
using Vela.Server.Logs;
using Vela.Server.Mutations;
using Vela.Server.Watch;

var builder = WebApplication.CreateBuilder(args);

// Bind VelaOptions from configuration + VELA_* environment variables.
builder.Services.Configure<VelaOptions>(opts =>
{
    builder.Configuration.GetSection(VelaOptions.SectionName).Bind(opts);

    opts.DbProvider = EnvOr("VELA_DB_PROVIDER", opts.DbProvider);
    opts.DbConnectionString = EnvOr("VELA_DB_CONNECTION", opts.DbConnectionString);
    if (bool.TryParse(Environment.GetEnvironmentVariable("VELA_DEV_AUTO_MIGRATE"), out var devAutoMigrate))
    {
        opts.DevAutoMigrate = devAutoMigrate;
    }

    opts.BootstrapAdminUser = EnvOr("VELA_BOOTSTRAP_ADMIN_USER", opts.BootstrapAdminUser);
    opts.BootstrapAdminPassword = EnvOr("VELA_BOOTSTRAP_ADMIN_PASSWORD", opts.BootstrapAdminPassword);

    if (int.TryParse(Environment.GetEnvironmentVariable("VELA_SESSION_TTL_HOURS"), out var ttl))
    {
        opts.SessionTtlHours = ttl;
    }

    if (int.TryParse(Environment.GetEnvironmentVariable("VELA_SESSION_IDLE_MINUTES"), out var idleMins))
    {
        opts.SessionIdleTimeoutMinutes = idleMins;
    }

    if (int.TryParse(Environment.GetEnvironmentVariable("VELA_EXEC_IDLE_TIMEOUT_SECONDS"), out var execIdle))
    {
        opts.ExecIdleTimeoutSeconds = execIdle;
    }

    if (int.TryParse(Environment.GetEnvironmentVariable("VELA_EXEC_MAX_DURATION_SECONDS"), out var execMax))
    {
        opts.ExecMaxDurationSeconds = execMax;
    }

    if (int.TryParse(Environment.GetEnvironmentVariable("VELA_LOG_IDLE_TIMEOUT_SECONDS"), out var logIdle))
    {
        opts.LogIdleTimeoutSeconds = logIdle;
    }

    if (bool.TryParse(Environment.GetEnvironmentVariable("VELA_COOKIE_SECURE"), out var cookieSecure))
    {
        opts.CookieSecure = cookieSecure;
    }

    if (int.TryParse(Environment.GetEnvironmentVariable("VELA_AUDIT_RETENTION_DAYS"), out var retention))
    {
        opts.AuditRetentionDays = retention;
    }

    opts.AllowedOrigins = EnvOr("VELA_ALLOWED_ORIGINS", opts.AllowedOrigins);
});

var velaOptions = new VelaOptions();
builder.Configuration.GetSection(VelaOptions.SectionName).Bind(velaOptions);
velaOptions.DbProvider = EnvOr("VELA_DB_PROVIDER", velaOptions.DbProvider);
velaOptions.DbConnectionString = EnvOr("VELA_DB_CONNECTION", velaOptions.DbConnectionString);

// Structured JSON logging (or simple console in Development).
builder.Logging.ClearProviders();
if (builder.Environment.IsDevelopment())
{
    builder.Logging.AddSimpleConsole();
}
else
{
    builder.Logging.AddJsonConsole(o =>
    {
        o.IncludeScopes = true;
        o.TimestampFormat = "yyyy-MM-ddTHH:mm:ss.fffZ";
        o.UseUtcTimestamp = true;
    });
}

builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();
builder.Services.AddOpenApi();
builder.Services.AddMemoryCache();
builder.Services.AddSignalR();
builder.Services.AddResponseCompression(o => o.EnableForHttps = true);

builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.KnownNetworks.Clear();
    o.KnownProxies.Clear();
});

builder.Services.AddVelaDatabase(velaOptions);
builder.Services.AddScoped<DataSeeder>();
builder.Services.AddScoped<IAuditService, AuditService>();
builder.Services.AddSingleton<IPasswordHasher, Argon2PasswordHasher>();
builder.Services.AddSingleton<IKubernetesClientFactory, KubernetesClientFactory>();
builder.Services.AddSingleton<WatchSubscriptionManager>();
builder.Services.AddSingleton<StreamLimiter>();
builder.Services.AddSingleton<SecretRevealRateLimiter>();
builder.Services.AddScoped<YamlApplyService>();
builder.Services.AddScoped<RbacCapabilityService>();

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var seeder = scope.ServiceProvider.GetRequiredService<DataSeeder>();
    await seeder.InitializeAsync();
}

app.UseForwardedHeaders();
app.UseExceptionHandler();
app.UseResponseCompression();

app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        var path = ctx.Context.Request.Path.Value ?? string.Empty;
        if (path.StartsWith("/assets/", StringComparison.OrdinalIgnoreCase))
        {
            ctx.Context.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
        }
        else if (path.EndsWith("index.html", StringComparison.OrdinalIgnoreCase))
        {
            ctx.Context.Response.Headers.CacheControl = "no-cache";
        }
    }
});

app.UseWebSockets(new WebSocketOptions
{
    KeepAliveInterval = TimeSpan.FromSeconds(30)
});
app.UseMiddleware<SessionAuthenticationMiddleware>();

app.MapOpenApi();
app.MapHealthAndInfoEndpoints();
app.MapAuthEndpoints();
app.MapAdminEndpoints();
app.MapAuditEndpoints();
app.MapKubernetesReadEndpoints();
app.MapWorkloadReadEndpoints();
app.MapNetworkingReadEndpoints();
app.MapStorageReadEndpoints();
app.MapPolicyReadEndpoints();
app.MapRbacReadEndpoints();
app.MapRbacCapabilityEndpoints();
app.MapRbacMutationEndpoints();
app.MapRbacLookupEndpoints();
app.MapClusterExtReadEndpoints();
app.MapCustomResourceEndpoints();
app.MapWorkloadMutationEndpoints();
app.MapConfigMapEndpoints();
app.MapSecretEndpoints();
app.MapCertManagerEndpoints();
app.MapPodLogsEndpoints();
app.MapPodExecEndpoints();
app.MapHub<WatchHub>("/hubs/watch");

if (File.Exists(Path.Combine(app.Environment.WebRootPath ?? "wwwroot", "index.html")))
{
    app.MapFallbackToFile("index.html");
}

app.Run();

static string EnvOr(string key, string fallback)
{
    var val = Environment.GetEnvironmentVariable(key);
    return string.IsNullOrWhiteSpace(val) ? fallback : val;
}

public partial class Program;
