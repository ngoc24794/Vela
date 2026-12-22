using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using k8s.Autorest;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace Vela.Server.Errors;

public sealed record K8sDenialInfo(string Verb, string Resource, string ApiGroup, string? Namespace);

public sealed partial class GlobalExceptionHandler : IExceptionHandler
{
    [GeneratedRegex(
        @"cannot\s+(?<verb>[a-z*]+)\s+resource\s+""(?<resource>[^""]+)""\s+in\s+API\s+group\s+""(?<group>[^""]*)""(?:\s+in\s+the\s+namespace\s+""(?<ns>[^""]+)""|\s+at\s+the\s+cluster\s+scope)?",
        RegexOptions.CultureInvariant)]
    private static partial Regex K8sDenialRegex();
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

        if (exception is HttpOperationException k8sForbidden && statusCode == StatusCodes.Status403Forbidden)
        {
            var denial = TryParseK8sDenial(k8sForbidden.Response?.Content);
            if (denial is not null)
            {
                problem.Extensions["k8sDenial"] = denial;
            }
        }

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

    public static K8sDenialInfo? TryParseK8sDenial(string? responseContent)
    {
        if (string.IsNullOrWhiteSpace(responseContent))
        {
            return null;
        }

        string? message;
        try
        {
            using var doc = JsonDocument.Parse(responseContent);
            if (doc.RootElement.ValueKind != JsonValueKind.Object ||
                !doc.RootElement.TryGetProperty("message", out var msgProp) ||
                msgProp.ValueKind != JsonValueKind.String)
            {
                return null;
            }

            message = msgProp.GetString();
        }
        catch (JsonException)
        {
            return null;
        }

        if (string.IsNullOrWhiteSpace(message))
        {
            return null;
        }

        var match = K8sDenialRegex().Match(message);
        if (!match.Success)
        {
            return null;
        }

        var verb = match.Groups["verb"].Value;
        var resource = match.Groups["resource"].Value;
        var apiGroup = match.Groups["group"].Value;
        var nsGroup = match.Groups["ns"];
        var ns = nsGroup.Success && !string.IsNullOrEmpty(nsGroup.Value) ? nsGroup.Value : null;

        return new K8sDenialInfo(verb, resource, apiGroup, ns);
    }
}
