-- The hybrid document pattern (Rule 8): relational spine + JSON body.
-- Keys/FKs and hot fields are real columns (hot fields extracted from the
-- document via PERSISTED computed columns); the document still has
-- CHECK-enforced shape rules.
--
-- Stored as NVARCHAR(MAX) + ISJSON for broad compatibility. On SQL Server
-- 2025 / Azure SQL, use the native `json` type instead and drop the ISJSON
-- check (the type enforces validity) -- every other piece of this pattern
-- is unchanged.

CREATE TABLE Products (
  -- ---- relational spine: identity, relationships, integrity ----
  Id          INT IDENTITY(1,1) PRIMARY KEY,
  Sku         NVARCHAR(64) NOT NULL,
  CategoryId  INT NOT NULL REFERENCES Categories (Id) ON DELETE NO ACTION,

  -- ---- open-ended body: varies wildly per category ----
  -- NOT NULL + default '{}' so callers never branch on NULL vs {}.
  Attributes  NVARCHAR(MAX) NOT NULL DEFAULT '{}',

  -- ---- hot fields promoted OUT of the document ----
  -- Filtered/sorted -> first-class PERSISTED + indexed columns, source of
  -- truth still the document. (See generated-columns.md.)
  PriceCents  AS CAST(JSON_VALUE(Attributes, '$.PriceCents') AS INT) PERSISTED,
  Brand       AS CAST(JSON_VALUE(Attributes, '$.Brand') AS NVARCHAR(100)) PERSISTED,

  CreatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  UpdatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),

  CONSTRAINT UX_Products_Sku UNIQUE (Sku),

  -- A document is not an excuse to abandon validation.
  CONSTRAINT CK_Products_AttributesJson
    CHECK (ISJSON(Attributes) = 1),
  CONSTRAINT CK_Products_PricePresent
    CHECK (JSON_VALUE(Attributes, '$.PriceCents') IS NOT NULL)
);

CREATE INDEX IX_Products_Price ON Products (PriceCents);
CREATE INDEX IX_Products_Brand ON Products (Brand);

-- ---------------------------------------------------------------------------
-- Query idioms
-- ---------------------------------------------------------------------------

-- Range / order: hit the PERSISTED column, never JSON_VALUE directly.
-- SELECT * FROM Products WHERE PriceCents BETWEEN 1000 AND 5000 ORDER BY PriceCents;

-- One-off filter on a field that hasn't earned a PERSISTED column yet --
-- fine for ad hoc use, not for a hot path (unindexed).
-- SELECT * FROM Products WHERE JSON_VALUE(Attributes, '$.Color') = 'red';

-- Shred an array into rows for a join.
-- SELECT v.ProductId, v.Quantity
-- FROM   OPENJSON(@Items)
--        WITH (ProductId INT '$.ProductId', Quantity INT '$.Quantity') AS v;

-- ---------------------------------------------------------------------------
-- Mutation idioms — build the document, never overwrite the whole blob
-- ---------------------------------------------------------------------------

-- set/add one key
-- UPDATE Products SET Attributes = JSON_MODIFY(Attributes, '$.Brand', 'Acme') WHERE Id = @Id;

-- merge several keys (nest calls -- JSON_MODIFY takes one path at a time)
-- UPDATE Products
-- SET Attributes = JSON_MODIFY(
--                     JSON_MODIFY(Attributes, '$.Waterproof', CAST(1 AS BIT)),
--                     '$.WeightG', 210)
-- WHERE Id = @Id;

-- remove a key: pass SQL NULL as the value
-- UPDATE Products SET Attributes = JSON_MODIFY(Attributes, '$.DiscontinuedNote', NULL) WHERE Id = @Id;

-- Multi-key merges that need to be atomic and reused belong in a stored
-- procedure (see procedure.sql) so the rule lives in one tested place.
