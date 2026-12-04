CREATE TABLE "Category" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL UNIQUE
);

CREATE TABLE "Product" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "author" text NOT NULL,
  "description" text NOT NULL,
  "categoryId" text NOT NULL REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "price" integer NOT NULL CHECK ("price" >= 0),
  "stock" integer NOT NULL CHECK ("stock" >= 0),
  "visible" boolean NOT NULL DEFAULT true
);

CREATE TABLE "User" (
  "id" text PRIMARY KEY,
  "email" text NOT NULL UNIQUE,
  "passwordHash" text NOT NULL,
  "name" text NOT NULL,
  "role" text NOT NULL DEFAULT 'customer' CHECK ("role" IN ('admin','customer')),
  "revision" integer NOT NULL DEFAULT 0
);

CREATE TABLE "LoginSession" (
  "tokenHash" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" timestamptz(3) NOT NULL
);

CREATE TABLE "Visitor" (
  "id" text PRIMARY KEY,
  "sessionId" text NOT NULL,
  "lastSeen" timestamptz(3) NOT NULL
);

CREATE TABLE "CartItem" (
  "userId" text NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "productId" text NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quantity" integer NOT NULL CHECK ("quantity" > 0),
  PRIMARY KEY ("userId","productId")
);

CREATE TABLE "Order" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestId" text NOT NULL,
  "recipient" text NOT NULL,
  "phone" text NOT NULL,
  "address" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending','confirmed','completed','cancelled')),
  "total" integer NOT NULL CHECK ("total" >= 0),
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("userId","requestId")
);

CREATE TABLE "OrderItem" (
  "orderId" text NOT NULL REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "productId" text NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "title" text NOT NULL,
  "price" integer NOT NULL CHECK ("price" >= 0),
  "quantity" integer NOT NULL CHECK ("quantity" > 0),
  PRIMARY KEY ("orderId","productId")
);

CREATE TABLE "Event" (
  "id" text PRIMARY KEY,
  "type" text NOT NULL CHECK ("type" IN ('view_product','add_to_cart','purchase','impression','click')),
  "userId" text REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "sessionId" text NOT NULL,
  "at" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "productId" text REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "orderId" text UNIQUE REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "impressionId" text REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "position" integer,
  "version" text,
  CHECK (("type" = 'purchase') = ("orderId" IS NOT NULL)),
  CHECK (("type" = 'click') = ("impressionId" IS NOT NULL))
);

CREATE INDEX "Event_type_at_idx" ON "Event"("type","at");
CREATE INDEX "Event_userId_at_idx" ON "Event"("userId","at");
CREATE INDEX "Event_sessionId_at_idx" ON "Event"("sessionId","at");
CREATE INDEX "Event_impressionId_idx" ON "Event"("impressionId");
