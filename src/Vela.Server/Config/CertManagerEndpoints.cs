using System.Globalization;
using System.Net;
using System.Text.Json;
using k8s;
using k8s.Autorest;
using k8s.Models;
using Vela.Server.Audit;
using Vela.Server.Auth;
using Vela.Server.Errors;
using Vela.Server.Kubernetes;

namespace Vela.Server.Config;

public static class CertManagerEndpoints
{
    private const string CertManagerGroup = "cert-manager.io";
    private const string AcmeGroup = "acme.cert-manager.io";
    private const string V1 = "v1";

    public static IEndpointRouteBuilder MapCertManagerEndpoints(this IEndpointRouteBuilder endpoints)
    {
        var cm = endpoints.MapGroup("/api/v1/cert-manager").WithTags("CertManager");
        cm.MapGet("/status", GetStatusAsync);
        cm.MapGet("/certificates", ListCertificatesAsync);

        endpoints.MapPost("/api/v1/namespaces/{ns}/cert-manager/certificates", UpsertCertificateAsync)
            .WithTags("CertManager");

        return endpoints;
    }

    private static async Task<IResult> GetStatusAsync(
        string? @namespace,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        var installed = true;
        var clusterIssuers = new List<CertManagerIssuerDto>();
        try
        {
            var rawCluster = await client.CustomObjects.ListClusterCustomObjectAsync(
                CertManagerGroup, V1, "clusterissuers", cancellationToken: ct);
            clusterIssuers.AddRange(ParseIssuers(rawCluster, "ClusterIssuer"));
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.NotFound)
        {
            return Results.Ok(new CertManagerStatusResponse(false, [], []));
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.Forbidden)
        {
            // Non-admin user may lack cluster-wide clusterissuers RBAC; still check namespaced issuers.
        }

        var issuers = new List<CertManagerIssuerDto>();
        if (!string.IsNullOrWhiteSpace(@namespace) &&
            !string.Equals(@namespace, "ALL", StringComparison.OrdinalIgnoreCase))
        {
            try
            {
                var rawNs = await client.CustomObjects.ListNamespacedCustomObjectAsync(
                    CertManagerGroup, V1, @namespace, "issuers", cancellationToken: ct);
                issuers.AddRange(ParseIssuers(rawNs, "Issuer"));
            }
            catch (HttpOperationException ex) when (ex.Response?.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden)
            {
                // Ignore if namespaced issuers are absent or forbidden.
            }
        }

        return Results.Ok(new CertManagerStatusResponse(installed, clusterIssuers, issuers));
    }

    private static async Task<IResult> ListCertificatesAsync(
        string? @namespace,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        CancellationToken ct)
    {
        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        object rawCerts;
        try
        {
            if (!string.IsNullOrWhiteSpace(@namespace) &&
                !string.Equals(@namespace, "ALL", StringComparison.OrdinalIgnoreCase))
            {
                rawCerts = await client.CustomObjects.ListNamespacedCustomObjectAsync(
                    CertManagerGroup, V1, @namespace, "certificates", cancellationToken: ct);
            }
            else
            {
                rawCerts = await client.CustomObjects.ListClusterCustomObjectAsync(
                    CertManagerGroup, V1, "certificates", cancellationToken: ct);
            }
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.NotFound)
        {
            return Results.Ok(new { installed = false, items = Array.Empty<CertManagerCertificateDto>() });
        }

        var challengeErrors = await TryLoadChallengeErrorsAsync(client, @namespace, ct);
        var items = ParseCertificates(rawCerts, challengeErrors);
        return Results.Ok(new { installed = true, items });
    }

