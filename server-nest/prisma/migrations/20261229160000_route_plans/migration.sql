-- Additive (Stage 4): persisted visit order per shop and business date.
-- Apply: npm run prisma:migrate -w server-nest

-- CreateEnum
CREATE TYPE "RouteStopKind" AS ENUM ('pickup', 'return');

-- CreateEnum
CREATE TYPE "RoutePlanSource" AS ENUM ('optimized', 'manual');

-- CreateTable
CREATE TABLE "route_plans" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "routeDate" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "source" "RoutePlanSource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "route_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "route_plan_stops" (
    "planId" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "kind" "RouteStopKind" NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "route_plan_stops_pkey" PRIMARY KEY ("planId","recordId","kind")
);

-- CreateIndex
CREATE UNIQUE INDEX "route_plans_shopId_routeDate_key" ON "route_plans"("shopId", "routeDate");

-- CreateIndex
CREATE INDEX "route_plan_stops_recordId_idx" ON "route_plan_stops"("recordId");

-- CreateIndex
CREATE UNIQUE INDEX "route_plan_stops_planId_position_key" ON "route_plan_stops"("planId", "position");

-- AddForeignKey
ALTER TABLE "route_plans" ADD CONSTRAINT "route_plans_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_plan_stops" ADD CONSTRAINT "route_plan_stops_planId_fkey" FOREIGN KEY ("planId") REFERENCES "route_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_plan_stops" ADD CONSTRAINT "route_plan_stops_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "pet_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
