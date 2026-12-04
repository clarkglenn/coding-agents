// The DbContext: DbSet<T> properties (the DbSet name directly drives the
// table name — no naming convention) plus OnModelCreating, which applies
// every IEntityTypeConfiguration in this
// assembly (Entities.cs) and the one piece of model config that genuinely
// differs by provider — the JSON-extraction computed column (Rule 8 /
// portability.md).
//
// This class is provider-agnostic: SQLite vs SQL Server, pragmas, naming
// convention, and retry policy are all registered in
// ServiceCollectionExtensions.cs, not here. Same class, same migrations
// source-of-truth, either provider — that is the entire point of the skill.

using Microsoft.EntityFrameworkCore;

namespace YourApp.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Coupon> Coupons => Set<Coupon>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<OrderItem> OrderItems => Set<OrderItem>();
    public DbSet<Group> Groups => Set<Group>();
    public DbSet<CustomerProfile> CustomerProfiles => Set<CustomerProfile>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);

        // Rule 8 / portability.md: the only provider-conditional piece of the
        // model. json_extract (SQLite) vs JSON_VALUE (SQL Server) both read
        // the "Body" JSON column configured in CustomerProfileConfiguration.
        // IsSqlite()/IsSqlServer() require both provider packages to be
        // referenced; if dev and prod are separate projects, branch on
        // Database.ProviderName instead.
        var priorityFromBody = Database.IsSqlite()
            ? "json_extract(Body, '$.Priority')"
            : "JSON_VALUE(Body, '$.Priority')";

        modelBuilder.Entity<CustomerProfile>()
            .Property(p => p.Priority)
            .HasComputedColumnSql(priorityFromBody, stored: true);
    }
}
