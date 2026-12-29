-- Additive: mark permanent geocode misses so backfill does not loop.
-- Cleared when address/CEP changes or a later geocode succeeds.
ALTER TABLE "pet_records" ADD COLUMN IF NOT EXISTS "geocodeFailedAt" TIMESTAMP(3);

-- Speeds up backfill eligibility scans (shop + null lat + null failed).
CREATE INDEX IF NOT EXISTS "pet_records_shopId_latitude_geocodeFailedAt_idx"
  ON "pet_records"("shopId", "latitude", "geocodeFailedAt");