    private static async Task<IResult> UpsertCertificateAsync(
        string ns,
        UpsertCertManagerCertificateRequest request,
        HttpContext httpContext,
        IKubernetesClientFactory k8sFactory,
        IAuditService audit,
        CancellationToken ct)
    {
        ConfigValidation.ValidateResourceName(request.Name, "Certificate");
        ConfigValidation.ValidateResourceName(request.SecretName, "Secret");

        if (string.IsNullOrWhiteSpace(request.IssuerName))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "ISSUER_REQUIRED",
                "Issuer name is required.");
        }

        if (!string.Equals(request.IssuerKind, "ClusterIssuer", StringComparison.Ordinal) &&
            !string.Equals(request.IssuerKind, "Issuer", StringComparison.Ordinal))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_ISSUER_KIND",
                "IssuerKind must be 'ClusterIssuer' or 'Issuer'.");
        }

        var dnsNames = (request.DnsNames ?? [])
            .Select(d => d.Trim())
            .Where(d => !string.IsNullOrWhiteSpace(d))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

        if (dnsNames.Length == 0)
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "DNS_NAMES_REQUIRED",
                "At least one DNS name is required.");
        }

        var user = httpContext.GetRequiredVelaUser();
        using var client = k8sFactory.CreateForUser(user);

        string? existingRv = null;
        try
        {
            var existingObj = await client.CustomObjects.GetNamespacedCustomObjectAsync(
                CertManagerGroup, V1, ns, "certificates", request.Name, cancellationToken: ct);
            var existingEl = JsonSerializer.SerializeToElement(existingObj);
            if (existingEl.TryGetProperty("metadata", out var meta) &&
                meta.TryGetProperty("resourceVersion", out var rvEl))
            {
                existingRv = rvEl.GetString();
            }
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode == HttpStatusCode.NotFound)
        {
            // New certificate
        }

        var metadata = new Dictionary<string, object?>
        {
            ["name"] = request.Name,
            ["namespace"] = ns
        };
        if (!string.IsNullOrEmpty(existingRv))
        {
            metadata["resourceVersion"] = existingRv;
        }

        var body = new Dictionary<string, object?>
        {
            ["apiVersion"] = $"{CertManagerGroup}/{V1}",
            ["kind"] = "Certificate",
            ["metadata"] = metadata,
            ["spec"] = new
            {
                secretName = request.SecretName,
                dnsNames,
                issuerRef = new
                {
                    name = request.IssuerName,
                    kind = request.IssuerKind,
                    group = CertManagerGroup
                }
            }
        };

        object savedObj = existingRv is null
            ? await client.CustomObjects.CreateNamespacedCustomObjectAsync(
                body, CertManagerGroup, V1, ns, "certificates", cancellationToken: ct)
            : await client.CustomObjects.ReplaceNamespacedCustomObjectAsync(
                body, CertManagerGroup, V1, ns, "certificates", request.Name, cancellationToken: ct);

        var ingressAttached = false;
        if (!string.IsNullOrWhiteSpace(request.AttachIngressName))
        {
            var ing = await client.NetworkingV1.ReadNamespacedIngressAsync(
                request.AttachIngressName, ns, cancellationToken: ct);
            ing.Metadata ??= new V1ObjectMeta();
            ing.Metadata.Annotations ??= new Dictionary<string, string>(StringComparer.Ordinal);
            var annotationKey = string.Equals(request.IssuerKind, "ClusterIssuer", StringComparison.Ordinal)
                ? "cert-manager.io/cluster-issuer"
                : "cert-manager.io/issuer";
            ing.Metadata.Annotations[annotationKey] = request.IssuerName;

            ing.Spec ??= new V1IngressSpec();
            ing.Spec.Tls ??= new List<V1IngressTLS>();
            var existingTls = ing.Spec.Tls.FirstOrDefault(t =>
                string.Equals(t.SecretName, request.SecretName, StringComparison.Ordinal));
            if (existingTls is not null)
            {
                existingTls.Hosts = dnsNames.ToList();
            }
            else
            {
                ing.Spec.Tls.Add(new V1IngressTLS
                {
                    SecretName = request.SecretName,
                    Hosts = dnsNames.ToList()
                });
            }

            await client.NetworkingV1.ReplaceNamespacedIngressAsync(
                ing, request.AttachIngressName, ns, cancellationToken: ct);
            ingressAttached = true;
        }

        await audit.AppendAsync(new AuditEntryRequest(
            user.UserId, user.Username, user.K8sGroups, AuditActions.CertManagerCertificateUpsert,
            "Certificate", ns, request.Name,
            new
            {
                secretName = request.SecretName,
                issuerName = request.IssuerName,
                issuerKind = request.IssuerKind,
                dnsNames,
                attachIngressName = request.AttachIngressName,
                ingressAttached
            },
            "success", StatusCodes.Status200OK, null,
            httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        var savedEl = JsonSerializer.SerializeToElement(savedObj);
        var dto = ParseCertificateElement(savedEl, new Dictionary<(string Ns, string Dns), string>());
        return Results.Ok(new { certificate = dto, ingressAttached });
    }

    private static async Task<Dictionary<(string Ns, string Dns), string>> TryLoadChallengeErrorsAsync(
        IKubernetes client,
        string? @namespace,
        CancellationToken ct)
    {
        var errors = new Dictionary<(string Ns, string Dns), string>();
        try
        {
            var raw = !string.IsNullOrWhiteSpace(@namespace) &&
                      !string.Equals(@namespace, "ALL", StringComparison.OrdinalIgnoreCase)
                ? await client.CustomObjects.ListNamespacedCustomObjectAsync(
                    AcmeGroup, V1, @namespace, "challenges", cancellationToken: ct)
                : await client.CustomObjects.ListClusterCustomObjectAsync(
                    AcmeGroup, V1, "challenges", cancellationToken: ct);

            var root = JsonSerializer.SerializeToElement(raw);
            if (!root.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
            {
                return errors;
            }

            foreach (var item in items.EnumerateArray())
            {
                var ns = item.TryGetProperty("metadata", out var meta) && meta.TryGetProperty("namespace", out var nsEl)
                    ? nsEl.GetString() ?? string.Empty
                    : string.Empty;
                var dns = item.TryGetProperty("spec", out var spec) && spec.TryGetProperty("dnsName", out var dnsEl)
                    ? dnsEl.GetString() ?? string.Empty
                    : string.Empty;

                if (string.IsNullOrEmpty(dns) || !item.TryGetProperty("status", out var status))
                {
                    continue;
                }

                var state = status.TryGetProperty("state", out var stateEl) ? stateEl.GetString() : null;
                var reason = status.TryGetProperty("reason", out var reasonEl) ? reasonEl.GetString() : null;
                if (!string.Equals(state, "valid", StringComparison.OrdinalIgnoreCase) &&
                    !string.IsNullOrWhiteSpace(reason))
                {
                    errors[(ns, dns.ToLowerInvariant())] = reason;
                }
            }
        }
        catch (HttpOperationException ex) when (ex.Response?.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden)
        {
            // Challenges CRD absent or user lacks RBAC — best effort only.
        }
        return errors;
    }

    private static List<CertManagerIssuerDto> ParseIssuers(object raw, string kind)
    {
        var result = new List<CertManagerIssuerDto>();
        var root = JsonSerializer.SerializeToElement(raw);
        if (!root.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
        {
            return result;
        }

        foreach (var item in items.EnumerateArray())
        {
            var meta = item.TryGetProperty("metadata", out var m) ? m : default;
            var name = meta.ValueKind == JsonValueKind.Object && meta.TryGetProperty("name", out var n)
                ? n.GetString() ?? string.Empty
                : string.Empty;
            var ns = meta.ValueKind == JsonValueKind.Object && meta.TryGetProperty("namespace", out var nsEl)
                ? nsEl.GetString()
                : null;

            var (ready, _, message) = ReadConditions(item);
            result.Add(new CertManagerIssuerDto(name, ns, kind, ready, message));
        }

        return result;
    }

    private static List<CertManagerCertificateDto> ParseCertificates(
        object raw,
        Dictionary<(string Ns, string Dns), string> challengeErrors)
    {
        var result = new List<CertManagerCertificateDto>();
        var root = JsonSerializer.SerializeToElement(raw);
        if (!root.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
        {
            return result;
        }

        foreach (var item in items.EnumerateArray())
        {
            result.Add(ParseCertificateElement(item, challengeErrors));
        }
        return result;
    }

    private static CertManagerCertificateDto ParseCertificateElement(
        JsonElement item,
        Dictionary<(string Ns, string Dns), string> challengeErrors)
    {
        var meta = item.TryGetProperty("metadata", out var m) ? m : default;
        var name = meta.ValueKind == JsonValueKind.Object && meta.TryGetProperty("name", out var n)
            ? n.GetString() ?? string.Empty
            : string.Empty;
        var ns = meta.ValueKind == JsonValueKind.Object && meta.TryGetProperty("namespace", out var nsEl)
            ? nsEl.GetString() ?? string.Empty
            : string.Empty;

        var spec = item.TryGetProperty("spec", out var s) ? s : default;
        var secretName = spec.ValueKind == JsonValueKind.Object && spec.TryGetProperty("secretName", out var sn)
            ? sn.GetString() ?? string.Empty
            : string.Empty;
        var issuerName = string.Empty;
        var issuerKind = "ClusterIssuer";
        if (spec.ValueKind == JsonValueKind.Object && spec.TryGetProperty("issuerRef", out var ir))
        {
            issuerName = ir.TryGetProperty("name", out var irn) ? irn.GetString() ?? string.Empty : string.Empty;
            issuerKind = ir.TryGetProperty("kind", out var irk) ? irk.GetString() ?? "ClusterIssuer" : "ClusterIssuer";
        }

        var dnsNames = new List<string>();
        if (spec.ValueKind == JsonValueKind.Object &&
            spec.TryGetProperty("dnsNames", out var dn) &&
            dn.ValueKind == JsonValueKind.Array)
        {
            foreach (var d in dn.EnumerateArray())
            {
                var val = d.GetString();
                if (!string.IsNullOrWhiteSpace(val))
                {
                    dnsNames.Add(val);
                }
            }
        }

        var (ready, issuing, message) = ReadConditions(item);
        DateTimeOffset? notAfter = null;
        DateTimeOffset? renewalTime = null;
        if (item.TryGetProperty("status", out var status) && status.ValueKind == JsonValueKind.Object)
        {
            if (status.TryGetProperty("notAfter", out var na) &&
                DateTimeOffset.TryParse(na.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var naParsed))
            {
                notAfter = naParsed;
            }
            if (status.TryGetProperty("renewalTime", out var rt) &&
                DateTimeOffset.TryParse(rt.GetString(), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var rtParsed))
            {
                renewalTime = rtParsed;
            }
        }

        string? challengeError = null;
        foreach (var dns in dnsNames)
        {
            if (challengeErrors.TryGetValue((ns, dns.ToLowerInvariant()), out var err))
            {
                challengeError = err;
                break;
            }
        }

        return new CertManagerCertificateDto(
            name, ns, secretName, issuerName, issuerKind, dnsNames,
            ready, issuing, message, notAfter, renewalTime, challengeError);
    }

    private static (bool Ready, bool Issuing, string? Message) ReadConditions(JsonElement item)
    {
        var ready = false;
        var issuing = false;
        string? message = null;

        if (!item.TryGetProperty("status", out var status) ||
            status.ValueKind != JsonValueKind.Object ||
            !status.TryGetProperty("conditions", out var conds) ||
            conds.ValueKind != JsonValueKind.Array)
        {
            return (ready, issuing, message);
        }

        foreach (var cond in conds.EnumerateArray())
        {
            var type = cond.TryGetProperty("type", out var t) ? t.GetString() : null;
            var condStatus = cond.TryGetProperty("status", out var cs) ? cs.GetString() : null;
            var msg = cond.TryGetProperty("message", out var cm) ? cm.GetString() : null;

            if (string.Equals(type, "Ready", StringComparison.Ordinal))
            {
                ready = string.Equals(condStatus, "True", StringComparison.OrdinalIgnoreCase);
                if (!string.IsNullOrWhiteSpace(msg))
                {
                    message = msg;
                }
            }
            else if (string.Equals(type, "Issuing", StringComparison.Ordinal))
            {
                issuing = string.Equals(condStatus, "True", StringComparison.OrdinalIgnoreCase);
                if (issuing && string.IsNullOrWhiteSpace(message) && !string.IsNullOrWhiteSpace(msg))
                {
                    message = msg;
                }
            }
        }

        return (ready, issuing, message);
    }
}
