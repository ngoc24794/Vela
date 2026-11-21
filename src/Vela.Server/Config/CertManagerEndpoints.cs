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

        V1Ingress? targetIngress = null;
        var addedRuleHosts = new List<string>();
        var preservedRuleHosts = new List<string>();
        if (!string.IsNullOrWhiteSpace(request.AttachIngressName))
        {
            targetIngress = await client.NetworkingV1.ReadNamespacedIngressAsync(
                request.AttachIngressName, ns, cancellationToken: ct);
            (addedRuleHosts, preservedRuleHosts) = PrepareIngressAttachment(targetIngress, request, dnsNames);
        }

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
        if (targetIngress is not null && !string.IsNullOrWhiteSpace(request.AttachIngressName))
        {
            await client.NetworkingV1.ReplaceNamespacedIngressAsync(
                targetIngress, request.AttachIngressName, ns, cancellationToken: ct);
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
                ingressAttached,
                addedRuleHosts,
                preservedRuleHosts
            },
            "success", StatusCodes.Status200OK, null,
            httpContext.Connection.RemoteIpAddress?.ToString(), httpContext.TraceIdentifier), ct);

        var savedEl = JsonSerializer.SerializeToElement(savedObj);
        var dto = ParseCertificateElement(savedEl, new Dictionary<(string Ns, string Dns), string>());
        return Results.Ok(new { certificate = dto, ingressAttached, addedRuleHosts, preservedRuleHosts });
    }

    private static (List<string> AddedRuleHosts, List<string> PreservedRuleHosts) PrepareIngressAttachment(
        V1Ingress ing,
        UpsertCertManagerCertificateRequest request,
        string[] dnsNames)
    {
        // 1. Optimistic concurrency check against live Ingress resourceVersion
        if (!string.IsNullOrWhiteSpace(request.IngressResourceVersion) &&
            !string.Equals(request.IngressResourceVersion, ing.Metadata?.ResourceVersion, StringComparison.Ordinal))
        {
            throw new VelaException(
                StatusCodes.Status409Conflict,
                "K8S_CONFLICT",
                "Ingress was modified concurrently. Reload and review changes before applying.");
        }

        ing.Metadata ??= new V1ObjectMeta();
        ing.Metadata.Annotations ??= new Dictionary<string, string>(StringComparer.Ordinal);
        ing.Spec ??= new V1IngressSpec();
        ing.Spec.Tls ??= new List<V1IngressTLS>();
        ing.Spec.Rules ??= new List<V1IngressRule>();

        var dnsSet = new HashSet<string>(dnsNames, StringComparer.OrdinalIgnoreCase);

        // 2. Check for TLS host conflicts on OTHER spec.tls entries
        var conflicts = new List<(string Host, string SecretName)>();
        foreach (var tls in ing.Spec.Tls)
        {
            if (string.Equals(tls.SecretName, request.SecretName, StringComparison.Ordinal))
            {
                continue;
            }

            var otherSecret = string.IsNullOrWhiteSpace(tls.SecretName) ? "<unnamed>" : tls.SecretName;
            foreach (var host in tls.Hosts ?? [])
            {
                if (dnsSet.Contains(host))
                {
                    conflicts.Add((host, otherSecret));
                }
            }
        }

        if (conflicts.Count > 0 && !request.ReassignConflictingTlsHosts)
        {
            var detail = string.Join(", ", conflicts.Select(c => $"{c.Host} (currently using {c.SecretName})"));
            throw new VelaException(
                StatusCodes.Status409Conflict,
                "INGRESS_TLS_HOST_CONFLICT",
                $"One or more DNS names already belong to another TLS secret on this Ingress: {detail}.");
        }

        // 3. Partition dnsNames against existing spec.rules (additive only; validate backend BEFORE mutating)
        var existingRuleHosts = new HashSet<string>(
            ing.Spec.Rules
                .Select(r => r.Host)
                .Where(h => !string.IsNullOrWhiteSpace(h))!,
            StringComparer.OrdinalIgnoreCase);

        var preservedRuleHosts = new List<string>();
        var missingRuleHosts = new List<string>();
        foreach (var dns in dnsNames)
        {
            if (existingRuleHosts.Contains(dns))
            {
                preservedRuleHosts.Add(dns);
            }
            else
            {
                missingRuleHosts.Add(dns);
            }
        }

        V1ServiceBackendPort? backendPort = null;
        string? backendServiceName = null;
        string? rulePath = null;
        string? rulePathType = null;
        if (request.AddMissingRules && missingRuleHosts.Count > 0)
        {
            if (string.IsNullOrWhiteSpace(request.BackendServiceName) ||
                string.IsNullOrWhiteSpace(request.BackendServicePort))
            {
                throw new VelaException(
                    StatusCodes.Status422UnprocessableEntity,
                    "INVALID_INGRESS_BACKEND",
                    "BackendServiceName and BackendServicePort are required when AddMissingRules is true.");
            }

            backendServiceName = request.BackendServiceName.Trim();
            var portStr = request.BackendServicePort.Trim();
            if (int.TryParse(portStr, NumberStyles.Integer, CultureInfo.InvariantCulture, out var portNum))
            {
                if (portNum is < 1 or > 65535)
                {
                    throw new VelaException(
                        StatusCodes.Status422UnprocessableEntity,
                        "INVALID_INGRESS_BACKEND",
                        $"BackendServicePort '{portStr}' must be between 1 and 65535.");
                }

                backendPort = new V1ServiceBackendPort { Number = portNum };
            }
            else
            {
                backendPort = new V1ServiceBackendPort { Name = portStr };
            }

            rulePath = string.IsNullOrWhiteSpace(request.RulePath) ? "/" : request.RulePath.Trim();
            if (!rulePath.StartsWith('/'))
            {
                throw new VelaException(
                    StatusCodes.Status422UnprocessableEntity,
                    "INVALID_INGRESS_BACKEND",
                    $"RulePath '{rulePath}' must start with '/'.");
            }

            rulePathType = string.IsNullOrWhiteSpace(request.RulePathType) ? "Prefix" : request.RulePathType.Trim();
            if (!string.Equals(rulePathType, "Prefix", StringComparison.Ordinal) &&
                !string.Equals(rulePathType, "Exact", StringComparison.Ordinal) &&
                !string.Equals(rulePathType, "ImplementationSpecific", StringComparison.Ordinal))
            {
                throw new VelaException(
                    StatusCodes.Status422UnprocessableEntity,
                    "INVALID_INGRESS_BACKEND",
                    $"RulePathType '{rulePathType}' must be 'Prefix', 'Exact', or 'ImplementationSpecific'.");
            }
        }

        // All pre-validation passed — now apply safe, non-destructive mutations in memory.
        var annotationKey = string.Equals(request.IssuerKind, "ClusterIssuer", StringComparison.Ordinal)
            ? "cert-manager.io/cluster-issuer"
            : "cert-manager.io/issuer";
        ing.Metadata.Annotations[annotationKey] = request.IssuerName;

        if (conflicts.Count > 0 && request.ReassignConflictingTlsHosts)
        {
            foreach (var tls in ing.Spec.Tls.ToList())
            {
                if (string.Equals(tls.SecretName, request.SecretName, StringComparison.Ordinal))
                {
                    continue;
                }

                if (tls.Hosts is not null)
                {
                    tls.Hosts = tls.Hosts.Where(h => !dnsSet.Contains(h)).ToList();
                }

                if (tls.Hosts is null || tls.Hosts.Count == 0)
                {
                    ing.Spec.Tls.Remove(tls);
                }
            }
        }

        var existingTls = ing.Spec.Tls.FirstOrDefault(t =>
            string.Equals(t.SecretName, request.SecretName, StringComparison.Ordinal));
        if (existingTls is not null)
        {
            var mergedHosts = new List<string>(existingTls.Hosts ?? []);
            var seenHosts = new HashSet<string>(mergedHosts, StringComparer.OrdinalIgnoreCase);
            foreach (var dns in dnsNames)
            {
                if (seenHosts.Add(dns))
                {
                    mergedHosts.Add(dns);
                }
            }

            existingTls.Hosts = mergedHosts;
        }
        else
        {
            ing.Spec.Tls.Add(new V1IngressTLS
            {
                SecretName = request.SecretName,
                Hosts = dnsNames.ToList()
            });
        }

        var addedRuleHosts = new List<string>();
        if (request.AddMissingRules && missingRuleHosts.Count > 0)
        {
            foreach (var host in missingRuleHosts)
            {
                ing.Spec.Rules.Add(new V1IngressRule
                {
                    Host = host,
                    Http = new V1HTTPIngressRuleValue
                    {
                        Paths =
                        [
                            new V1HTTPIngressPath
                            {
                                Path = rulePath!,
                                PathType = rulePathType!,
                                Backend = new V1IngressBackend
                                {
                                    Service = new V1IngressServiceBackend
                                    {
                                        Name = backendServiceName!,
                                        Port = backendPort!
                                    }
                                }
                            }
                        ]
                    }
                });
                addedRuleHosts.Add(host);
            }
        }

        return (addedRuleHosts, preservedRuleHosts);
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
