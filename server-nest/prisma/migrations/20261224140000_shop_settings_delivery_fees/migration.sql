-- AlterTable
ALTER TABLE "shops" ADD COLUMN "latitude" DOUBLE PRECISION,
ADD COLUMN "longitude" DOUBLE PRECISION,
ADD COLUMN "geocodedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "delivery_fee_tiers" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "minKm" DOUBLE PRECISION NOT NULL,
    "maxKm" DOUBLE PRECISION NOT NULL,
    "feeAmount" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "delivery_fee_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "delivery_fee_tiers_shopId_idx" ON "delivery_fee_tiers"("shopId");

-- CreateIndex
CREATE INDEX "delivery_fee_tiers_shopId_minKm_idx" ON "delivery_fee_tiers"("shopId", "minKm");

-- AddForeignKey
ALTER TABLE "delivery_fee_tiers" ADD CONSTRAINT "delivery_fee_tiers_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
