# Procedures and Functions over Application Code (T-SQL only)

Set-based logic and integrity rules belong next to the data, not scattered
across every service that touches it. A procedure or function is a tested,
versioned, single-source API the database enforces; reimplementing it in
three languages is how the rules drift.

The house rule: **business and integrity logic lives in T-SQL stored
procedures (writes) and functions (pure reads/derivations), invoked by the
application.** No rules stranded in app code, and no CLR procedures/functions
unless a measured case demands them.

## Why the split between procedures and functions

T-SQL **functions cannot have side effects** — they cannot `INSERT`/
`UPDATE`/`DELETE` persisted tables (only table variables/temp tables
internally), cannot call non-deterministic built-ins freely, and cannot use
`TRY/CATCH` the way procedures can. So:

- **Anything that writes is a `PROCEDURE`.** This is not a style choice —
  T-SQL enforces it.
- **Pure derivations reused across many queries are `FUNCTION`s** — prefer
  **inline table-valued functions** (`RETURNS TABLE AS RETURN (...)`), which
  the optimizer can inline into the calling query like a parameterized view.
  Avoid scalar and multi-statement table-valued functions in hot paths (see
  the RBAR warning below).

## House style: a procedure

```sql
CREATE OR ALTER PROCEDURE PlaceOrder
  @CustomerId INT,
  @Items      NVARCHAR(MAX)        -- JSON array: [{"ProductId":1,"Quantity":2}, ...]
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  -----------------------------------------------------------------------
  -- 1. validate the contract; fail specific, with a custom error number
  -----------------------------------------------------------------------
  IF @CustomerId IS NULL
    THROW 50001, 'PlaceOrder: CustomerId is required', 1;

  IF ISJSON(@Items) = 0 OR NOT EXISTS (SELECT 1 FROM OPENJSON(@Items))
    THROW 50002, 'PlaceOrder: at least one item is required', 1;

  IF NOT EXISTS (SELECT 1 FROM Customers WHERE Id = @CustomerId)
    THROW 50003, 'PlaceOrder: customer not found', 1;

  BEGIN TRY
    BEGIN TRAN;

    DECLARE @NewIds TABLE (Id INT);

    INSERT INTO Orders (CustomerId)
    OUTPUT inserted.Id INTO @NewIds
    VALUES (@CustomerId);

    -------------------------------------------------------------------
    -- 2. do the work as a SET, not a WHILE loop of single-row inserts
    -------------------------------------------------------------------
    INSERT INTO OrderItems (OrderId, ProductId, Quantity, UnitCents)
    SELECT (SELECT Id FROM @NewIds), j.ProductId, j.Quantity, p.PriceCents
    FROM   OPENJSON(@Items)
           WITH (ProductId INT '$.ProductId', Quantity INT '$.Quantity') AS j
    JOIN   Products p ON p.Id = j.ProductId;

    COMMIT;

    SELECT Id AS OrderId FROM @NewIds;
  END TRY
  BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK;
    THROW;
  END CATCH
END
```

Rules embodied above:

- **`CREATE OR ALTER`** (SQL Server 2016 SP1+), always. Procedures are
  versioned by migrations; every change is a full redefinition in a
  migration file, reviewed like any DDL. Never edit a procedure in place in
  production.
- **`SET NOCOUNT ON`**, always — suppresses the "N rows affected" messages
  that some client libraries mis-parse as result sets.
- **`SET XACT_ABORT ON`**, always — without it, certain runtime errors leave
  the transaction in an unusable but *open* state instead of rolling back,
  a classic T-SQL footgun.
- **Validate arguments first, `THROW` with a custom error number (50000+,
  the user range) and a specific message.** The procedure defends its own
  contract so every caller, in every language, gets the same enforced rule.
- **`BEGIN TRY` / `BEGIN TRAN` / `COMMIT` / `BEGIN CATCH` → `ROLLBACK` +
  `THROW`.** Re-`THROW` (bare `THROW` inside `CATCH`) preserves the original
  error number, message, and severity for the caller.
- **Set-based body, not `WHILE`/cursor loops.** A cursor doing one
  `INSERT`/`UPDATE` per iteration is the T-SQL equivalent of plpgsql's
  row-loop anti-pattern — and usually slower than the set-based rewrite by
  an order of magnitude.
- **Naming:** `PascalCase VerbNoun`, parameters `@PascalCase` matching column
  names, no `sp_` prefix (see `naming.md`) — so the body never shadows a
  column name.

## What belongs in a procedure

- Multi-row / multi-table operations that must be atomic and consistent
  (`PlaceOrder`, `TransferFunds`, `ArchiveUser`).
- Invariants that must hold regardless of which service writes — pair the
  procedure with a `CHECK`/constraint so the rule holds even if someone
  bypasses the procedure.
- Cascades SQL Server couldn't express declaratively (the "multiple cascade
  paths" case in `keys.md`).

## Functions: pure, reused, and the RBAR trap

Inline table-valued functions are the safe default for reusable read logic —
the optimizer expands them into the calling query:

```sql
CREATE OR ALTER FUNCTION OrdersForCustomer(@CustomerId INT)
RETURNS TABLE
AS RETURN (
  SELECT o.Id, o.Status, o.CreatedAt
  FROM   Orders o
  WHERE  o.CustomerId = @CustomerId
);
```

**Avoid scalar functions and multi-statement table-valued functions in
queries that run per row** — calling a scalar UDF in a `SELECT` over N rows
forces SQL Server into RBAR ("Row By Agonizing Row") execution, defeating
batch-mode processing and any index the optimizer would otherwise use. If
you find yourself reaching for one, it's almost always either an inline
TVF or a join.

A function used inside a `PERSISTED` computed column or an indexed view
**must** be `SCHEMABINDING` and deterministic (`functions.md` +
`generated-columns.md`).

## What does *not* belong in a procedure or function

- Trivial single-row CRUD the app does fine with parameterized SQL via EF
  Core/Dapper. Procedures are for rules and sets, not a wrapper around every
  `INSERT`.
- Orchestration that calls external systems (email, HTTP). The database
  coordinates data; it does not make network calls.
- Presentation/formatting. That is the application's job.

## Constraints are not optional just because a procedure exists

A procedure is the *front door*; constraints are the *walls*. Enforce the
rule both ways: the procedure gives a good error message and does the
set-based work; the `CHECK`/`UNIQUE`/FK guarantees the invariant even if a
migration, a backfill script, or a careless ad-hoc query skips the
procedure.

## When to deviate

- A proven hot path where an inline TVF or a scalar function measurably wins
  and needs no validation: allowed, with a comment stating the measurement —
  and it must be `SCHEMABINDING` + deterministic if it feeds a `PERSISTED`
  column or index.
- Logic that genuinely belongs in the app (workflow across services,
  user-specific presentation, anything needing network I/O): keep it in
  the app — this rule is about *data* logic, not all logic.
- CLR stored procedures/functions/aggregates: only for genuinely
  CPU-bound work T-SQL can't express (regex, custom aggregates) — they carry
  deployment and `TRUSTWORTHY`/assembly-trust overhead that isn't worth it
  for ordinary business logic.
