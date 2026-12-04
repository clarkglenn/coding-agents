# Creational Patterns

Patterns that abstract the instantiation process so a system is independent of
how its objects are created, composed, and represented.

---

## Factory Method

Define an interface for creating an object, but let subclasses decide which
class to instantiate.

**When to use**: a class can't anticipate the class of objects it must create;
you want subclasses to specify the created objects.

**When not to**: there is only one product type — just call the constructor.

```csharp
interface ITransport
{
    string Deliver();
}

class Truck : ITransport
{
    public string Deliver() => "Delivered by land in a box.";
}

class Ship : ITransport
{
    public string Deliver() => "Delivered by sea in a container.";
}

abstract class Logistics
{
    protected abstract ITransport CreateTransport(); // the factory method

    public string PlanDelivery() => CreateTransport().Deliver();
}

class RoadLogistics : Logistics
{
    protected override ITransport CreateTransport() => new Truck();
}

class SeaLogistics : Logistics
{
    protected override ITransport CreateTransport() => new Ship();
}

Logistics logistics = new SeaLogistics();
Console.WriteLine(logistics.PlanDelivery()); // Delivered by sea in a container.
```

---

## Abstract Factory

Provide an interface for creating *families* of related objects without
specifying their concrete classes.

**When to use**: the system must be configured with one of multiple families
of products (e.g. UI themes, cloud providers) and you must enforce that
products from one family are used together.

**When not to**: products rarely change as a set — Abstract Factory adds a lot
of indirection.

```csharp
interface IButton { string Render(); }
interface ICheckbox { string Render(); }

class MacButton : IButton { public string Render() => "[ Mac Button ]"; }
class WinButton : IButton { public string Render() => "[ Win Button ]"; }
class MacCheckbox : ICheckbox { public string Render() => "[x] Mac"; }
class WinCheckbox : ICheckbox { public string Render() => "[x] Win"; }

interface IGuiFactory
{
    IButton CreateButton();
    ICheckbox CreateCheckbox();
}

class MacFactory : IGuiFactory
{
    public IButton CreateButton() => new MacButton();
    public ICheckbox CreateCheckbox() => new MacCheckbox();
}

class WinFactory : IGuiFactory
{
    public IButton CreateButton() => new WinButton();
    public ICheckbox CreateCheckbox() => new WinCheckbox();
}

string BuildUi(IGuiFactory factory) =>
    $"{factory.CreateButton().Render()} {factory.CreateCheckbox().Render()}";

var os = "mac";
IGuiFactory factory = os == "mac" ? new MacFactory() : new WinFactory();
Console.WriteLine(BuildUi(factory));
```

---

## Builder

Separate the construction of a complex object from its representation so the
same construction process can create different representations.

**When to use**: an object has many optional parameters or a multi-step,
order-sensitive assembly; you want immutable results.

**When not to**: the object is simple — an object initializer is clearer.

```csharp
record HttpRequest(
    string Url,
    string Method,
    IReadOnlyDictionary<string, string> Headers,
    string? Body = null);

class HttpRequestBuilder(string url)
{
    private string _method = "GET";
    private readonly Dictionary<string, string> _headers = new();
    private string? _body;

    public HttpRequestBuilder WithMethod(string method) { _method = method; return this; }
    public HttpRequestBuilder WithHeader(string key, string value) { _headers[key] = value; return this; }
    public HttpRequestBuilder WithBody(string body) { _body = body; return this; }

    public HttpRequest Build() => new(url, _method, _headers, _body);
}

var request = new HttpRequestBuilder("https://api.example.com/users")
    .WithMethod("POST")
    .WithHeader("Content-Type", "application/json")
    .WithBody("""{"name":"Ada"}""")
    .Build();
```

---

## Prototype

Create new objects by cloning an existing instance.

**When to use**: instantiation is expensive, or the concrete type should be
chosen at runtime from a registry of pre-built prototypes.

**When not to**: plain immutable data — a `record`'s `with` expression already
gives you this for free.

```csharp
interface IPrototype<T> { T Clone(); }

class Shape(double x, double y, string color) : IPrototype<Shape>
{
    public double X { get; set; } = x;
    public double Y { get; set; } = y;
    public string Color { get; set; } = color;

    public Shape Clone() => new(X, Y, Color); // deep where needed
}

var original = new Shape(10, 20, "red");
var copy = original.Clone();
copy.Color = "blue";
// original.Color is still "red"
```

---

## Singleton

Ensure a class has only one instance and provide a global access point.

**When to use (rarely)**: exactly one coordinating object must exist (a
connection pool, an app-wide cache) and dependency injection isn't available.

**When not to**: most cases — prefer registering the dependency with a
singleton lifetime in your DI container. Classic Singletons hide dependencies
and complicate testing.

```csharp
// Idiomatic outside DI: Lazy<T> gives thread-safe, lazy initialization for free.
sealed class Config
{
    private static readonly Lazy<Config> _instance =
        new(() => new Config(Environment.GetEnvironmentVariable("DOTNET_ENVIRONMENT") ?? "Development"));

    public static Config Instance => _instance.Value;

    public string Environment { get; }

    private Config(string environment) => Environment = environment;
}

Console.WriteLine(Config.Instance.Environment);

// Inside an app with a DI container, prefer:
// services.AddSingleton<IConfig, Config>();
```
