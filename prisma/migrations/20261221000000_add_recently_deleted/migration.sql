-- AlterTable
ALTER TABLE "mindmaps" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "mindmaps_ownerId_deletedAt_idx" ON "mindmaps"("ownerId", "deletedAt");

