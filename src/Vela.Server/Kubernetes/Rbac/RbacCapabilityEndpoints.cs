using Microsoft.AspNetCore.Mvc;
using Vela.Server.Auth;
using Vela.Server.Errors;

namespace Vela.Server.Kubernetes.Rbac;

public static class RbacCapabilityEndpoints
{
    public static IEndpointRouteBuilder MapRbacCapabilityEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var api = endpoints.MapGroup("/api/v1/rbac").WithTags("RBAC Capabilities");

        api.MapPost("/can-i", CanIAsync);
        api.MapGet("/capabilities", GetCapabilitiesAsync);
        api.MapGet("/my-permissions", GetMyPermissionsAsync);

        return endpoints;
    }

    private static async Task<IResult> CanIAsync(
        CanIRequest request,
        HttpContext httpContext,
        RbacCapabilityService service,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Verb) || string.IsNullOrWhiteSpace(request.Resource))
        {
            throw new VelaException(
                StatusCodes.Status400BadRequest,
                "INVALID_CAN_I_REQUEST",
                "Both 'verb' and 'resource' are required.");
        }

        var user = httpContext.GetRequiredVelaUser();
        var result = await service.CheckCanIAsync(user, request, ct);
        return Results.Ok(result);
    }

    private static async Task<IResult> GetCapabilitiesAsync(
        [FromQuery(Name = "namespace")] string? ns,
        HttpContext httpContext,
        RbacCapabilityService service,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var result = await service.GetCapabilitiesAsync(user, ns, ct);
        return Results.Ok(result);
    }

    private static async Task<IResult> GetMyPermissionsAsync(
        [FromQuery(Name = "namespace")] string? ns,
        HttpContext httpContext,
        RbacCapabilityService service,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        var result = await service.GetMyPermissionsAsync(user, ns, ct);
        return Results.Ok(result);
    }
}
