-- AUTH-01 multitenant base (safe/idempotent for existing single-shop data)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enums
DO $$ BEGIN
  CREATE TYPE "UserRole" AS ENUM ('admin', 'reception');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "DevicePlatform" AS ENUM ('android', 'ios');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Shops
CREATE TABLE IF NOT EXISTS "shops" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "address" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shops_pkey" PRIMARY KEY ("id")
);

-- Ensure default shop exists (stable name-based lookup; no secrets)
INSERT INTO "shops" ("id", "name", "address", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, 'Pet Store é o bicho', 'Av. Dona Adda Mascarenhas de Moraes, 787, Porto Alegre - RS, 91220-140', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "shops");

-- Users
CREATE TABLE IF NOT EXISTS "users" (
  "id" TEXT NOT NULL,
  "shopId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" "UserRole" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- Invites
CREATE TABLE IF NOT EXISTS "invites" (
  "id" TEXT NOT NULL,
  "shopId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "label" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invites_pkey" PRIMARY KEY ("id")
);

-- Driver devices (claimed mobile devices; auth token hash stored, never plaintext)
CREATE TABLE IF NOT EXISTS "driver_devices" (
  "id" TEXT NOT NULL,
  "shopId" TEXT NOT NULL,
  "label" TEXT,
  "tokenHash" TEXT NOT NULL,
  "platform" "DevicePlatform" NOT NULL,
  "lastSeenAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "driver_devices_pkey" PRIMARY KEY ("id")
);

-- Add shopId to existing tables (expand)
ALTER TABLE "pet_records" ADD COLUMN IF NOT EXISTS "shopId" TEXT;
ALTER TABLE "push_devices" ADD COLUMN IF NOT EXISTS "shopId" TEXT;

-- Backfill existing rows to default shop
UPDATE "pet_records" SET "shopId" = (SELECT "id" FROM "shops" ORDER BY "createdAt" ASC LIMIT 1) WHERE "shopId" IS NULL;
UPDATE "push_devices" SET "shopId" = (SELECT "id" FROM "shops" ORDER BY "createdAt" ASC LIMIT 1) WHERE "shopId" IS NULL;

-- Migrate app_state singleton (id int=1) to per-shop rows
-- Add new columns if missing
ALTER TABLE "app_state" ADD COLUMN IF NOT EXISTS "shopId" TEXT;
ALTER TABLE "app_state" ADD COLUMN IF NOT EXISTS "new_id" TEXT;

-- Backfill shopId for existing app_state rows
UPDATE "app_state" SET "shopId" = (SELECT "id" FROM "shops" ORDER BY "createdAt" ASC LIMIT 1) WHERE "shopId" IS NULL;
-- Give each row a uuid id
UPDATE "app_state" SET "new_id" = gen_random_uuid()::text WHERE "new_id" IS NULL;

-- Rebuild app_state table shape to (id text PK, shopId unique, returningToStore bool)
-- Only rebuild when old integer id column still exists
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'app_state' AND column_name = 'id' AND data_type = 'integer'
  ) THEN
    ALTER TABLE "app_state" DROP CONSTRAINT IF EXISTS "app_state_pkey";
    ALTER TABLE "app_state" ALTER COLUMN "new_id" SET NOT NULL;
    ALTER TABLE "app_state" DROP COLUMN "id";
    ALTER TABLE "app_state" RENAME COLUMN "new_id" TO "id";
    ALTER TABLE "app_state" ADD CONSTRAINT "app_state_pkey" PRIMARY KEY ("id");
    ALTER TABLE "app_state" ALTER COLUMN "id" DROP DEFAULT;
  END IF;
END $$;

-- Ensure one app_state row per shop (backfill for shops missing state)
INSERT INTO "app_state" ("id", "shopId", "returningToStore")
SELECT gen_random_uuid()::text, s."id", false
FROM "shops" s
WHERE NOT EXISTS (SELECT 1 FROM "app_state" a WHERE a."shopId" = s."id");

-- Make shopId required
ALTER TABLE "pet_records" ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "push_devices" ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "app_state" ALTER COLUMN "shopId" SET NOT NULL;

-- Constraints / indexes
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key" ON "users"("email");
CREATE INDEX IF NOT EXISTS "users_shopId_idx" ON "users"("shopId");

CREATE UNIQUE INDEX IF NOT EXISTS "invites_codeHash_key" ON "invites"("codeHash");
CREATE INDEX IF NOT EXISTS "invites_shopId_idx" ON "invites"("shopId");
CREATE INDEX IF NOT EXISTS "invites_shopId_expiresAt_idx" ON "invites"("shopId", "expiresAt");

CREATE UNIQUE INDEX IF NOT EXISTS "driver_devices_tokenHash_key" ON "driver_devices"("tokenHash");
CREATE INDEX IF NOT EXISTS "driver_devices_shopId_idx" ON "driver_devices"("shopId");
CREATE INDEX IF NOT EXISTS "driver_devices_shopId_revokedAt_idx" ON "driver_devices"("shopId", "revokedAt");

CREATE INDEX IF NOT EXISTS "pet_records_shopId_idx" ON "pet_records"("shopId");
CREATE INDEX IF NOT EXISTS "pet_records_shopId_createdAt_idx" ON "pet_records"("shopId", "createdAt");

CREATE INDEX IF NOT EXISTS "push_devices_shopId_idx" ON "push_devices"("shopId");

CREATE UNIQUE INDEX IF NOT EXISTS "app_state_shopId_key" ON "app_state"("shopId");

-- Foreign keys (idempotent via DO blocks)
DO $$ BEGIN
  ALTER TABLE "users" ADD CONSTRAINT "users_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "invites" ADD CONSTRAINT "invites_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "invites" ADD CONSTRAINT "invites_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "driver_devices" ADD CONSTRAINT "driver_devices_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "pet_records" ADD CONSTRAINT "pet_records_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "push_devices" ADD CONSTRAINT "push_devices_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "app_state" ADD CONSTRAINT "app_state_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
