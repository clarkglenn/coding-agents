# Behavioral Patterns

Patterns concerned with algorithms and the assignment of responsibilities
between objects.

---

## Chain of Responsibility

Pass a request along a chain of handlers until one handles it.

**When to use**: more than one object may handle a request and the handler
isn't known a priori (middleware, validation pipelines, support escalation).

**When not to**: exactly one known handler — call it directly.

```csharp
abstract class Handler
{
    private Handler? _next;
    public Handler SetNext(Handler handler) { _next = handler; return handler; }
    public virtual string Handle(int request) => _next?.Handle(request) ?? "unhandled";
}

class Level1 : Handler
{
    public override string Handle(int request) => request < 10 ? "L1 handled" : base.Handle(request);
}

class Level2 : Handler
{
    public override string Handle(int request) => request < 100 ? "L2 handled" : base.Handle(request);
}

var l1 = new Level1();
l1.SetNext(new Level2());
Console.WriteLine(l1.Handle(5));   // L1 handled
Console.WriteLine(l1.Handle(50));  // L2 handled
Console.WriteLine(l1.Handle(999)); // unhandled
```

---

## Command

Encapsulate a request as an object, enabling queuing, logging, and undo.

**When to use**: you need undo/redo, transactional ops, scheduling, or to
decouple invoker from receiver.

**When not to**: a simple callback suffices and you don't need undo/metadata.

```csharp
interface ICommand { void Execute(); void Undo(); }

class Light { public bool IsOn { get; set; } }

class TurnOn(Light light) : ICommand
{
    public void Execute() => light.IsOn = true;
    public void Undo() => light.IsOn = false;
}

class Remote
{
    private readonly Stack<ICommand> _history = new();

    public void Submit(ICommand command)
    {
        command.Execute();
        _history.Push(command);
    }

    public void UndoLast()
    {
        if (_history.TryPop(out var command)) command.Undo();
    }
}

var light = new Light();
var remote = new Remote();
remote.Submit(new TurnOn(light)); // light.IsOn == true
remote.UndoLast();                // light.IsOn == false
```

---

## Interpreter

Given a language, define a representation for its grammar and an interpreter
that uses it.

**When to use**: a simple, stable grammar you evaluate often (filters, rules,
arithmetic DSLs).

**When not to**: complex/evolving grammars — use a real parser/AST tool.

```csharp
interface IExpression { int Interpret(IReadOnlyDictionary<string, int> context); }

class Num(int value) : IExpression
{
    public int Interpret(IReadOnlyDictionary<string, int> context) => value;
}

class Var(string name) : IExpression
{
    public int Interpret(IReadOnlyDictionary<string, int> context) =>
        context.GetValueOrDefault(name);
}

class Add(IExpression left, IExpression right) : IExpression
{
    public int Interpret(IReadOnlyDictionary<string, int> context) =>
        left.Interpret(context) + right.Interpret(context);
}

// (x + 5)
IExpression expr = new Add(new Var("x"), new Num(5));
Console.WriteLine(expr.Interpret(new Dictionary<string, int> { ["x"] = 10 })); // 15
```

---

## Iterator

Provide sequential access to elements of an aggregate without exposing its
representation.

**When to use**: custom traversal of a structure, or multiple simultaneous
traversals. In C#, implement `IEnumerable<T>` with `yield return`.

**When not to**: a plain array or `List<T>` with `foreach` already works.

```csharp
class NumberRange(int start, int end) : IEnumerable<int>
{
    public IEnumerator<int> GetEnumerator()
    {
        for (var i = start; i <= end; i++) yield return i;
    }

    System.Collections.IEnumerator System.Collections.IEnumerable.GetEnumerator() => GetEnumerator();
}

foreach (var n in new NumberRange(1, 5)) Console.Write($"{n} "); // 1 2 3 4 5
var doubled = new NumberRange(1, 3).Select(n => n * 2).ToArray(); // [2, 4, 6]
```

---

## Mediator

Define an object that encapsulates how a set of objects interact, reducing
direct coupling.

**When to use**: many-to-many object communication (UI dialogs, chat rooms,
air-traffic control).

**When not to**: few participants — direct references are simpler than a
god-object mediator.

```csharp
class ChatRoom
{
    private readonly List<User> _users = [];

    public void Register(User user) { _users.Add(user); user.Room = this; }

    public void Send(User from, string message)
    {
        foreach (var user in _users)
            if (user != from) user.Receive(from.Name, message);
    }
}

class User(string name)
{
    public string Name => name;
    public ChatRoom? Room { get; set; }

    public void Send(string message) => Room?.Send(this, message);
    public void Receive(string from, string message) => Console.WriteLine($"{Name} <- {from}: {message}");
}

var room = new ChatRoom();
var ada = new User("Ada");
var bob = new User("Bob");
room.Register(ada); room.Register(bob);
ada.Send("hello"); // Bob <- Ada: hello
```

---

## Memento

Capture and externalize an object's internal state so it can be restored
later, without violating encapsulation.

**When to use**: snapshots for undo/checkpoint/rollback.

**When not to**: state is large/expensive to copy frequently — consider diffs
or command-based undo.

```csharp
record EditorMemento(string Content); // immutable snapshot

class Editor
{
    private string _content = "";

    public void Type(string text) => _content += text;
    public string Read() => _content;
    public EditorMemento Save() => new(_content);
    public void Restore(EditorMemento memento) => _content = memento.Content;
}

var editor = new Editor();
editor.Type("Hello");
var checkpoint = editor.Save();
editor.Type(" World");
editor.Restore(checkpoint);
Console.WriteLine(editor.Read()); // Hello
```

