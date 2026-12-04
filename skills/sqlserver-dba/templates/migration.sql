-- Migration skeleton. Reversible by design, procedure changes are full
-- CREATE OR ALTER (Rule 7). Name files so order is unambiguous:
-- NNNN_verb_noun.sql  e.g. 0007_add_orders_cancelled_reason.sql

-- ============================================================================
-- UP
-- ============================================================================
SET XACT_ABORT ON;  -- any error aborts and rolls back the whole transaction

BEGIN TRAN;

-- DDL is transactional in T-SQL: a failure here rolls the whole thing back.
-- Keep one migration to one coherent change.

-- Schema change example: additive and safe.
ALTER TABLE Orders
  ADD CancelledReason NVARCHAR(500) NULL;

-- Backfill with a set-based statement, never a row loop.
UPDATE Orders
SET    CancelledReason = N'legacy: unknown'
WHERE  Status = 'Cancelled' AND CancelledReason IS NULL;

-- CHECK-constraint value-set changes (enums.md) are ordinary transactional
-- DDL here -- unlike Postgres's ALTER TYPE ... ADD VALUE, you CAN drop,
-- recreate, and start using a new allowed value in this same transaction:
-- ALTER TABLE Orders DROP CONSTRAINT CK_Orders_Status;
-- ALTER TABLE Orders ADD CONSTRAINT CK_Orders_Status CHECK (Status IN
--   ('Pending', 'Paid', 'Shipped', 'Delivered', 'Cancelled', 'Returned'));

COMMIT;
GO

-- Procedures are versioned here, not edited in place in production.
-- CREATE OR ALTER must be the first statement in its batch, hence the GO
-- above and below -- it cannot share a batch (or a TRY/CATCH block) with
-- the DDL/DML above.
CREATE OR ALTER PROCEDURE CancelOrder
  @OrderId INT,
  @Reason  NVARCHAR(500)
AS
BEGIN
  SET NOCOUNT ON;
  SET XACT_ABORT ON;

  IF @Reason IS NULL OR LEN(LTRIM(RTRIM(@Reason))) = 0
    THROW 50001, 'CancelOrder: reason is required', 1;

  UPDATE Orders
  SET    Status = 'Cancelled',
         CancelledReason = @Reason,
         UpdatedAt = SYSUTCDATETIME()
  WHERE  Id = @OrderId;

  IF @@ROWCOUNT = 0
    THROW 50002, 'CancelOrder: order not found', 1;
END
GO

-- ============================================================================
-- DOWN  (keep it; an irreversible migration is a decision, not a default)
-- ============================================================================
-- BEGIN TRAN;
--   ALTER TABLE Orders DROP COLUMN IF EXISTS CancelledReason;  -- SQL Server 2016 SP2+
--   -- Note: a removed CHECK value cannot be "restored" by DROP -- if rows
--   -- were written with the new value, migrate them back first; see
--   -- enums.md for the safe-removal sequence.
-- COMMIT;
-- GO
-- DROP PROCEDURE IF EXISTS CancelOrder;  -- SQL Server 2016 SP1+
-- GO
