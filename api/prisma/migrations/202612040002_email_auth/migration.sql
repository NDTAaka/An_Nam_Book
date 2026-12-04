CREATE TABLE "EmailChallenge" (
  "email" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "codeMac" TEXT,
  "ticketHash" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "sentAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY ("email", "purpose")
);
CREATE INDEX "EmailChallenge_expiresAt_idx" ON "EmailChallenge" ("expiresAt");
CREATE TABLE "AuthQuota" (
  "key" TEXT PRIMARY KEY,
  "count" INTEGER NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE INDEX "AuthQuota_expiresAt_idx" ON "AuthQuota" ("expiresAt");
