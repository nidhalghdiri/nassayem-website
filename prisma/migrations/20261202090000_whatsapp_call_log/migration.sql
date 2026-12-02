-- CreateTable
CREATE TABLE "WhatsAppCallLog" (
    "id" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT,
    "profileName" TEXT,
    "direction" TEXT,
    "status" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "durationSec" INTEGER,
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppCallLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppCallLog_callId_key" ON "WhatsAppCallLog"("callId");

-- CreateIndex
CREATE INDEX "WhatsAppCallLog_createdAt_idx" ON "WhatsAppCallLog"("createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppCallLog_from_createdAt_idx" ON "WhatsAppCallLog"("from", "createdAt");
