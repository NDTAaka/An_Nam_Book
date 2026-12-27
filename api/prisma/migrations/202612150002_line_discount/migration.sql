-- Keep unknown allocations on older orders distinct from a zero discount.
ALTER TABLE "OrderItem" ADD COLUMN "lineDiscount" INTEGER,
  ADD CONSTRAINT "OrderItem_lineDiscount_range" CHECK
    ("lineDiscount" >= 0 AND "lineDiscount" <= price::bigint * quantity);

ALTER TABLE "Order" ADD COLUMN revision INTEGER NOT NULL DEFAULT 0,
  DROP CONSTRAINT "Order_payment_check",
  ADD CONSTRAINT "Order_payment_check" CHECK (payment IN ('unpaid','paid','refund_pending','refunded'));

CREATE INDEX "Event_at_id_idx" ON "Event" (at, id);
