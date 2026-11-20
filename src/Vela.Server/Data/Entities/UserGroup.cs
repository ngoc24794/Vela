namespace Vela.Server.Data.Entities;

public sealed class UserGroup
{
    public Guid UserId { get; set; }
    public Guid GroupId { get; set; }
    public DateTimeOffset AssignedAt { get; set; } = DateTimeOffset.UtcNow;

    public User User { get; set; } = null!;
    public Group Group { get; set; } = null!;
}
