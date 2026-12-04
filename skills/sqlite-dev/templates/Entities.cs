// Reference EF Core entity model — demonstrates every sqlite-dev rule and is
// deliberately SQL Server-portable. Copy, rename, delete what you don't need.
// Change a convention only with a comment saying why.
//
// Naming (Rule 1): PascalCase C# names ARE the database identifiers on both
// SQLite and SQL Server — no naming-convention package, nothing translated.
// `CustomerId` is the column `CustomerId`, `IsActive` is `IsActive`,
// `CreatedAt` is `CreatedAt`. DbSet property names (AppDbContext.cs) are
// plural and become table names directly: `Orders` -> table `Orders`.

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace YourApp.Data;

// Rule 1/2 (sqlserver-dba): Id = identity-equivalent surrogate key
// (INTEGER PRIMARY KEY AUTOINCREMENT on SQLite / int IDENTITY(1,1) on SQL Server).
public class Customer
{
    public int Id { get; set; }
    public required string Email { get; set; }
    public required string FullName { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    // Rule 3 (sqlserver-dba): skip navigation, half of the implicit
    // many-to-many with Group -> hidden join table `CustomerGroup`.
    public List<Group> Groups { get; } = [];
}

public class CustomerConfiguration : IEntityTypeConfiguration<Customer>
{
    public void Configure(EntityTypeBuilder<Customer> builder)
    {
        builder.HasIndex(c => c.Email).IsUnique().HasDatabaseName("UX_Customers_Email");
        builder.ToTable(t => t.HasCheckConstraint("CK_Customers_EmailShape", "Email LIKE '%@%'"));
    }
}

public class Coupon
{
    public int Id { get; set; }
    public required string Code { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class CouponConfiguration : IEntityTypeConfiguration<Coupon>
{
    public void Configure(EntityTypeBuilder<Coupon> builder)
    {
        builder.HasIndex(c => c.Code).IsUnique().HasDatabaseName("UX_Coupons_Code");
    }
}

// Rule 6: enum = string + CHECK whose list IS the future SQL Server CHECK.
// Rule 7: timestamps = UTC DateTime, app-set, never CURRENT_TIMESTAMP.
public enum OrderStatus { Pending, Paid, Shipped, Delivered, Cancelled }

public class Order
{
    public int Id { get; set; }

    // Rule 5: FK is NOT NULL by default, ON DELETE explicit.
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;

    // Rule 5 override: a nullable FK MUST carry this comment or it is a defect.
    // nullable-fk: a coupon is genuinely optional; cleared if the coupon is removed.
    public int? CouponId { get; set; }
    public Coupon? Coupon { get; set; }

    public OrderStatus Status { get; set; } = OrderStatus.Pending;

    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }

    public List<OrderItem> Items { get; set; } = [];
}

public class OrderConfiguration : IEntityTypeConfiguration<Order>
{
    public void Configure(EntityTypeBuilder<Order> builder)
    {
        builder.HasOne(o => o.Customer)
            .WithMany()
            .HasForeignKey(o => o.CustomerId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne(o => o.Coupon)
            .WithMany()
            .HasForeignKey(o => o.CouponId)
            .OnDelete(DeleteBehavior.SetNull);

        // HasConversion<string>() stores Enum.ToString() — "Pending", "Paid", ...
        // The CHECK list below must match those exact strings.
        builder.Property(o => o.Status)
            .HasConversion<string>()
            .HasMaxLength(20);

        builder.HasIndex(o => o.CustomerId).HasDatabaseName("IX_Orders_CustomerId");
        builder.HasIndex(o => o.Status).HasDatabaseName("IX_Orders_Status");

        builder.ToTable(t => t.HasCheckConstraint(
            "CK_Orders_Status",
            "Status in ('Pending','Paid','Shipped','Delivered','Cancelled')"));
    }
}

public class Product
{
    public int Id { get; set; }
    public required string Sku { get; set; }
    public required string Name { get; set; }
    // Money is integer minor units, never floating point.
    public long PriceCents { get; set; }
    public bool IsActive { get; set; } = true;
}

public class ProductConfiguration : IEntityTypeConfiguration<Product>
{
    public void Configure(EntityTypeBuilder<Product> builder)
    {
        builder.HasIndex(p => p.Sku).IsUnique().HasDatabaseName("UX_Products_Sku");
        builder.ToTable(t => t.HasCheckConstraint("CK_Products_PriceCents", "PriceCents >= 0"));
    }
}

public class OrderItem
{
    public int Id { get; set; }

