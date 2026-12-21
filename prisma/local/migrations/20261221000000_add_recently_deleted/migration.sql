-- AlterTable
ALTER TABLE "mindmaps" ADD COLUMN "deletedAt" DATETIME;

-- CreateIndex
CREATE INDEX "mindmaps_ownerId_deletedAt_idx" ON "mindmaps"("ownerId", "deletedAt");

