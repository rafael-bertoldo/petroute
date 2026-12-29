-- Additive (Stage 4): TomTom request counter for the monthly and daily caps. Holds no route data.
-- Apply: npm run prisma:migrate -w server-nest

-- CreateTable
CREATE TABLE "tomtom_usage" (
    "period" TEXT NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "tomtom_usage_pkey" PRIMARY KEY ("period")
);
