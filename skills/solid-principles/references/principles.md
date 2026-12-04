# SOLID Principles — C# Reference

Each section: intent → smell → bad example → refactor → C# notes →
when applying it is over-engineering.

---

## S — Single Responsibility Principle (SRP)

**Intent:** A module should have one reason to change. Group code by the
actor/stakeholder it serves, not by superficial similarity.

**Smell:** A class mixes business rules, persistence, and presentation; a
change to the report format risks breaking save logic; the class name contains
"And" or "Manager".

### Bad

```csharp
class Invoice(List<(string Name, int Cents)> items)
{
    public int Total() => items.Sum(i => i.Cents);

    // Persistence concern
    public void Save()
    {
        var db = new Database("postgres://...");
        db.Execute("INSERT INTO invoices ...", new { Total = Total() });
    }

    // Presentation concern
    public string ToHtml() => $"<h1>Invoice</h1><p>Total: ${Total() / 100.0}</p>";
}
```

Three reasons to change: tax rules, the database, the HTML template.

### Refactor

```csharp
class Invoice(IReadOnlyList<(string Name, int Cents)> items)
{
    public IReadOnlyList<(string Name, int Cents)> Items => items;
    public int Total() => items.Sum(i => i.Cents);
}

class InvoiceRepository(Database db)
{
    public Task SaveAsync(Invoice invoice) =>
        db.ExecuteAsync("INSERT INTO invoices ...", new { Total = invoice.Total() });
}

class InvoiceHtmlRenderer
{
    public string Render(Invoice invoice) => $"<h1>Invoice</h1><p>Total: ${invoice.Total() / 100.0:F2}</p>";
}
```

`Invoice` now only changes when invoice *math* changes.

**C# notes:** SRP applies to namespaces/projects too — a static `Utils`/
`Helpers` class that accumulates unrelated static methods is the same smell.
Split by consumer, even within a single namespace.

**Over-engineering when:** the "responsibilities" always change together, or
splitting produces anemic one-method classes that just forward calls. A small
console app's `Main()` doing three things is fine.

---

## O — Open/Closed Principle (OCP)

**Intent:** Add new behavior by adding code, not by editing existing,
tested code.

**Smell:** Every new variant adds a branch to a growing `switch` that several
methods must each be updated to handle.

### Bad

```csharp
abstract record Shape;
record Circle(double R) : Shape;
record Square(double Side) : Shape;

double Area(Shape s) => s switch
{
    Circle c => Math.PI * c.R * c.R,
    Square sq => sq.Side * sq.Side,
    // adding "Triangle" forces edits here AND in Perimeter(), Draw(), ...
    _ => throw new ArgumentOutOfRangeException(nameof(s)),
};
```

### Refactor (polymorphism)

```csharp
interface IShape { double Area(); }

class Circle(double r) : IShape
{
    public double Area() => Math.PI * r * r;
}

class Square(double side) : IShape
{
    public double Area() => side * side;
}

// Adding Triangle = new class, zero edits to existing code.
double Total(IEnumerable<IShape> shapes) => shapes.Sum(s => s.Area());
```

