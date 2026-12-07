BEGIN;
ALTER TABLE "User" ADD COLUMN "phone" text;
ALTER TABLE "Order" ADD COLUMN "note" text NOT NULL DEFAULT '';
CREATE TABLE "Address" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "recipient" text NOT NULL, "phone" text NOT NULL, "address" text NOT NULL,
  "provinceCode" text, "wardCode" text, "detail" text, "note" text NOT NULL DEFAULT '',
  "isDefault" boolean NOT NULL DEFAULT false,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX "Address_userId_idx" ON "Address" ("userId");
CREATE UNIQUE INDEX "Address_one_default" ON "Address" ("userId") WHERE "isDefault";
-- The former checkout only stored free text on orders. Preserve each distinct destination.
WITH destinations AS (
  SELECT DISTINCT ON ("userId","recipient","phone","address")
    "id", "userId","recipient","phone","address","createdAt" FROM "Order"
  ORDER BY "userId","recipient","phone","address","createdAt" DESC,"id"
)
INSERT INTO "Address" ("id","userId","recipient","phone","address","createdAt","isDefault")
SELECT "id","userId","recipient","phone","address","createdAt",
  row_number() OVER (PARTITION BY "userId" ORDER BY "createdAt" DESC,"id") = 1 FROM destinations;
COMMIT;
