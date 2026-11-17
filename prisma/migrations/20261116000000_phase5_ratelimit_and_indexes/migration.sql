-- CreateTable
CREATE TABLE IF NOT EXISTS "RateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RateLimit_resetAt_idx" ON "RateLimit"("resetAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Organization_name_idx" ON "Organization"("name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Brand_name_idx" ON "Brand"("name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Ad_status_featuredAt_idx" ON "Ad"("status", "featuredAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Ad_status_track_createdAt_idx" ON "Ad"("status", "track", "createdAt");
