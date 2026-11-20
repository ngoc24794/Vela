using Vela.Server.Auth;

namespace Vela.Server.Tests;

public sealed class PasswordHasherTests
{
    private readonly Argon2PasswordHasher _hasher = new();

    [Fact]
    public void Hash_And_Verify_Succeeds_For_Valid_Password()
    {
        var hash = _hasher.Hash("CorrectHorseBatteryStaple!");

        Assert.StartsWith("$argon2id$v=19$", hash);
        Assert.True(_hasher.Verify("CorrectHorseBatteryStaple!", hash));
        Assert.False(_hasher.Verify("WrongPassword", hash));
    }

    [Fact]
    public void Hash_Generates_Unique_Salts()
    {
        var hash1 = _hasher.Hash("SamePassword123!");
        var hash2 = _hasher.Hash("SamePassword123!");

        Assert.NotEqual(hash1, hash2);
        Assert.True(_hasher.Verify("SamePassword123!", hash1));
        Assert.True(_hasher.Verify("SamePassword123!", hash2));
    }

    [Fact]
    public void Verify_Rejects_Malformed_Hash()
    {
        Assert.False(_hasher.Verify("anything", "not-a-valid-phc-hash"));
        Assert.False(_hasher.Verify("", "$argon2id$v=19$m=19456,t=2,p=1$abc$def"));
    }
}
