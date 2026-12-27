BEGIN;
CREATE TABLE "Supplier" (id text PRIMARY KEY, name text NOT NULL UNIQUE);
ALTER TABLE "Product"
  ALTER COLUMN price DROP NOT NULL, ALTER COLUMN stock DROP NOT NULL,
  ADD COLUMN source text NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('DEMO','FAHASA','MANUAL')),
  ADD COLUMN "sourceId" text,
  ADD COLUMN "supplierId" text REFERENCES "Supplier"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN publication text NOT NULL DEFAULT 'PUBLISHED' CHECK (publication IN ('DRAFT','HIDDEN','PUBLISHED')),
  ADD COLUMN "categoryInferred" boolean NOT NULL DEFAULT false,
  ADD COLUMN "updatedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD CONSTRAINT source_identity CHECK (source <> 'FAHASA' OR "sourceId" IS NOT NULL);
CREATE UNIQUE INDEX "Product_source_sourceId_key" ON "Product"(source,"sourceId");
CREATE INDEX "Product_publication_source_idx" ON "Product"(publication,source);
UPDATE "Product" SET publication='HIDDEN' WHERE NOT visible;
-- Match the fixture by code, exact title including volume, and author. A code alone is insufficient.
WITH fixture AS (
 SELECT 'S'||lpad(n::text,3,'0') id,
 (ARRAY['Mùa gió qua phố','Dữ liệu quanh ta','Dọc miền di sản','Nhịp thở của rừng','Bữa cơm theo mùa',
 'Qua ô cửa nhỏ','Từ ý tưởng đến ứng dụng','Dấu xưa còn lại','Nhìn lên bầu trời','Một góc vườn nhà'])[(n-1)%10+1]
 || CASE WHEN n<=10 THEN '' ELSE ' · Tập '||((n-1)/10+1)::text END AS title,
 (ARRAY['Nguyễn An','Trần Minh','Lê Chi','Phạm Hà','Vũ Lam'])[(n-1)%5+1] AS credit
 FROM generate_series(1,200) n
)
UPDATE "Product" p SET source='DEMO',"sourceId"=p.id FROM fixture f
WHERE f.id=p.id AND f.title=p.name AND f.credit=p.author;
ALTER TABLE "Product" ADD CONSTRAINT publication_guard CHECK (
  (publication='PUBLISHED')=visible AND
  (NOT visible OR ("deletedAt" IS NULL AND NOT "categoryInferred" AND price IS NOT NULL AND stock IS NOT NULL AND (source<>'FAHASA' OR price>0)))
);
CREATE FUNCTION sync_book_visibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.visible THEN NEW.publication:='PUBLISHED';
  ELSIF NEW.publication<>'DRAFT' THEN NEW.publication:='HIDDEN';
  END IF;
  NEW."updatedAt":=clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER product_visibility BEFORE INSERT OR UPDATE ON "Product" FOR EACH ROW EXECUTE FUNCTION sync_book_visibility();
CREATE TABLE "ProductOrigin" (
 "productId" text PRIMARY KEY REFERENCES "Product"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 payload jsonb NOT NULL, checksum text NOT NULL, "importedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "ProductImage" (
 id text PRIMARY KEY, "productId" text NOT NULL REFERENCES "Product"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "imageData" bytea NOT NULL, "mimeType" text NOT NULL CHECK ("mimeType" IN ('image/jpeg','image/png','image/webp')),
 "fileSize" integer NOT NULL CHECK ("fileSize">0 AND "fileSize"=octet_length("imageData")),
 width integer NOT NULL CHECK (width>0), height integer NOT NULL CHECK (height>0),
 "isPrimary" boolean NOT NULL DEFAULT true, sha256 text UNIQUE NOT NULL,
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ProductImage_productId_idx" ON "ProductImage"("productId");
CREATE UNIQUE INDEX one_primary_image ON "ProductImage"("productId") WHERE "isPrimary";
COMMIT;