---

## Observer

Define a one-to-many dependency so that when one object changes state, all
dependents are notified automatically.

**When to use**: event/notification systems, reactive state. The `event`
keyword covers simple cases; prefer `IObservable<T>`/Rx.NET for composition.

**When not to**: a single known dependent — call it directly.

```csharp
class Subject<T>
{
    private readonly HashSet<Action<T>> _observers = [];

    public IDisposable Subscribe(Action<T> observer)
    {
        _observers.Add(observer);
        return new Unsubscriber(() => _observers.Remove(observer));
    }

    public void Notify(T value)
    {
        foreach (var observer in _observers) observer(value);
    }

    private sealed class Unsubscriber(Action dispose) : IDisposable
    {
        public void Dispose() => dispose();
    }
}

var temperature = new Subject<int>();
using var subscription = temperature.Subscribe(t => Console.WriteLine($"Display: {t}°"));
temperature.Notify(22); // Display: 22°
```

---

## State

Allow an object to alter its behavior when its internal state changes; it
appears to change class.

**When to use**: behavior depends on state and there are many state-dependent
conditionals (workflows, connection lifecycles, parsers).

**When not to**: two states / trivial logic — a boolean or enum is fine.

```csharp
interface ITrafficState
{
    string Color { get; }
    ITrafficState Next();
}

class Red : ITrafficState
{
    public string Color => "RED";
    public ITrafficState Next() => new Green();
}

class Green : ITrafficState
{
    public string Color => "GREEN";
    public ITrafficState Next() => new Yellow();
}

class Yellow : ITrafficState
{
    public string Color => "YELLOW";
    public ITrafficState Next() => new Red();
}

class TrafficLight
{
    private ITrafficState _state = new Red();
    public string Color => _state.Color;
    public void Change() => _state = _state.Next();
}

var light = new TrafficLight();
Console.WriteLine(light.Color); // RED
light.Change();
Console.WriteLine(light.Color); // GREEN
```

---

## Strategy

Define a family of interchangeable algorithms and make them swappable at
runtime.

**When to use**: multiple ways to do one thing chosen at runtime (sorting,
pricing, compression, auth).

**When not to**: one algorithm, or it never changes. In C#, a `Func<>`/local
function is often the whole pattern.

```csharp
using SortStrategy = Func<int[], int[]>;

int[] QuickSort(int[] a) => a.Length <= 1
    ? a
    : [.. QuickSort(a.Skip(1).Where(x => x < a[0]).ToArray()),
       a[0],
       .. QuickSort(a.Skip(1).Where(x => x >= a[0]).ToArray())];

SortStrategy builtinSort = a => a.OrderBy(x => x).ToArray();

class Sorter(SortStrategy strategy)
{
    private SortStrategy _strategy = strategy;
    public void SetStrategy(SortStrategy strategy) => _strategy = strategy;
    public int[] Sort(int[] data) => _strategy(data);
}

var sorter = new Sorter(QuickSort);
Console.WriteLine(string.Join(", ", sorter.Sort([3, 1, 2]))); // 1, 2, 3
sorter.SetStrategy(builtinSort);
```

---

## Template Method

Define the skeleton of an algorithm in a base method, deferring some steps to
subclasses.

**When to use**: several algorithms share structure but differ in specific
steps (data importers, build pipelines).

**When not to**: steps vary wildly — prefer Strategy (composition over
inheritance).

```csharp
abstract class DataMiner
{
    // template method — fixed sequence
    public string Mine(string path)
    {
        var raw = OpenFile(path);
        var data = Parse(raw);
        return $"Analyzed: {data}";
    }

    protected abstract string OpenFile(string path);
    protected abstract string Parse(string raw);
}

class CsvMiner : DataMiner
{
    protected override string OpenFile(string path) => $"csv-bytes({path})";
    protected override string Parse(string raw) => raw.Replace("bytes", "rows");
}

Console.WriteLine(new CsvMiner().Mine("data.csv"));
```

---

## Visitor

Represent an operation to be performed on elements of an object structure,
letting you add operations without modifying the elements.

**When to use**: a stable class hierarchy needs many unrelated operations
added over time (AST passes, document export).

**When not to**: the element hierarchy changes often — every change touches
every visitor. (A `switch` expression over type patterns on a `sealed`
hierarchy is the lighter C# idiom.)

```csharp
interface IShapeVisitor<R>
{
    R VisitCircle(Circle circle);
    R VisitSquare(Square square);
}

interface IShape { R Accept<R>(IShapeVisitor<R> visitor); }

class Circle(double radius) : IShape
{
    public double Radius => radius;
    public R Accept<R>(IShapeVisitor<R> visitor) => visitor.VisitCircle(this);
}

class Square(double side) : IShape
{
    public double Side => side;
    public R Accept<R>(IShapeVisitor<R> visitor) => visitor.VisitSquare(this);
}

class AreaVisitor : IShapeVisitor<double>
{
    public double VisitCircle(Circle circle) => Math.PI * circle.Radius * circle.Radius;
    public double VisitSquare(Square square) => square.Side * square.Side;
}

IShape[] shapes = [new Circle(2), new Square(3)];
var areaVisitor = new AreaVisitor();
Console.WriteLine(string.Join(", ", shapes.Select(s => s.Accept(areaVisitor)))); // 12.566..., 9
```
