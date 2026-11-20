using System.Net;
using k8s.Autorest;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace Vela.Server.Errors;

public sealed class GlobalExceptionHandler : IExceptionHandler
{
    private readonly ILogger<GlobalExceptionHandler> _logger;

    public GlobalExceptionHandler(ILogger<GlobalExceptionHandler> logger)
    {
        _logger = logger;
    }

    public async ValueTask<bool> TryHandleAsync(
        HttpContext httpContext,
        Exception exception,
        CancellationToken cancellationToken)
    {
        var correlationId = httpContext.TraceIdentifier;

        var (statusCode, errorCode, title, detail) = exception switch
        {
            VelaException vx => (vx.StatusCode, vx.ErrorCode, vx.ErrorCode, vx.Message),
            HttpOperationException k8sEx => MapK8sException(k8sEx),
            _ => (StatusCodes.Status500InternalServerError, "INTERNAL_ERROR", "Internal server error",
                "An unexpected error occurred.")
        };

        if (statusCode >= 500)
        {
            _logger.LogError(exception, "Unhandled exception (correlationId={CorrelationId})", correlationId);
        }
        else
        {
            _logger.LogWarning("Request failed with {StatusCode} {ErrorCode} (correlationId={CorrelationId}): {Detail}",
                statusCode, errorCode, correlationId, detail);
        }

        var problem = new ProblemDetails
        {
            Type = $"https://vela.local/errors/{errorCode.ToLowerInvariant().Replace('_', '-')}",
            Title = title,
            Status = statusCode,
            Detail = detail,
            Instance = httpContext.Request.Path
        };
        problem.Extensions["errorCode"] = errorCode;
        problem.Extensions["correlationId"] = correlationId;

        httpContext.Response.StatusCode = statusCode;
        httpContext.Response.ContentType = "application/problem+json";
        await httpContext.Response.WriteAsJsonAsync(problem, cancellationToken);
        return true;
    }

    private static (int Status, string Code, string Title, string Detail) MapK8sException(HttpOperationException ex)
    {
        var status = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
        return status switch
        {
            401 => (401, "K8S_UNAUTHORIZED", "Kubernetes authentication failed", "Upstream Kubernetes API rejected credentials."),
            403 => (403, "K8S_FORBIDDEN", "Kubernetes RBAC denied", "You do not have permission to perform this Kubernetes operation."),
            404 => (404, "K8S_NOT_FOUND", "Resource not found", "The requested Kubernetes resource was not found."),
            409 => (409, "K8S_CONFLICT", "Resource conflict", "The Kubernetes resource was modified concurrently."),
            422 => (422, "K8S_VALIDATION_FAILED", "Validation failed", "Kubernetes rejected the resource specification."),
            >= 500 => (503, "K8S_UNAVAILABLE", "Kubernetes API unavailable", "Upstream Kubernetes API error."),
            _ => (status, "K8S_ERROR", "Kubernetes API error", $"Kubernetes API returned HTTP {status}.")
        };
    }
}
