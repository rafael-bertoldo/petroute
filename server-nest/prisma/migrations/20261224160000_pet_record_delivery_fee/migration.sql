-- AlterTable
-- Persist the tele delivery fee on each pet card (Decimal(10,2), same as delivery_fee_tiers.feeAmount).
-- Existing rows stay NULL (legacy/unresolved) until reception sets a value.
ALTER TABLE "pet_records" ADD COLUMN "deliveryFeeAmount" DECIMAL(10,2);
