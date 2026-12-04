-- House-style T-SQL stored procedure. Rule 7: set-based data logic lives
-- here, versioned by migration via CREATE OR ALTER.
--
-- Contract is fully explicit: NOCOUNT, XACT_ABORT, argument validation up
-- front with THROW, set-based body, TRY/CATCH transaction with re-THROW.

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

-- Rule 7 corollary: the procedure is the front door, constraints are the
-- walls. The CHECKs / FKs / PERSISTED column in schema.sql still hold even
-- if a backfill or an SSMS session bypasses this procedure entirely.
