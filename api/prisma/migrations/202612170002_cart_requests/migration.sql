-- Store opaque request fingerprints independently of optional behavioral tracking.
CREATE TABLE "CartRequest" (
  "id" TEXT PRIMARY KEY,
  "fingerprint" TEXT NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CartRequest_at_idx" ON "CartRequest"("at");
