ALTER TABLE "Order" ADD COLUMN "shippingDiscount" INTEGER NOT NULL DEFAULT 0;
UPDATE "Order" o SET "shippingDiscount"=o.discount FROM "Coupon" c WHERE o.coupon=c.code AND c.kind='shipping';
