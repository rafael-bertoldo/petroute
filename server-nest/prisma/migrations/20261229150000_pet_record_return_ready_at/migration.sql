-- Additive: reception "pet pronto" marker (does not change returnStatus).
-- Mobile 1.0.2 ignores unknown fields; web uses returnReadyAt for panel grouping.
ALTER TABLE "pet_records" ADD COLUMN IF NOT EXISTS "returnReadyAt" TIMESTAMP(3);