**C# notes:** The `switch` expression form is *not always* an OCP violation.
If the variant set is genuinely closed — `Shape` is `abstract` and every
subtype is `sealed` and in the same assembly — drop the `_` arm. The compiler
can then flag a missing case with warning CS8509 ("the switch expression does
not handle all possible values") when a new subtype is added:

```csharp
abstract record Shape;
sealed record Circle(double R) : Shape;
sealed record Square(double Side) : Shape;

double Area(Shape s) => s switch
{
    Circle c => Math.PI * c.R * c.R,
    Square sq => sq.Side * sq.Side,
    // no `_` arm: adding a new Shape subtype triggers CS8509 here
};
```

Use polymorphism when variants are open-ended and added by other
assemblies/teams; use the checked `switch` over a `sealed` hierarchy when they
are closed and you *want* central updates.

**Over-engineering when:** you add a strategy interface and a registry for a
two-branch `switch` that has not changed in a year. Wait for the second real
reason to extend.

---

## L — Liskov Substitution Principle (LSP)

**Intent:** Code written against a base type must work unchanged with any
subtype. Subtypes may not strengthen preconditions or weaken postconditions.

**Smell:** A subclass overrides a method to throw `NotSupportedException`,
return a default, or quietly do nothing; callers need type checks before using
a "subtype".

### Bad

```csharp
class Rectangle(double w, double h)
{
    protected double Width = w;
    protected double Height = h;

    public virtual void SetWidth(double w) => Width = w;
    public virtual void SetHeight(double h) => Height = h;
    public double Area() => Width * Height;
}

class Square(double side) : Rectangle(side, side)
{
    public override void SetWidth(double w) { Width = w; Height = w; }   // surprises callers
    public override void SetHeight(double h) { Width = h; Height = h; }
}

void ResizeAndCheck(Rectangle r)
{
    r.SetWidth(4);
    r.SetHeight(5);
    Debug.Assert(r.Area() == 20); // fails for Square
}
```

`Square` is not substitutable for a mutable `Rectangle`.

### Refactor

Drop the false "is-a" inheritance; model the real invariant.

```csharp
interface IShape { double Area(); }

class Rectangle(double w, double h) : IShape
{
    public double Area() => w * h;
}

class Square(double side) : IShape
{
    public double Area() => side * side;
}
```

**C# notes:** The compiler enforces *signature* compatibility for overrides
(`override` vs `new`, parameter/return types) but cannot enforce behavioral
contracts — LSP violations compile fine. Watch for: overrides that throw
`NotSupportedException`, narrowed accepted inputs, and members hidden with
`new` instead of `override` (a base-typed reference won't see a `new` member
at all, which is its own LSP-adjacent trap).

**Over-engineering when:** there is no inheritance/interface-implementation
relationship at all — LSP only governs substitutable hierarchies. Don't invent
base classes to "apply LSP."

---

## I — Interface Segregation Principle (ISP)

**Intent:** No client should depend on members it does not use. Prefer
several small role interfaces over one general-purpose one.

**Smell:** Implementers throw or stub members; a change to an unused member
forces a recompile/redeploy of clients that never call it.

### Bad

```csharp
interface IMachine
{
    void Print(string doc);
    string Scan(string doc);
    void Fax(string doc);
}

class SimplePrinter : IMachine
{
    public void Print(string doc) { /* ok */ }
    public string Scan(string doc) => throw new NotSupportedException(); // LSP+ISP smell
    public void Fax(string doc) => throw new NotSupportedException();
}
```

### Refactor

```csharp
interface IPrinter { void Print(string doc); }
interface IScanner { string Scan(string doc); }
interface IFax { void Fax(string doc); }

class SimplePrinter : IPrinter
{
    public void Print(string doc) { /* ... */ }
}

class AllInOne : IPrinter, IScanner, IFax
{
    public void Print(string doc) { /* ... */ }
    public string Scan(string doc) => "...";
    public void Fax(string doc) { /* ... */ }
}

// Consumers depend only on what they need:
void BatchPrint(IPrinter printer, IEnumerable<string> docs)
{
    foreach (var doc in docs) printer.Print(doc);
}
```

**C# notes:** Interfaces are nominal — `SimplePrinter` must explicitly list
every interface it implements, so a fat `IMachine` forces every implementer to
declare (and stub) members it doesn't have. The narrowest form for a
single-member dependency is a delegate:

```csharp
void BatchPrint(Action<string> print, IEnumerable<string> docs)
{
    foreach (var doc in docs) print(doc);
}

BatchPrint(simplePrinter.Print, documents);
```

**Over-engineering when:** you split a cohesive interface whose members are
always implemented and consumed together. Segregate along *real* client
boundaries, not for symmetry.

---

## D — Dependency Inversion Principle (DIP)

**Intent:** High-level policy should not depend on low-level details. Both
depend on abstractions. The abstraction is owned by the high-level module.

**Smell:** Business logic `new`s a concrete database/HTTP/SDK client; unit
tests need a real DB or network; swapping the vendor means editing core logic.

### Bad

```csharp
class SignupService
{
    private readonly PostgresClient _db = new(Environment.GetEnvironmentVariable("DB_URL")!); // hard-wired detail

    public Task RegisterAsync(string email) => _db.QueryAsync("INSERT INTO users ...", email);
}
```

Untestable without Postgres; vendor lock-in in the policy layer.

### Refactor (constructor injection)

```csharp
// Abstraction owned by the high-level module:
interface IUserStore
{
    Task AddAsync(string email);
}

class SignupService(IUserStore users)
{
    public Task RegisterAsync(string email) => users.AddAsync(email);
}

// Detail depends on the abstraction:
class PostgresUserStore(PostgresClient db) : IUserStore
{
    public Task AddAsync(string email) => db.QueryAsync("INSERT INTO users ...", email);
}

// Composition root wires concretions (only place that knows the vendor):
var service = new SignupService(new PostgresUserStore(new PostgresClient(url)));

// Tests inject a fake:
class FakeUserStore : IUserStore
{
    public Task AddAsync(string email) => Task.CompletedTask;
}

var testService = new SignupService(new FakeUserStore());
```

**C# notes:**
- The abstraction can be a delegate instead of an interface for single-member
  cases: `SignupService(Func<string, Task> addUser)`. Once there's more than
  one member, or you want DI-container registration, a named interface
  communicates intent better.
- Keep the interface defined next to its *consumer* (`SignupService`'s
  namespace/project), not next to the Postgres implementation — that is what
  "inversion" means.
- The built-in `IServiceCollection`/`IServiceProvider` (ASP.NET Core, generic
  host) is usually enough; reach for a third-party DI container only when the
  built-in one genuinely can't express the wiring.

**Over-engineering when:** the dependency is stable, owned by you, and has no
alternate implementation or test seam (e.g. a pure date-math helper). An
interface with exactly one implementation that you'll never fake adds
indirection for nothing.

---

## Quick review checklist

- [ ] Does each class have a single stakeholder/reason to change? (S)
- [ ] Can a new variant be added without editing tested code — or is the
      central `switch` expression intentional and exhaustiveness-checked
      (`sealed` hierarchy, no `_` arm)? (O)
- [ ] Can every subtype stand in for its base without callers checking
      concrete types or hitting surprise throws? (L)
- [ ] Do implementers ever stub/throw members they don't need? (I)
- [ ] Does policy depend on an abstraction it owns, with concretions wired at
      the composition root? (D)
- [ ] Is each abstraction earning its keep (≥2 impls or a real test seam),
      not added on speculation?
