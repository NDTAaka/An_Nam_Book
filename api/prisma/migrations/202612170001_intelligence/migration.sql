-- AlterTable
ALTER TABLE "User" ADD COLUMN     "analytics" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "anonymousId" TEXT,
ADD COLUMN     "categoryId" TEXT,
ADD COLUMN     "device" TEXT,
ADD COLUMN     "experimentId" TEXT,
ADD COLUMN     "linkedOrderId" TEXT,
ADD COLUMN     "metadata" JSONB,
ADD COLUMN     "pageType" TEXT,
ADD COLUMN     "recommendationId" TEXT,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "variant" TEXT;

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "refunded" INTEGER NOT NULL DEFAULT 0,
    "paidAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAttempt" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "providerRef" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTransaction" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "attemptId" TEXT,
    "kind" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "providerRef" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentCallbackLog" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentCallbackLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Refund" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentStatusHistory" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchRun" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "result" JSONB,
    "artifact" BYTEA,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "error" TEXT,

    CONSTRAINT "ResearchRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SegmentMember" (
    "userId" TEXT NOT NULL,
    "segment" TEXT NOT NULL,
    "cluster" INTEGER,
    "scores" JSONB NOT NULL,
    "runId" TEXT NOT NULL,

    CONSTRAINT "SegmentMember_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Experiment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseline" TEXT NOT NULL,
    "allocation" INTEGER NOT NULL,
    "metric" TEXT NOT NULL,
    "start" TIMESTAMPTZ(3) NOT NULL,
    "end" TIMESTAMPTZ(3) NOT NULL,
    "stopped" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Experiment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Suggestion" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "experimentId" TEXT,
    "variant" TEXT,
    "source" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "items" TEXT[],
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_orderId_key" ON "Payment"("orderId");

-- CreateIndex
CREATE INDEX "Payment_status_expiresAt_idx" ON "Payment"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Payment_createdAt_idx" ON "Payment"("createdAt");

-- CreateIndex
CREATE INDEX "PaymentAttempt_paymentId_createdAt_idx" ON "PaymentAttempt"("paymentId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentTransaction_paymentId_idx" ON "PaymentTransaction"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentCallbackLog_attemptId_idx" ON "PaymentCallbackLog"("attemptId");

-- CreateIndex
CREATE INDEX "Refund_paymentId_idx" ON "Refund"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentStatusHistory_paymentId_at_idx" ON "PaymentStatusHistory"("paymentId", "at");

-- CreateIndex
CREATE INDEX "ResearchRun_kind_createdAt_idx" ON "ResearchRun"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "SegmentMember_segment_idx" ON "SegmentMember"("segment");

-- CreateIndex
CREATE INDEX "Suggestion_at_idx" ON "Suggestion"("at");

-- CreateIndex
CREATE INDEX "Event_experimentId_at_idx" ON "Event"("experimentId", "at");

-- CreateIndex
CREATE INDEX "Event_linkedOrderId_idx" ON "Event"("linkedOrderId");

-- CreateIndex
CREATE INDEX "Event_productId_at_idx" ON "Event"("productId", "at");

-- CreateIndex
CREATE INDEX "Event_anonymousId_at_idx" ON "Event"("anonymousId", "at");

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_linkedOrderId_fkey" FOREIGN KEY ("linkedOrderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentCallbackLog" ADD CONSTRAINT "PaymentCallbackLog_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentStatusHistory" ADD CONSTRAINT "PaymentStatusHistory_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "Event" DROP CONSTRAINT "Event_type_check", ADD CONSTRAINT "Event_type_check" CHECK
(type IN ('session_start','visit','view_product','view_category','search','search_click','filter_product','add_to_cart','remove_cart','update_cart_quantity','favorite','remove_favorite','checkout','payment_started','payment_success','payment_failed','purchase','cancel_order','refund','rate_product','impression','click'));
ALTER TABLE "Order" DROP CONSTRAINT "Order_payment_check", ADD CONSTRAINT "Order_payment_check" CHECK
(payment IN ('unpaid','pending','processing','paid','failed','cancelled','expired','partially_refunded','refund_pending','refunded'));
ALTER TABLE "Payment" ADD CHECK (amount>=0 AND refunded BETWEEN 0 AND amount);
CREATE UNIQUE INDEX session_start_once ON "Event" ("sessionId") WHERE type='session_start';
CREATE UNIQUE INDEX research_active ON "ResearchRun"(kind) WHERE active;
CREATE UNIQUE INDEX research_running ON "ResearchRun"(kind) WHERE status IN ('queued','running');
CREATE UNIQUE INDEX pending_refund ON "Refund"("paymentId") WHERE status='pending';
CREATE INDEX valid_orders ON "Order"("userId","createdAt") WHERE status='completed' AND payment='paid';

-- Keep the COD ledger consistent even for legacy writers and data imports.
CREATE FUNCTION ans_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pid text;
BEGIN
  IF TG_OP='INSERT' THEN
    pid:=gen_random_uuid()::text;
    INSERT INTO "Payment"(id,"orderId",method,amount,status,"createdAt","expiresAt")
      VALUES(pid,NEW.id,NEW.method,NEW.total,NEW.payment,NEW."createdAt",
        CASE WHEN NEW.method<>'COD' THEN NEW."createdAt"+interval '15 minutes' END);
  ELSIF NEW.payment IS DISTINCT FROM OLD.payment THEN
    UPDATE "Payment" SET status=NEW.payment WHERE "orderId"=NEW.id RETURNING id INTO pid;
  ELSE RETURN NEW;
  END IF;
  IF NEW.payment='paid' THEN
    UPDATE "Payment" SET "paidAt"=now() WHERE id=pid;
  END IF;
  IF NEW.method='COD' AND NEW.payment IN ('paid','refunded') THEN
    INSERT INTO "PaymentTransaction"(id,"paymentId",kind,amount) VALUES
      (pid||NEW.payment,pid,CASE WHEN NEW.payment='paid' THEN 'capture' ELSE 'refund' END,NEW.total) ON CONFLICT DO NOTHING;
    IF NEW.payment='refunded' THEN UPDATE "Payment" SET refunded=amount WHERE id=pid; END IF;
  END IF;
  INSERT INTO "PaymentStatusHistory"(id,"paymentId",status,note) VALUES(gen_random_uuid()::text,pid,NEW.payment,NEW.method);
  RETURN NEW;
END $$;
INSERT INTO "Payment"(id,"orderId",method,amount,status,refunded,"createdAt")
SELECT gen_random_uuid()::text,id,method,total,payment,CASE WHEN payment='refunded' THEN total ELSE 0 END,"createdAt" FROM "Order";
CREATE TRIGGER order_ledger AFTER INSERT OR UPDATE OF payment ON "Order" FOR EACH ROW EXECUTE FUNCTION ans_ledger();
