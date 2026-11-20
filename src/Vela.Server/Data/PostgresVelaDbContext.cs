using Microsoft.EntityFrameworkCore;

namespace Vela.Server.Data;

public sealed class PostgresVelaDbContext : VelaDbContext
{
    public PostgresVelaDbContext(DbContextOptions<PostgresVelaDbContext> options) : base(options)
    {
    }
}
