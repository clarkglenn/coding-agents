-- Reference schema — demonstrates every sqlserver-dba rule.
-- Copy, rename, delete what you don't need. Every choice here is deliberate;
-- if you change one, leave a comment saying why (that is the whole point).

-- Rule 1/2: plural table, `Id int identity(1,1) primary key`, natural key is UNIQUE.
CREATE TABLE Customers (
  Id          INT IDENTITY(1,1) PRIMARY KEY,
  -- bounded + indexed -> nvarchar(n), never nvarchar(max) (can't be a key column).
  Email       NVARCHAR(320) NOT NULL,
  FullName    NVARCHAR(200) NOT NULL,
  CreatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  UpdatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UX_Customers_Email UNIQUE (Email),
  CONSTRAINT CK_Customers_EmailShape CHECK (CHARINDEX('@', Email) > 1)
);

CREATE TABLE Products (
  Id          INT IDENTITY(1,1) PRIMARY KEY,
  Sku         NVARCHAR(64)  NOT NULL,
  Name        NVARCHAR(200) NOT NULL,
  PriceCents  INT NOT NULL CHECK (PriceCents >= 0),
  CreatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  UpdatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UX_Products_Sku UNIQUE (Sku)
);

CREATE TABLE Coupons (
  Id          INT IDENTITY(1,1) PRIMARY KEY,
  Code        NVARCHAR(32) NOT NULL,
  CreatedAt   DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UX_Coupons_Code UNIQUE (Code)
);

-- Rule 5: small, stable, code-driven set -> CHECK constraint. T-SQL has no
-- enum type and this set doesn't carry data, isn't user-edited, and doesn't
-- churn -- a lookup table would just be a join with no integrity benefit.
CREATE TABLE Orders (
  Id           INT IDENTITY(1,1) PRIMARY KEY,
  -- Rule 4: FK is NOT NULL by default, ON DELETE is explicit. T-SQL has no
  -- RESTRICT; NO ACTION is the RESTRICT-equivalent (never delete a customer
  -- with order history).
  CustomerId   INT NOT NULL REFERENCES Customers (Id) ON DELETE NO ACTION,
  -- Rule 4 override: a nullable FK MUST carry this comment or it is a defect.
  -- nullable-fk: a coupon is genuinely optional; cleared if the coupon is removed.
  CouponId     INT REFERENCES Coupons (Id) ON DELETE SET NULL,
  Status       VARCHAR(20) NOT NULL DEFAULT 'Pending',  -- ascii-only, fixed set: varchar is fine
  CreatedAt    DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  UpdatedAt    DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_Orders_Status CHECK (Status IN
    ('Pending', 'Paid', 'Shipped', 'Delivered', 'Cancelled'))
);
CREATE INDEX IX_Orders_CustomerId ON Orders (CustomerId);
CREATE INDEX IX_Orders_Status     ON Orders (Status);

CREATE TABLE OrderItems (
  Id          INT IDENTITY(1,1) PRIMARY KEY,
  OrderId     INT NOT NULL REFERENCES Orders   (Id) ON DELETE CASCADE,    -- child dies with parent
  ProductId   INT NOT NULL REFERENCES Products (Id) ON DELETE NO ACTION,  -- can't delete a sold product
  Quantity    INT NOT NULL CHECK (Quantity > 0),
  UnitCents   INT NOT NULL CHECK (UnitCents >= 0),
  -- Rule 6: derived value we aggregate on -> PERSISTED computed column,
  -- never an app concern, never a trigger; cannot drift.
  LineCents   AS (Quantity * UnitCents) PERSISTED,
  CONSTRAINT UQ_OrderItems_OrderProduct UNIQUE (OrderId, ProductId)
);
CREATE INDEX IX_OrderItems_OrderId ON OrderItems (OrderId);

-- Rule 3: pure many-to-many -> EF Core's implicit join table, untouched.
-- `Group.Customers` (List<Customer>) + `Customer.Groups` (List<Group>),
-- no join class, no Fluent config -> table `CustomerGroup`, FK columns
-- `CustomersId`/`GroupsId` named after those navigations, composite PK,
-- CASCADE on both (the EF Core default for a required relationship).
CREATE TABLE Groups (
  Id          INT IDENTITY(1,1) PRIMARY KEY,
  Name        NVARCHAR(100) NOT NULL,
  CONSTRAINT UX_Groups_Name UNIQUE (Name)
);

CREATE TABLE CustomerGroup (
  CustomersId INT NOT NULL REFERENCES Customers (Id) ON DELETE CASCADE,
  GroupsId    INT NOT NULL REFERENCES Groups    (Id) ON DELETE CASCADE,
  PRIMARY KEY (CustomersId, GroupsId)      -- the pair IS the identity
);
CREATE INDEX IX_CustomerGroup_GroupsId ON CustomerGroup (GroupsId);