    public int OrderId { get; set; }
    public Order Order { get; set; } = null!;

    public int ProductId { get; set; }
    public Product Product { get; set; } = null!;

    public int Quantity { get; set; }
    public long UnitCents { get; set; }

    // Rule 6 (sqlserver-dba): derived value queried/aggregated -> STORED
    // (SQLite) / PERSISTED (SQL Server) computed column. The database sets
    // it; never assign it from the app.
    public long LineCents { get; private set; }
}

public class OrderItemConfiguration : IEntityTypeConfiguration<OrderItem>
{
    public void Configure(EntityTypeBuilder<OrderItem> builder)
    {
        builder.HasOne(oi => oi.Order)
            .WithMany(o => o.Items)
            .HasForeignKey(oi => oi.OrderId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne(oi => oi.Product)
            .WithMany()
            .HasForeignKey(oi => oi.ProductId)
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasIndex(oi => new { oi.OrderId, oi.ProductId })
            .IsUnique()
            .HasDatabaseName("UQ_OrderItems_OrderProduct");
        builder.HasIndex(oi => oi.OrderId).HasDatabaseName("IX_OrderItems_OrderId");

        // `Quantity * UnitCents` is valid SQL on both SQLite (GENERATED ALWAYS
        // AS ... STORED) and SQL Server (AS ... PERSISTED) — no provider branch
        // needed here, unlike the JSON extraction in CustomerProfile below.
        builder.Property(oi => oi.LineCents)
            .HasComputedColumnSql("Quantity * UnitCents", stored: true);

        builder.ToTable(t =>
        {
            t.HasCheckConstraint("CK_OrderItems_Quantity", "Quantity > 0");
            t.HasCheckConstraint("CK_OrderItems_UnitCents", "UnitCents >= 0");
        });
    }
}

// Rule 3 (sqlserver-dba): pure many-to-many -> two skip navigations, no
// join entity class, no DbSet, no Fluent config. EF Core's implicit
// many-to-many convention names the hidden join table `CustomerGroup`,
// with NOT NULL/CASCADE FK columns `CustomersId`/`GroupsId` taken from
// these two collection navigation names, used verbatim.
public class Group
{
    public int Id { get; set; }
    public required string Name { get; set; }
    public List<Customer> Customers { get; } = [];
}

public class GroupConfiguration : IEntityTypeConfiguration<Group>
{
    public void Configure(EntityTypeBuilder<Group> builder)
    {
        builder.HasIndex(g => g.Name).IsUnique().HasDatabaseName("UX_Groups_Name");
    }
}

// Rule 8: JSON document store — relational spine + JSON body, a hot field
// lifted into a STORED computed column and indexed. Ports to SQL Server
// nvarchar(max) (+ JSON_VALUE, or the native `json` type on SQL Server 2025+).
public class ProfileBody
{
    public string? Priority { get; set; } // "Low" | "Normal" | "High"
    public List<string> Tags { get; set; } = [];
}

public class CustomerProfile
{
    public int Id { get; set; }

    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;

    public ProfileBody Body { get; set; } = new();

    // Lifted hot field, computed from Body.Priority — see AppDbContext.cs for
    // the provider-conditional computed-column SQL (portability.md).
    public string? Priority { get; private set; }
}

public class CustomerProfileConfiguration : IEntityTypeConfiguration<CustomerProfile>
{
    public void Configure(EntityTypeBuilder<CustomerProfile> builder)
    {
        builder.HasOne(p => p.Customer)
            .WithOne()
            .HasForeignKey<CustomerProfile>(p => p.CustomerId)
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasIndex(p => p.CustomerId).IsUnique().HasDatabaseName("UX_CustomerProfiles_CustomerId");
        builder.HasIndex(p => p.Priority).HasDatabaseName("IX_CustomerProfiles_Priority");

        // EF Core 8/9+: map the owned type straight to a JSON column — defaults
        // to the property name, "Body".
        builder.OwnsOne(p => p.Body, b => b.ToJson());
    }
}
