using Microsoft.EntityFrameworkCore;
using Vela.Server.Data;

namespace Vela.Server.Api;

public static class HealthAndInfoEndpoints
{
    private const string ServiceAccountTokenPath = "/var/run/secrets/kubernetes.io/serviceaccount/token";

    public static IEndpointRouteBuilder MapHealthAndInfoEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/healthz", () => Results.Ok(new { status = "healthy" }))
            .WithTags("Health");

        endpoints.MapGet("/readyz", async (VelaDbContext db, CancellationToken ct) =>
        {
            var inCluster = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("KUBERNETES_SERVICE_HOST"));
            var saTokenOk = !inCluster || File.Exists(ServiceAccountTokenPath);

            bool dbOk;
            try
            {
                dbOk = await db.Database.CanConnectAsync(ct);
            }
            catch
            {
                dbOk = false;
            }

            if (!dbOk)
            {
                return Results.Json(
                    new
                    {
                        status = "unready",
                        database = false,
                        migrationsUpToDate = false,
                        pendingMigrations = Array.Empty<string>(),
                        serviceAccountToken = saTokenOk
                    },
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            var pendingMigrations = Array.Empty<string>();
            var migrationsUpToDate = true;

            if (db.Database.IsRelational())
            {
                try
                {
                    pendingMigrations = (await db.Database.GetPendingMigrationsAsync(ct)).ToArray();
                    var schemaReadable = await db.Users.AsNoTracking().Take(1).CountAsync(ct) >= 0;
                    migrationsUpToDate = pendingMigrations.Length == 0 && schemaReadable;
                }
                catch
                {
                    migrationsUpToDate = false;
                }
            }

            if (!migrationsUpToDate || !saTokenOk)
            {
                return Results.Json(
                    new
                    {
                        status = "unready",
                        database = true,
                        migrationsUpToDate,
                        pendingMigrations,
                        serviceAccountToken = saTokenOk
                    },
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }

            return Results.Ok(new
            {
                status = "ready",
                database = true,
                migrationsUpToDate = true,
                pendingMigrations = Array.Empty<string>(),
                inCluster
            });
        }).WithTags("Health");

        endpoints.MapGet("/api/v1/info", () =>
        {
            var version = typeof(HealthAndInfoEndpoints).Assembly.GetName().Version?.ToString() ?? "0.1.0";
            return Results.Ok(new
            {
                name = "Vela",
                version,
                milestone = "M2"
            });
        }).WithTags("Meta");

        return endpoints;
    }
}
