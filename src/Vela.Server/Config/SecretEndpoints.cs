using System.Globalization;
using System.Net;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;
using Vela.Server.Kubernetes;

namespace Vela.Server.Config;

public static partial class SecretEndpoints
{
    [GeneratedRegex("^[a-z0-9]{6}$", RegexOptions.Compiled)]
    private static partial Regex BootstrapTokenIdRegex();

    [GeneratedRegex("^[a-z0-9]{16}$", RegexOptions.Compiled)]
    private static partial Regex BootstrapTokenSecretRegex();

    public static IEndpointRouteBuilder MapSecretEndpoints(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/v1/tls/inspect", InspectTlsAsync).WithTags("Secrets");

        var api = endpoints.MapGroup("/api/v1/namespaces/{ns}/secrets").WithTags("Secrets");

        api.MapGet("/", ListSecretsAsync);
        api.MapGet("/{name}", GetSecretMetadataAsync);
        api.MapPost("/{name}/reveal", RevealSecretKeyAsync);
        api.MapPost("/{name}/renew-tls", RenewTlsSecretAsync);
        api.MapPost("/", CreateSecretAsync);
        api.MapPut("/{name}", UpdateSecretAsync);
        api.MapDelete("/{name}", DeleteSecretAsync);

        return endpoints;
    }

