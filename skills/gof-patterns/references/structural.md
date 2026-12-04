# Structural Patterns

Patterns concerned with how classes and objects are composed to form larger
structures.

---

## Adapter

Convert the interface of a class into another interface clients expect.

**When to use**: you must integrate an existing/third-party class whose
interface doesn't match what your code needs.

**When not to**: you own both sides — just change the interface.

```csharp
interface IPaymentProcessor { string Pay(int amountCents); }

// Incompatible third-party SDK:
class LegacyStripe
{
    public string MakeCharge(decimal dollars) => $"Charged ${dollars} via Stripe";
}

class StripeAdapter(LegacyStripe legacy) : IPaymentProcessor
{
    public string Pay(int amountCents) => legacy.MakeCharge(amountCents / 100m);
}

IPaymentProcessor processor = new StripeAdapter(new LegacyStripe());
Console.WriteLine(processor.Pay(2599)); // Charged $25.99 via Stripe
```

---

## Bridge

Decouple an abstraction from its implementation so the two can vary
independently.

**When to use**: a class has two orthogonal dimensions that would otherwise
explode into a class-per-combination matrix (e.g. *shape* × *renderer*).

**When not to**: only one dimension ever varies.

```csharp
interface IRenderer { string DrawCircle(double radius); }

class SvgRenderer : IRenderer
{
    public string DrawCircle(double radius) => $"<circle r=\"{radius}\" />";
}

class CanvasRenderer : IRenderer
{
    public string DrawCircle(double radius) => $"ctx.arc(0,0,{radius})";
}

abstract class Shape(IRenderer renderer)
{
    protected IRenderer Renderer { get; } = renderer;
    public abstract string Draw();
}

class Circle(IRenderer renderer, double radius) : Shape(renderer)
{
    public override string Draw() => Renderer.DrawCircle(radius);
}

Console.WriteLine(new Circle(new SvgRenderer(), 5).Draw());    // <circle r="5" />
Console.WriteLine(new Circle(new CanvasRenderer(), 5).Draw()); // ctx.arc(0,0,5)
```

---

## Composite

Compose objects into tree structures and treat individual objects and
compositions uniformly.

**When to use**: a part-whole hierarchy where clients should ignore the
difference between leaves and containers (file systems, UI trees).

**When not to**: the structure is flat, or leaf/container behavior diverges
sharply.

```csharp
interface IFileSystemNode { long Size(); }

class FileLeaf(long bytes) : IFileSystemNode
{
    public long Size() => bytes;
}

class Folder : IFileSystemNode
{
    private readonly List<IFileSystemNode> _children = [];

    public Folder Add(IFileSystemNode node) { _children.Add(node); return this; }

    public long Size() => _children.Sum(c => c.Size());
}

var root = new Folder()
    .Add(new FileLeaf(100))
    .Add(new Folder().Add(new FileLeaf(50)).Add(new FileLeaf(25)));

Console.WriteLine(root.Size()); // 175
```

---

## Decorator

Attach additional responsibilities to an object dynamically by wrapping it.

**When to use**: you need to add/combine behaviors at runtime without a
combinatorial subclass explosion (streams, middleware, I/O).

**When not to**: behaviors are fixed at compile time — subclass or compose
directly. (Distinct from C# attributes, which are compile-time metadata, not
the GoF Decorator's runtime composition.)

```csharp
interface ICoffee { decimal Cost(); string Description(); }

class Espresso : ICoffee
{
    public decimal Cost() => 2.0m;
    public string Description() => "Espresso";
}

abstract class CoffeeDecorator(ICoffee inner) : ICoffee
{
    protected ICoffee Inner { get; } = inner;
    public abstract decimal Cost();
    public abstract string Description();
}

class Milk(ICoffee inner) : CoffeeDecorator(inner)
{
    public override decimal Cost() => Inner.Cost() + 0.5m;
    public override string Description() => $"{Inner.Description()} + Milk";
}

class Sugar(ICoffee inner) : CoffeeDecorator(inner)
{
    public override decimal Cost() => Inner.Cost() + 0.2m;
    public override string Description() => $"{Inner.Description()} + Sugar";
}

ICoffee order = new Sugar(new Milk(new Espresso()));
Console.WriteLine($"{order.Description()} {order.Cost()}"); // Espresso + Milk + Sugar 2.7
```

---

## Facade

Provide a unified, higher-level interface to a set of interfaces in a
subsystem.

**When to use**: you want a simple entry point over a complex subsystem and to
shield callers from its moving parts.

**When not to**: callers genuinely need fine-grained subsystem access.

```csharp
class Cpu { public void Freeze() { } public void Jump(int position) { } public void Execute() { } }
class Memory { public void Load(int position, string data) { } }
class HardDrive { public string Read(int lba) => "boot-data"; }

class ComputerFacade
{
    private readonly Cpu _cpu = new();
    private readonly Memory _ram = new();
    private readonly HardDrive _hd = new();

    public string Start()
    {
        _cpu.Freeze();
        _ram.Load(0, _hd.Read(0));
        _cpu.Jump(0);
        _cpu.Execute();
        return "Booted";
    }
}

Console.WriteLine(new ComputerFacade().Start());
```

---

## Flyweight

Share fine-grained objects to support large numbers of them efficiently by
separating intrinsic (shared) from extrinsic (context) state.

**When to use**: huge counts of similar objects blow memory (glyphs, tiles,
particles) and most state is shareable.

**When not to**: objects are few or mostly unique — the indirection costs more
than it saves.

```csharp
record TreeType(string Name, string Texture) // intrinsic, shared
{
    public string Draw(int x, int y) => $"{Name}@({x},{y})";
}

static class TreeFactory
{
    private static readonly Dictionary<string, TreeType> Pool = new();

    public static TreeType Get(string name, string texture)
    {
        var key = $"{name}:{texture}";
        if (!Pool.TryGetValue(key, out var type))
            Pool[key] = type = new TreeType(name, texture);
        return type;
    }
}

record PlantedTree(TreeType Type, int X, int Y); // extrinsic state

var forest = Enumerable.Range(0, 1000)
    .Select(i => new PlantedTree(TreeFactory.Get("Oak", "oak.png"), i, i))
    .ToArray(); // 1 TreeType shared across 1000 trees
```

---

## Proxy

Provide a surrogate for another object to control access to it (lazy, remote,
protective, caching).

**When to use**: you need lazy initialization, access control, caching, or
logging around an expensive/remote object.

**When not to**: no access concern exists — call the object directly.

```csharp
interface IImage { string Display(); }

class RealImage : IImage
{
    private readonly string _file;
    public RealImage(string file) { _file = file; /* expensive load */ }
    public string Display() => $"Showing {_file}";
}

class LazyImageProxy(string file) : IImage
{
    private RealImage? _real;
    public string Display() => (_real ??= new RealImage(file)).Display();
}

IImage image = new LazyImageProxy("photo.jpg"); // not loaded yet
Console.WriteLine(image.Display());             // loaded now
```
