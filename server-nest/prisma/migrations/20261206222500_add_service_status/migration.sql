CREATE TYPE "ServiceStatus" AS ENUM ('em_servico');

ALTER TABLE "pet_records"
ADD COLUMN "serviceStatus" "ServiceStatus";
