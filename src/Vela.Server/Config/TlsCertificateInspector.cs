using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;

namespace Vela.Server.Config;

public static class TlsCertificateInspector
{
    public static TlsInspectResponse Inspect(TlsInspectRequest request)
    {
        if (!string.IsNullOrWhiteSpace(request.PfxBase64))
        {
            return InspectPfx(request.PfxBase64, request.PfxPassword);
        }

        if (!string.IsNullOrWhiteSpace(request.TlsCrt))
        {
            return InspectPem(request.TlsCrt, request.TlsKey);
        }

        return Invalid("Either 'tlsCrt' or 'pfxBase64' is required.");
    }

    private static TlsInspectResponse InspectPfx(string pfxBase64, string? password)
    {
        byte[] pfxBytes;
        try
        {
            pfxBytes = Convert.FromBase64String(pfxBase64.Trim());
        }
        catch (FormatException)
        {
            return Invalid("Invalid PFX/PKCS#12 base64 encoding.");
        }

        X509Certificate2Collection collection;
        try
        {
            collection = X509CertificateLoader.LoadPkcs12Collection(
                pfxBytes,
                password,
                X509KeyStorageFlags.Exportable);
        }
        catch (CryptographicException ex)
        {
            return Invalid($"Failed to load PFX/PKCS#12 archive: {ex.Message}");
        }

        try
        {
            if (collection.Count == 0)
            {
                return Invalid("PFX/PKCS#12 archive contains no certificates.");
            }

            var leaf = collection.FirstOrDefault(c => c.HasPrivateKey) ?? collection[0];
            var chainBuilder = new StringBuilder();
            // Place leaf certificate first, followed by any intermediate/CA certificates
            chainBuilder.AppendLine(leaf.ExportCertificatePem().TrimEnd());
            foreach (var cert in collection)
            {
                if (!ReferenceEquals(cert, leaf) && cert.Thumbprint != leaf.Thumbprint)
                {
                    chainBuilder.AppendLine(cert.ExportCertificatePem().TrimEnd());
                }
            }

            string? extractedKey = null;
            var keyPairMatch = false;
            if (leaf.HasPrivateKey)
            {
                extractedKey = ExportPrivateKeyPem(leaf);
                keyPairMatch = !string.IsNullOrEmpty(extractedKey);
            }

            return BuildResponse(
                leaf,
                collection.Count,
                keyPairMatch,
                hasKeyInput: true,
                extractedTlsCrt: chainBuilder.ToString().TrimEnd(),
                extractedTlsKey: extractedKey);
        }
        finally
        {
            foreach (var cert in collection)
            {
                cert.Dispose();
            }
        }
    }

    private static TlsInspectResponse InspectPem(string tlsCrt, string? tlsKey)
    {
        var chainCount = CountPemCertificates(tlsCrt);
        X509Certificate2 leaf;
        try
        {
            leaf = X509Certificate2.CreateFromPem(tlsCrt);
        }
        catch (Exception ex)
        {
            return Invalid($"Invalid PEM certificate: {ex.Message}");
        }

        using (leaf)
        {
            var hasKeyInput = !string.IsNullOrWhiteSpace(tlsKey);
            var keyPairMatch = false;
            if (hasKeyInput)
            {
                try
                {
                    using var combined = X509Certificate2.CreateFromPem(tlsCrt, tlsKey!);
                    keyPairMatch = combined.HasPrivateKey;
                }
                catch
                {
                    keyPairMatch = false;
                }
            }

            return BuildResponse(
                leaf,
                Math.Max(1, chainCount),
                keyPairMatch,
                hasKeyInput,
                extractedTlsCrt: null,
                extractedTlsKey: null);
        }
    }

