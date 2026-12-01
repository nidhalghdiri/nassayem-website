-- CreateTable
CREATE TABLE "CashbackNotification" (
    "idempotencyKey" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "test" BOOLEAN NOT NULL DEFAULT false,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashbackNotification_pkey" PRIMARY KEY ("idempotencyKey")
);

-- CreateIndex
CREATE INDEX "CashbackNotification_customerId_createdAt_idx" ON "CashbackNotification"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "CashbackNotification_status_createdAt_idx" ON "CashbackNotification"("status", "createdAt");