    private static async Task<IResult> ListSecretsAsync(
        string ns,
        int? limit,
        string? @continue,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        try
        {
            var list = await client.CoreV1.ListNamespacedSecretAsync(
                ns,
                continueParameter: @continue,
                limit: Math.Clamp(limit ?? 250, 1, 500),
                cancellationToken: ct);

            // NEVER return Secret values in list responses
            var items = list.Items.Select(MapSummary).ToList();
            return Results.Ok(new
            {
                items,
                continueToken = list.Metadata?.ContinueProperty,
                resourceVersion = list.Metadata?.ResourceVersion
            });
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ReadDenied,
                "Secret", ns, null, null, "denied", 403, "Kubernetes RBAC denied.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> GetSecretMetadataAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        try
        {
            var secret = await client.CoreV1.ReadNamespacedSecretAsync(name, ns, cancellationToken: ct);
            return Results.Ok(MapDetail(secret));
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
        {
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.ReadDenied,
                "Secret", ns, name, null, "denied", 403, "Kubernetes RBAC denied.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> RevealSecretKeyAsync(
        string ns,
        string name,
        RevealSecretRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        SecretRevealRateLimiter rateLimiter,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(request.Key))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "KEY_REQUIRED", "Secret key name is required.");
        }

        var user = httpContext.GetRequiredVelaUser();
        if (!rateLimiter.TryAcquire(user.UserId))
        {
            throw new VelaException(StatusCodes.Status429TooManyRequests, "RATE_LIMITED",
                "Too many secret reveal requests. Please wait before trying again.");
        }

        httpContext.Response.Headers.CacheControl = "no-store, no-cache";
        httpContext.Response.Headers.Pragma = "no-cache";

        using var client = k8sFactory.CreateForUser(user);
        try
        {
            var secret = await client.CoreV1.ReadNamespacedSecretAsync(name, ns, cancellationToken: ct);
            if (secret.Data is null || !secret.Data.TryGetValue(request.Key, out var rawBytes))
            {
                throw new VelaException(StatusCodes.Status404NotFound, "SECRET_KEY_NOT_FOUND",
                    $"Key '{request.Key}' was not found in Secret '{ns}/{name}'.");
            }

            // Audit ONLY the key name, NEVER the value
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.SecretReveal,
                "Secret", ns, name,
                new { key = request.Key },
                "success", StatusCodes.Status200OK, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

            var (decoded, encoding) = DecodeSecretBytes(rawBytes);
            return Results.Ok(new RevealSecretResponse(name, ns, request.Key, decoded, encoding));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.SecretReveal,
                "Secret", ns, name,
                new { key = request.Key },
                code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> CreateSecretAsync(
        string ns,
        UpsertSecretRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        ConfigValidation.ValidateResourceName(request.Name, "Secret");
        var (data, keyInfos, totalBytes) = BuildAndValidateSecretData(request);

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var body = new V1Secret
        {
            ApiVersion = "v1",
            Kind = "Secret",
            Metadata = new V1ObjectMeta
            {
                Name = request.Name!,
                NamespaceProperty = ns,
                Annotations = request.Annotations is { Count: > 0 }
                    ? new Dictionary<string, string>(request.Annotations, StringComparer.Ordinal)
                    : null
            },
            Type = request.Type,
            Immutable = request.Immutable ? true : null,
            Data = data
        };

        try
        {
            var created = await client.CoreV1.CreateNamespacedSecretAsync(body, ns, cancellationToken: ct);

            // Audit ONLY key names and sizes — NEVER secret values
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.SecretCreate,
                "Secret", ns, request.Name!,
                new { type = request.Type, keys = keyInfos.Select(k => new { k.Name, k.SizeBytes }).ToArray(), totalSizeBytes = totalBytes },
                "success", StatusCodes.Status201Created, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

            return Results.Created($"/api/v1/namespaces/{ns}/secrets/{request.Name}", MapDetail(created));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.SecretCreate,
                "Secret", ns, request.Name,
                new { type = request.Type, keys = keyInfos.Select(k => k.Name).ToArray(), totalSizeBytes = totalBytes },
                code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> UpdateSecretAsync(
        string ns,
        string name,
        UpsertSecretRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var (data, keyInfos, totalBytes) = BuildAndValidateSecretData(request);

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            var existing = await client.CoreV1.ReadNamespacedSecretAsync(name, ns, cancellationToken: ct);
            if (existing.Immutable == true)
            {
                throw new VelaException(StatusCodes.Status422UnprocessableEntity, "IMMUTABLE_RESOURCE",
                    $"Secret '{ns}/{name}' is immutable and cannot be updated.");
            }

            if (!string.IsNullOrWhiteSpace(request.ResourceVersion) &&
                !string.Equals(request.ResourceVersion, existing.Metadata?.ResourceVersion, StringComparison.Ordinal))
            {
                await audit.AppendAsync(new AuditEntryRequest(
                    user.UserId, user.Username, user.K8sGroups, AuditActions.SecretUpdate,
                    "Secret", ns, name, new { conflict = true },
                    "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.",
                    httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
                throw new VelaException(StatusCodes.Status409Conflict, "K8S_CONFLICT",
                    "Secret was modified concurrently. Reload before updating.");
            }

            existing.Data = data;
            if (!string.IsNullOrWhiteSpace(request.Type))
            {
                existing.Type = request.Type;
            }
            if (request.Immutable)
            {
                existing.Immutable = true;
            }
            if (request.Annotations is not null)
            {
                existing.Metadata ??= new V1ObjectMeta();
                existing.Metadata.Annotations ??= new Dictionary<string, string>(StringComparer.Ordinal);
                foreach (var (k, v) in request.Annotations)
                {
                    existing.Metadata.Annotations[k] = v;
                }
            }

            var updated = await client.CoreV1.ReplaceNamespacedSecretAsync(existing, name, ns, cancellationToken: ct);

            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.SecretUpdate,
                "Secret", ns, name,
                new { type = updated.Type, keys = keyInfos.Select(k => new { k.Name, k.SizeBytes }).ToArray(), totalSizeBytes = totalBytes },
                "success", StatusCodes.Status200OK, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

            return Results.Ok(MapDetail(updated));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.SecretUpdate,
                "Secret", ns, name,
                new { type = request.Type, keys = keyInfos.Select(k => k.Name).ToArray(), totalSizeBytes = totalBytes },
                code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static async Task<IResult> DeleteSecretAsync(
        string ns,
        string name,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        DeleteSecretRequest? body = null;
        if (httpContext.Request.ContentLength is > 0 || httpContext.Request.HasJsonContentType())
        {
            try
            {
                body = await httpContext.Request.ReadFromJsonAsync<DeleteSecretRequest>(ct);
            }
            catch (JsonException)
            {
                throw new VelaException(StatusCodes.Status400BadRequest, "INVALID_BODY", "Invalid JSON body.");
            }
        }

        if (!string.Equals(body?.ConfirmName, name, StringComparison.Ordinal))
        {
            throw new VelaException(StatusCodes.Status400BadRequest, "CONFIRMATION_REQUIRED",
                $"Deleting Secret '{ns}/{name}' requires JSON body {{\"confirmName\": \"{name}\"}}.");
        }

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);
        try
        {
            await client.CoreV1.DeleteNamespacedSecretAsync(name, ns, cancellationToken: ct);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.Delete,
                "Secret", ns, name, new { confirmedByName = true },
                "success", StatusCodes.Status200OK, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            return Results.Ok(new { kind = "Secret", name, @namespace = ns, status = "Deleted" });
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.Delete,
                "Secret", ns, name, null,
                code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static (Dictionary<string, byte[]> Data, List<SecretKeyInfo> Keys, long TotalBytes) BuildAndValidateSecretData(
        UpsertSecretRequest request)
    {
        ConfigValidation.ValidateSecretType(request.Type);

        var fields = request.Fields is null
            ? new Dictionary<string, string>(StringComparer.Ordinal)
            : new Dictionary<string, string>(request.Fields, StringComparer.Ordinal);

        if (request.DockerRegistry is not null &&
            (string.Equals(request.Type, "kubernetes.io/dockerconfigjson", StringComparison.Ordinal) ||
             string.Equals(request.Type, "kubernetes.io/dockercfg", StringComparison.Ordinal)))
        {
            var authEntry = BuildDockerAuthEntry(request.DockerRegistry);
            if (string.Equals(request.Type, "kubernetes.io/dockerconfigjson", StringComparison.Ordinal))
            {
                var dockerJson = JsonSerializer.Serialize(new
                {
                    auths = new Dictionary<string, object> { [request.DockerRegistry.Server] = authEntry }
                });
                fields[".dockerconfigjson"] = request.ValuesAreBase64
                    ? Convert.ToBase64String(Encoding.UTF8.GetBytes(dockerJson))
                    : dockerJson;
            }
            else
            {
                var dockerCfgJson = JsonSerializer.Serialize(
                    new Dictionary<string, object> { [request.DockerRegistry.Server] = authEntry });
                fields[".dockercfg"] = request.ValuesAreBase64
                    ? Convert.ToBase64String(Encoding.UTF8.GetBytes(dockerCfgJson))
                    : dockerCfgJson;
            }
        }

        var data = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        long totalBytes = 0;

        foreach (var (k, v) in fields)
        {
            ConfigValidation.ValidateKeyName(k);
            byte[] bytes;
            if (request.ValuesAreBase64)
            {
                try
                {
                    bytes = Convert.FromBase64String(v ?? string.Empty);
                }
                catch (FormatException)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_BASE64",
                        $"Secret field '{k}' is not valid base64.");
                }
            }
            else
            {
                bytes = Encoding.UTF8.GetBytes(v ?? string.Empty);
            }

            data[k] = bytes;
            totalBytes += bytes.Length;
        }

        if (totalBytes > ConfigValidation.MaxTotalBytes)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "SECRET_TOO_LARGE",
                $"Secret total size ({totalBytes} bytes) exceeds 1 MiB limit.");
        }

        ValidateTypedSecretFields(request.Type, data, request.Annotations);

        var keyInfos = data
            .OrderBy(kv => kv.Key, StringComparer.Ordinal)
            .Select(kv => new SecretKeyInfo(kv.Key, kv.Value.Length))
            .ToList();

        return (data, keyInfos, totalBytes);
    }

    private static Dictionary<string, object?> BuildDockerAuthEntry(DockerRegistryAuthInput registry)
    {
        if (string.IsNullOrWhiteSpace(registry.Server) ||
            string.IsNullOrWhiteSpace(registry.Username) ||
            string.IsNullOrWhiteSpace(registry.Password))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_DOCKER_REGISTRY",
                "Docker registry builder requires server, username, and password.");
        }

        var auth = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{registry.Username}:{registry.Password}"));
        var authEntry = new Dictionary<string, object?>
        {
            ["username"] = registry.Username,
            ["password"] = registry.Password,
            ["auth"] = auth
        };
        if (!string.IsNullOrWhiteSpace(registry.Email))
        {
            authEntry["email"] = registry.Email;
        }

        return authEntry;
    }

    private static void ValidateTypedSecretFields(
        string type,
        IReadOnlyDictionary<string, byte[]> data,
        IReadOnlyDictionary<string, string>? annotations)
    {
        switch (type)
        {
            case "kubernetes.io/tls":
            {
                if (!data.TryGetValue("tls.crt", out var crtBytes) || crtBytes.Length == 0 ||
                    !data.TryGetValue("tls.key", out var keyBytes) || keyBytes.Length == 0)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "TLS_KEYS_REQUIRED",
                        "kubernetes.io/tls Secret requires non-empty 'tls.crt' and 'tls.key'.");
                }

                var crtPem = Encoding.UTF8.GetString(crtBytes);
                var keyPem = Encoding.UTF8.GetString(keyBytes);
                try
                {
                    using var cert = X509Certificate2.CreateFromPem(crtPem);
                }
                catch (Exception)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_TLS_CERT",
                        "Secret 'tls.crt' is not a valid PEM X.509 certificate.");
                }

                if (!keyPem.Contains("PRIVATE KEY", StringComparison.Ordinal))
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_TLS_KEY",
                        "Secret 'tls.key' must be a PEM-encoded private key.");
                }
                break;
            }
            case "kubernetes.io/dockercfg":
            {
                if (!data.TryGetValue(".dockercfg", out var cfgBytes) || cfgBytes.Length == 0)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "DOCKERCFG_REQUIRED",
                        "kubernetes.io/dockercfg Secret requires '.dockercfg'.");
                }
                try
                {
                    using var doc = JsonDocument.Parse(cfgBytes);
                    if (doc.RootElement.ValueKind != JsonValueKind.Object)
                    {
                        throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_DOCKERCFG",
                            "'.dockercfg' must be a JSON object.");
                    }
                }
                catch (JsonException)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_DOCKERCFG",
                        "'.dockercfg' must be valid JSON.");
                }
                break;
            }
            case "kubernetes.io/dockerconfigjson":
            {
                if (!data.TryGetValue(".dockerconfigjson", out var jsonBytes) || jsonBytes.Length == 0)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "DOCKERCONFIG_REQUIRED",
                        "kubernetes.io/dockerconfigjson Secret requires '.dockerconfigjson'.");
                }
                try
                {
                    using var doc = JsonDocument.Parse(jsonBytes);
                    if (!doc.RootElement.TryGetProperty("auths", out _))
                    {
                        throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_DOCKERCONFIG",
                            "'.dockerconfigjson' must contain an 'auths' object.");
                    }
                }
                catch (JsonException)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_DOCKERCONFIG",
                        "'.dockerconfigjson' must be valid JSON.");
                }
                break;
            }
            case "kubernetes.io/basic-auth":
            {
                if (!data.ContainsKey("username") && !data.ContainsKey("password"))
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "BASIC_AUTH_KEYS_REQUIRED",
                        "kubernetes.io/basic-auth Secret requires at least one of 'username' or 'password'.");
                }
                break;
            }
            case "kubernetes.io/ssh-auth":
            {
                if (!data.TryGetValue("ssh-privatekey", out var sshBytes) || sshBytes.Length == 0)
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "SSH_KEY_REQUIRED",
                        "kubernetes.io/ssh-auth Secret requires non-empty 'ssh-privatekey'.");
                }
                break;
            }
            case "kubernetes.io/service-account-token":
            {
                var hasSaAnnotation = annotations is not null &&
                    annotations.TryGetValue("kubernetes.io/service-account.name", out var saName) &&
                    !string.IsNullOrWhiteSpace(saName);
                if (!hasSaAnnotation && (!data.TryGetValue("token", out var tokBytes) || tokBytes.Length == 0))
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "SA_TOKEN_REQUIRED",
                        "kubernetes.io/service-account-token Secret requires 'token' or 'kubernetes.io/service-account.name' annotation.");
                }
                break;
            }
            case "bootstrap.kubernetes.io/token":
            {
                if (!data.TryGetValue("token-id", out var idBytes) ||
                    !BootstrapTokenIdRegex().IsMatch(Encoding.UTF8.GetString(idBytes)))
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_BOOTSTRAP_TOKEN_ID",
                        "bootstrap.kubernetes.io/token Secret requires 'token-id' matching ^[a-z0-9]{6}$.");
                }
                if (!data.TryGetValue("token-secret", out var secBytes) ||
                    !BootstrapTokenSecretRegex().IsMatch(Encoding.UTF8.GetString(secBytes)))
                {
                    throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_BOOTSTRAP_TOKEN_SECRET",
                        "bootstrap.kubernetes.io/token Secret requires 'token-secret' matching ^[a-z0-9]{16}$.");
                }
                if (data.TryGetValue("expiration", out var expBytes) && expBytes.Length > 0)
                {
                    var expStr = Encoding.UTF8.GetString(expBytes);
                    if (!DateTimeOffset.TryParse(expStr, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out _))
                    {
                        throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_BOOTSTRAP_EXPIRATION",
                            "bootstrap.kubernetes.io/token 'expiration' must be a valid RFC3339/ISO-8601 timestamp.");
                    }
                }
                break;
            }
        }
    }

    internal static SecretSummaryDto MapSummary(V1Secret secret)
    {
        var keys = (secret.Data ?? new Dictionary<string, byte[]>())
            .OrderBy(kv => kv.Key, StringComparer.Ordinal)
            .Select(kv => new SecretKeyInfo(kv.Key, kv.Value?.Length ?? 0))
            .ToList();
        var total = keys.Sum(k => (long)k.SizeBytes);

        SecretTlsSummary? tlsSummary = null;
        if (string.Equals(secret.Type, "kubernetes.io/tls", StringComparison.Ordinal) &&
            secret.Data?.TryGetValue("tls.crt", out var crtBytes) == true)
        {
            tlsSummary = TryParseTlsSummary(crtBytes);
        }

        return new SecretSummaryDto(
            secret.Metadata?.Name ?? string.Empty,
            secret.Metadata?.NamespaceProperty ?? string.Empty,
            secret.Type ?? "Opaque",
            keys.Count,
            total,
            secret.Immutable == true,
            keys,
            secret.Metadata?.CreationTimestamp,
            secret.Metadata?.ResourceVersion,
            tlsSummary);
    }

    private static SecretDetailDto MapDetail(V1Secret secret)
    {
        var keys = (secret.Data ?? new Dictionary<string, byte[]>())
            .OrderBy(kv => kv.Key, StringComparer.Ordinal)
            .Select(kv => new SecretKeyInfo(kv.Key, kv.Value?.Length ?? 0))
            .ToList();
        var total = keys.Sum(k => (long)k.SizeBytes);

        SecretTlsSummary? tlsSummary = null;
        if (string.Equals(secret.Type, "kubernetes.io/tls", StringComparison.Ordinal) &&
            secret.Data?.TryGetValue("tls.crt", out var crtBytes) == true)
        {
            tlsSummary = TryParseTlsSummary(crtBytes);
        }

        return new SecretDetailDto(
            secret.Metadata?.Name ?? string.Empty,
            secret.Metadata?.NamespaceProperty ?? string.Empty,
            secret.Type ?? "Opaque",
            secret.Immutable == true,
            keys,
            total,
            tlsSummary,
            secret.Metadata?.Labels is null ? new Dictionary<string, string>() : new Dictionary<string, string>(secret.Metadata.Labels),
            secret.Metadata?.Annotations is null ? new Dictionary<string, string>() : new Dictionary<string, string>(secret.Metadata.Annotations),
            secret.Metadata?.CreationTimestamp,
            secret.Metadata?.ResourceVersion);
    }

    private static IResult InspectTlsAsync(
        TlsInspectRequest request,
        HttpContext httpContext)
    {
        _ = httpContext.GetRequiredVelaUser();
        httpContext.Response.Headers.CacheControl = "no-store, no-cache";
        httpContext.Response.Headers.Pragma = "no-cache";
        return Results.Ok(TlsCertificateInspector.Inspect(request));
    }

    private static async Task<IResult> RenewTlsSecretAsync(
        string ns,
        string name,
        RenewTlsSecretRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        var inspected = TlsCertificateInspector.Inspect(new TlsInspectRequest(
            request.TlsCrt,
            request.TlsKey,
            request.CaCrt,
            request.PfxBase64,
            request.PfxPassword));

        if (!inspected.Valid)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_TLS_CERT",
                inspected.Error ?? "Invalid TLS certificate.");
        }

        if (!inspected.KeyPairMatch)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "TLS_KEY_MISMATCH",
                "TLS private key does not match the leaf certificate.");
        }

        var finalCrt = inspected.ExtractedTlsCrt ?? request.TlsCrt!;
        var finalKey = inspected.ExtractedTlsKey ?? request.TlsKey!;

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        try
        {
            var existing = await client.CoreV1.ReadNamespacedSecretAsync(name, ns, cancellationToken: ct);
            if (existing.Immutable == true)
            {
                throw new VelaException(StatusCodes.Status422UnprocessableEntity, "IMMUTABLE_RESOURCE",
                    $"Secret '{ns}/{name}' is immutable and cannot be renewed.");
            }

            if (!string.IsNullOrWhiteSpace(request.ResourceVersion) &&
                !string.Equals(request.ResourceVersion, existing.Metadata?.ResourceVersion, StringComparison.Ordinal))
            {
                await audit.AppendAsync(new AuditEntryRequest(
                    user.UserId, user.Username, user.K8sGroups, AuditActions.SecretTlsRenew,
                    "Secret", ns, name, new { conflict = true },
                    "error", StatusCodes.Status409Conflict, "ResourceVersion conflict.",
                    httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
                throw new VelaException(StatusCodes.Status409Conflict, "K8S_CONFLICT",
                    "Secret was modified concurrently. Reload before renewing.");
            }

            existing.Data ??= new Dictionary<string, byte[]>(StringComparer.Ordinal);
            existing.Data["tls.crt"] = Encoding.UTF8.GetBytes(finalCrt);
            existing.Data["tls.key"] = Encoding.UTF8.GetBytes(finalKey);
            if (!string.IsNullOrWhiteSpace(request.CaCrt))
            {
                existing.Data["ca.crt"] = Encoding.UTF8.GetBytes(request.CaCrt);
            }

            var totalBytes = existing.Data.Values.Sum(v => (long)(v?.Length ?? 0));
            if (totalBytes > ConfigValidation.MaxTotalBytes)
            {
                throw new VelaException(StatusCodes.Status422UnprocessableEntity, "SECRET_TOO_LARGE",
                    $"Secret total size ({totalBytes} bytes) exceeds 1 MiB limit.");
            }

            var updated = await client.CoreV1.ReplaceNamespacedSecretAsync(existing, name, ns, cancellationToken: ct);

            // Audit ONLY certificate metadata — NEVER private key or PFX password
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.SecretTlsRenew,
                "Secret", ns, name,
                new
                {
                    subject = inspected.Subject,
                    issuer = inspected.Issuer,
                    notAfter = inspected.NotAfter,
                    sans = inspected.SubjectAlternativeNames,
                    chainCount = inspected.ChainCount
                },
                "success", StatusCodes.Status200OK, null,
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

            return Results.Ok(MapDetail(updated));
        }
        catch (HttpOperationException ex)
        {
            var code = (int)(ex.Response?.StatusCode ?? HttpStatusCode.BadGateway);
            await audit.AppendAsync(new AuditEntryRequest(
                user.UserId, user.Username, user.K8sGroups, AuditActions.SecretTlsRenew,
                "Secret", ns, name, new { subject = inspected.Subject },
                code == 403 ? "denied" : "error", code, $"Kubernetes API returned HTTP {code}.",
                httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);
            throw;
        }
    }

    private static SecretTlsSummary? TryParseTlsSummary(byte[] crtBytes)
    {
        try
        {
            using var cert = X509Certificate2.CreateFromPem(Encoding.UTF8.GetString(crtBytes));
            var sans = TlsCertificateInspector.ExtractSanNames(cert);
            var notAfter = cert.NotAfter.ToUniversalTime();
            var daysLeft = (int)Math.Floor((notAfter - DateTimeOffset.UtcNow).TotalDays);
            return new SecretTlsSummary(cert.Subject, cert.NotBefore.ToUniversalTime(), notAfter, daysLeft, sans, cert.Issuer);
        }
        catch
        {
            return null;
        }
    }

    private static (string Value, string EncodingName) DecodeSecretBytes(byte[] raw)
    {
        try
        {
            var utf8 = new UTF8Encoding(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);
            return (utf8.GetString(raw), "utf8");
        }
        catch (DecoderFallbackException)
        {
            return (Convert.ToBase64String(raw), "base64");
        }
    }
}
