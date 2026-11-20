using Microsoft.EntityFrameworkCore;

namespace Vela.Server.Data;

public sealed class SqlServerVelaDbContext : VelaDbContext
{
    public SqlServerVelaDbContext(DbContextOptions<SqlServerVelaDbContext> options) : base(options)
    {
    }
}
