-- CreateEnum
CREATE TYPE "BrokerSyncStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED');

-- AlterTable: brokers who registered before the sync existed start as PENDING,
-- so the retry cron sends them to NetSuite once the Suitelet is live.
ALTER TABLE "Broker" ADD COLUMN "netsuiteId" TEXT,
ADD COLUMN "nsSyncStatus" "BrokerSyncStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN "nsSyncError" TEXT,
ADD COLUMN "nsSyncedAt" TIMESTAMP(3),
ADD COLUMN "nsSyncAttempts" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Broker_nsSyncStatus_idx" ON "Broker"("nsSyncStatus");
