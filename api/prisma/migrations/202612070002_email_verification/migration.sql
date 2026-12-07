ALTER TABLE "User" ADD COLUMN "emailVerified" boolean NOT NULL DEFAULT false;
-- Successful OTP verification extends expiry beyond the original five-minute window.
UPDATE "User" u SET "emailVerified" = true
WHERE EXISTS (SELECT 1 FROM "EmailChallenge" c WHERE c.email = u.email
  AND c.purpose = 'register' AND c."codeMac" IS NULL AND c."ticketHash" IS NULL
  AND c."expiresAt" > c."sentAt" + interval '5 minutes');