    private static TlsInspectResponse BuildResponse(
        X509Certificate2 leaf,
        int chainCount,
        bool keyPairMatch,
        bool hasKeyInput,
        string? extractedTlsCrt,
        string? extractedTlsKey)
    {
        var notBefore = leaf.NotBefore.ToUniversalTime();
        var notAfter = leaf.NotAfter.ToUniversalTime();
        var daysLeft = (int)Math.Floor((notAfter - DateTimeOffset.UtcNow).TotalDays);
        var sans = ExtractSanNames(leaf);
        var keyAlgo = GetKeyAlgorithm(leaf);

        var warnings = new List<string>();
        if (daysLeft <= 0)
        {
            warnings.Add("Certificate is already expired.");
        }
        else if (daysLeft <= 14)
        {
            warnings.Add($"Certificate expires within {daysLeft} day(s).");
        }

        if (chainCount == 1)
        {
            warnings.Add("Only 1 certificate in PEM (no intermediate chain included).");
        }

        if (hasKeyInput && !keyPairMatch)
        {
            warnings.Add("Private key does not match the leaf certificate.");
        }

        return new TlsInspectResponse(
            Valid: true,
            KeyPairMatch: keyPairMatch,
            KeyAlgorithm: keyAlgo,
            ChainCount: chainCount,
            Subject: leaf.Subject,
            Issuer: leaf.Issuer,
            NotBefore: notBefore,
            NotAfter: notAfter,
            DaysLeft: daysLeft,
            SubjectAlternativeNames: sans,
            Warnings: warnings,
            Error: null,
            ExtractedTlsCrt: extractedTlsCrt,
            ExtractedTlsKey: extractedTlsKey);
    }

    internal static IReadOnlyList<string> ExtractSanNames(X509Certificate2 cert)
    {
        var sans = new List<string>();
        foreach (var ext in cert.Extensions)
        {
            if (ext.Oid?.Value == "2.5.29.17")
            {
                var formatted = ext.Format(false);
                if (string.IsNullOrWhiteSpace(formatted))
                {
                    continue;
                }

                foreach (var part in formatted.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                {
                    var cleaned = StripSanPrefix(part);
                    if (!string.IsNullOrWhiteSpace(cleaned) && !sans.Contains(cleaned, StringComparer.OrdinalIgnoreCase))
                    {
                        sans.Add(cleaned);
                    }
                }
            }
        }
        return sans;
    }

    private static string StripSanPrefix(string entry)
    {
        string[] prefixes = ["DNS Name=", "DNS:", "IP Address=", "IP:"];
        foreach (var prefix in prefixes)
        {
            if (entry.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                return entry[prefix.Length..].Trim();
            }
        }
        return entry.Trim();
    }

    private static string GetKeyAlgorithm(X509Certificate2 cert)
    {
        using var rsa = cert.GetRSAPublicKey();
        if (rsa is not null)
        {
            return $"RSA {rsa.KeySize}";
        }

        using var ecdsa = cert.GetECDsaPublicKey();
        if (ecdsa is not null)
        {
            return $"ECDSA P-{ecdsa.KeySize}";
        }

        using var dsa = cert.GetDSAPublicKey();
        if (dsa is not null)
        {
            return $"DSA {dsa.KeySize}";
        }

        return cert.PublicKey.Oid?.FriendlyName ?? "Unknown";
    }

    private static string? ExportPrivateKeyPem(X509Certificate2 cert)
    {
        using var rsa = cert.GetRSAPrivateKey();
        if (rsa is not null)
        {
            return rsa.ExportPkcs8PrivateKeyPem();
        }

        using var ecdsa = cert.GetECDsaPrivateKey();
        if (ecdsa is not null)
        {
            return ecdsa.ExportPkcs8PrivateKeyPem();
        }

        using var dsa = cert.GetDSAPrivateKey();
        if (dsa is not null)
        {
            return dsa.ExportPkcs8PrivateKeyPem();
        }

        return null;
    }

    private static int CountPemCertificates(string pem)
    {
        const string marker = "-----BEGIN CERTIFICATE-----";
        var count = 0;
        var index = 0;
        while ((index = pem.IndexOf(marker, index, StringComparison.Ordinal)) >= 0)
        {
            count++;
            index += marker.Length;
        }
        return count;
    }

    private static TlsInspectResponse Invalid(string error) => new(
        Valid: false,
        KeyPairMatch: false,
        KeyAlgorithm: null,
        ChainCount: 0,
        Subject: null,
        Issuer: null,
        NotBefore: null,
        NotAfter: null,
        DaysLeft: null,
        SubjectAlternativeNames: [],
        Warnings: [],
        Error: error);
}
