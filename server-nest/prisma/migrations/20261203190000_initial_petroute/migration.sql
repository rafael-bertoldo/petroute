CREATE TYPE "PickupStatus" AS ENUM ('pendente', 'a_caminho', 'coletado');
CREATE TYPE "ReturnStatus" AS ENUM ('pendente', 'a_caminho', 'entregue');

CREATE TABLE "pet_records" (
    "id" TEXT NOT NULL,
    "tutor" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "pets" TEXT[] NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pickupStatus" "PickupStatus" NOT NULL DEFAULT 'pendente',
    "returnStatus" "ReturnStatus" NOT NULL DEFAULT 'pendente',
    CONSTRAINT "pet_records_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pet_records_createdAt_idx" ON "pet_records"("createdAt");

CREATE TABLE "app_state" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "returningToStore" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "app_state_pkey" PRIMARY KEY ("id")
);

INSERT INTO "app_state" ("id", "returningToStore") VALUES (1, false);
