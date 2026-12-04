CREATE TYPE "PaymentStatus" AS ENUM ('pago', 'pendente', 'indo_para_banho');

ALTER TABLE "pet_records"
  ADD COLUMN "paymentStatus" "PaymentStatus";

UPDATE "pet_records"
SET "paymentStatus" = CASE
  WHEN "isPaid" = true THEN 'pago'::"PaymentStatus"
  ELSE 'pendente'::"PaymentStatus"
END;

ALTER TABLE "pet_records"
  ALTER COLUMN "paymentStatus" SET DEFAULT 'indo_para_banho',
  ALTER COLUMN "paymentStatus" SET NOT NULL;

ALTER TABLE "pet_records" DROP CONSTRAINT IF EXISTS "pet_records_paid_outstanding_check";
ALTER TABLE "pet_records" DROP COLUMN "isPaid";

ALTER TABLE "pet_records"
  ADD CONSTRAINT "pet_records_payment_outstanding_check"
  CHECK (("paymentStatus" = 'pendente' AND "outstandingAmount" IS NOT NULL AND "outstandingAmount" > 0) OR
         ("paymentStatus" IN ('pago', 'indo_para_banho') AND "outstandingAmount" IS NULL));
