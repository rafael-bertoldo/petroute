ALTER TABLE "pet_records"
  ADD COLUMN "pickupDate" TIMESTAMP(3),
  ADD COLUMN "pickupTime" TEXT,
  ADD COLUMN "observations" TEXT,
  ADD COLUMN "isPaid" BOOLEAN,
  ADD COLUMN "outstandingAmount" DECIMAL(10,2),
  ADD COLUMN "estimatedDistanceKm" DOUBLE PRECISION,
  ADD COLUMN "estimatedDurationMin" DOUBLE PRECISION,
  ADD COLUMN "estimatedOriginAddress" TEXT,
  ADD COLUMN "estimatedProvider" TEXT;

UPDATE "pet_records"
SET "pickupDate" = DATE_TRUNC('day', "createdAt"),
    "pickupTime" = '00:00',
    "isPaid" = false,
    "outstandingAmount" = 0.01
WHERE "pickupDate" IS NULL OR "pickupTime" IS NULL OR "isPaid" IS NULL;

ALTER TABLE "pet_records"
  ALTER COLUMN "pickupDate" SET NOT NULL,
  ALTER COLUMN "pickupTime" SET NOT NULL,
  ALTER COLUMN "isPaid" SET NOT NULL,
  ALTER COLUMN "isPaid" SET DEFAULT false;

ALTER TABLE "pet_records"
  ADD CONSTRAINT "pet_records_paid_outstanding_check"
  CHECK (("isPaid" = true AND "outstandingAmount" IS NULL) OR
         ("isPaid" = false AND "outstandingAmount" IS NOT NULL AND "outstandingAmount" > 0));
