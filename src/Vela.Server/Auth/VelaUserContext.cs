using System.Security.Cryptography;

namespace Vela.Server.Auth;

public sealed record VelaUserContext(
    Guid UserId,
    Guid SessionId,
    string Username,
    string DisplayName,
    string VelaRole,
    bool MustChangePassword,
    string CsrfToken,
    IReadOnlyList<string> K8sGroups)
{
    public string ImpersonatedUser => $"vela:{Username}";

    public IReadOnlyList<string> EffectiveImpersonateGroups
    {
        get
        {
            var list = new List<string>(K8sGroups.Count + 1) { "vela:users" };
            foreach (var g in K8sGroups)
            {
                if (!string.Equals(g, "vela:users", StringComparison.Ordinal))
                {
                    list.Add(g);
                }
            }
            return list;
        }
    }
}

public static class SessionTokenHelper
{
    public const string SessionCookieName = "vela_session";
    public const string CsrfHeaderName = "X-CSRF-TOKEN";

    public static string GenerateToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(32);
        return Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
    }

    public static string HashToken(string rawToken)
    {
        var hash = SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(rawToken));
        return Convert.ToHexStringLower(hash);
    }
}
