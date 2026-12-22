-- AUTH-03: driver invite ops (idempotent)
ALTER TABLE "invites" ADD COLUMN IF NOT EXISTS "canceledAt" TIMESTAMP(3);

ALTER TABLE "driver_devices" ADD COLUMN IF NOT EXISTS "deviceId" TEXT;

CREATE INDEX IF NOT EXISTS "driver_devices_shopId_deviceId_idx" ON "driver_devices"("shopId", "deviceId");
