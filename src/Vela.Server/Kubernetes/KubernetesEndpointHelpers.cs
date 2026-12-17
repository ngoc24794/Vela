using System.Net;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;

namespace Vela.Server.Kubernetes;

public static class KubernetesEndpointHelpers
{
    public static int ClampLimit(int? limit) => Math.Clamp(limit ?? 250, 1, 500);

    public static string RequireNamespace(string? @namespace, string kind)
    {
        if (string.IsNullOrWhiteSpace(@namespace))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "NAMESPACE_REQUIRED",
                $"Query parameter 'namespace' is required for kind '{kind}'.");
        }

        return @namespace.Trim();
    }

    public static async Task<T> ExecuteReadAsync<T>(
        Func<Task<T>> call,
        HttpContext httpContext,
        VelaUserContext user,
        IAuditService audit,
        string kind,
        string? ns,
        string? name,
        CancellationToken ct)
    {
        try
        {
            return await call();
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId,
                user.Username,
                user.K8sGroups,
                AuditActions.ReadDenied,
                kind,
                ns,
                name,
                null,
                "denied",
                403,
                "Kubernetes RBAC denied.",
                httpContext.Connection.RemoteIpAddress?.ToString(),
                httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    public static async Task<(bool Accessible, bool Denied, T? Data)> TryReadSectionAsync<T>(
        Func<Task<T>> call) where T : class
    {
        try
        {
            var data = await call();
            return (true, false, data);
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
        {
            return (false, true, null);
        }
    }

    public static IEnumerable<T> FilterAndSort<T>(
        IEnumerable<T> source,
        string? q,
        string? sort) where T : IKubernetesObject<V1ObjectMeta>
    {
        var filtered = source;
        if (!string.IsNullOrWhiteSpace(q))
        {
            var term = q.Trim();
            filtered = filtered.Where(item =>
                item.Metadata?.Name?.Contains(term, StringComparison.OrdinalIgnoreCase) ?? false);
        }

        return sort?.ToLowerInvariant() switch
        {
            "name_desc" => filtered.OrderByDescending(item => item.Metadata?.Name),
            "created_desc" => filtered.OrderByDescending(item => item.Metadata?.CreationTimestamp),
            _ => filtered.OrderBy(item => item.Metadata?.Name)
        };
    }
}
