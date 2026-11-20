using System.Text.RegularExpressions;
using Vela.Server.Errors;

namespace Vela.Server.Config;

public static partial class ConfigValidation
{
    public const int MaxTotalBytes = 1024 * 1024; // 1 MiB Kubernetes object limit

    [GeneratedRegex("^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$", RegexOptions.Compiled)]
    private static partial Regex DnsSubdomainRegex();

    [GeneratedRegex("^[-._a-zA-Z0-9]+$", RegexOptions.Compiled)]
    private static partial Regex ConfigKeyRegex();

    public static void ValidateResourceName(string? name, string kind)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 253 || !DnsSubdomainRegex().IsMatch(name))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_RESOURCE_NAME",
                $"{kind} name '{name}' must be a valid DNS subdomain (lowercase alphanumeric, '-' or '.').");
        }
    }

    public static void ValidateKeyName(string key)
    {
        if (string.IsNullOrWhiteSpace(key) || key.Length > 253 || !ConfigKeyRegex().IsMatch(key))
        {
            throw new VelaException(StatusCodes.Status422UnprocessableEntity, "INVALID_KEY_NAME",
                $"Key '{key}' must match [-._a-zA-Z0-9]+ and be <= 253 characters.");
        }
    }
}

public sealed record ConfigMapSummaryDto(
    string Name,
    string Namespace,
    int KeyCount,
    long TotalSizeBytes,
    bool Immutable,
    DateTimeOffset? CreatedAt,
    string? ResourceVersion);

public sealed record ConfigMapDetailDto(
    string Name,
    string Namespace,
    IReadOnlyDictionary<string, string> Data,
    IReadOnlyDictionary<string, string> BinaryData,
    IReadOnlyDictionary<string, int> KeySizes,
    long TotalSizeBytes,
    bool Immutable,
    IReadOnlyDictionary<string, string> Labels,
    IReadOnlyDictionary<string, string> Annotations,
    DateTimeOffset? CreatedAt,
    string? ResourceVersion);

public sealed record UpsertConfigMapRequest(
    string? Name = null,
    Dictionary<string, string>? Data = null,
    Dictionary<string, string>? BinaryData = null,
    bool Immutable = false,
    string? ResourceVersion = null);

public sealed record SecretKeyInfo(string Name, int SizeBytes);

public sealed record SecretTlsSummary(
    string Subject,
    DateTimeOffset NotBefore,
    DateTimeOffset NotAfter,
    IReadOnlyList<string> SubjectAlternativeNames);

public sealed record SecretSummaryDto(
    string Name,
    string Namespace,
    string Type,
    int KeyCount,
    long TotalSizeBytes,
    bool Immutable,
    IReadOnlyList<SecretKeyInfo> Keys,
    DateTimeOffset? CreatedAt,
    string? ResourceVersion);

public sealed record SecretDetailDto(
    string Name,
    string Namespace,
    string Type,
    bool Immutable,
    IReadOnlyList<SecretKeyInfo> Keys,
    long TotalSizeBytes,
    SecretTlsSummary? TlsSummary,
    IReadOnlyDictionary<string, string> Labels,
    IReadOnlyDictionary<string, string> Annotations,
    DateTimeOffset? CreatedAt,
    string? ResourceVersion);

public sealed record RevealSecretRequest(string Key);

public sealed record RevealSecretResponse(
    string Name,
    string Namespace,
    string Key,
    string Value,
    string Encoding);

public sealed record DockerRegistryAuthInput(
    string Server,
    string Username,
    string Password,
    string? Email = null);

public sealed record UpsertSecretRequest(
    string? Name = null,
    string Type = "Opaque",
    Dictionary<string, string>? Fields = null,
    bool ValuesAreBase64 = false,
    DockerRegistryAuthInput? DockerRegistry = null,
    bool Immutable = false,
    string? ResourceVersion = null);

public sealed record DeleteSecretRequest(string ConfirmName);
