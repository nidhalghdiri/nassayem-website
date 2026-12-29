-- CreateEnum
CREATE TYPE "CampaignType" AS ENUM ('PROMOTION', 'SURVEY');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'RUNNING', 'PAUSED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "CampaignSendStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED');

-- DropIndex
DROP INDEX "CampaignCustomer_campaignId_idx";

-- AlterTable
ALTER TABLE "CampaignCustomer" ADD COLUMN     "claimedAt" TIMESTAMP(3),
ADD COLUMN     "data" JSONB,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "readAt" TIMESTAMP(3),
ADD COLUMN     "repliedAt" TIMESTAMP(3),
ADD COLUMN     "sendError" TEXT,
ADD COLUMN     "sendStatus" "CampaignSendStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "waMessageId" TEXT;

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "CampaignType" NOT NULL DEFAULT 'PROMOTION',
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "templateName" TEXT,
    "templateLanguage" TEXT,
    "template" JSONB,
    "variables" JSONB NOT NULL DEFAULT '[]',
    "headerImageUrl" TEXT,
    "createdBy" TEXT,
    "approvedBy" TEXT,
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "rejectionNote" TEXT,
    "pauseReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppOptOut" (
    "phone" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppOptOut_pkey" PRIMARY KEY ("phone")
);

-- CreateIndex
CREATE INDEX "Campaign_status_idx" ON "Campaign"("status");

-- CreateIndex
CREATE UNIQUE INDEX "CampaignCustomer_waMessageId_key" ON "CampaignCustomer"("waMessageId");

-- CreateIndex
CREATE INDEX "CampaignCustomer_campaignId_sendStatus_idx" ON "CampaignCustomer"("campaignId", "sendStatus");

-- Supabase exposes public tables through its REST API; the website connects as
-- the table owner, which row level security does not restrict.
ALTER TABLE "Campaign" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WhatsAppOptOut" ENABLE ROW LEVEL SECURITY;

-- The Khareef 2026 survey becomes the first campaign.
INSERT INTO "Campaign" ("id", "name", "type", "status", "startedAt", "completedAt", "createdAt", "updatedAt")
SELECT 'KHAREEF_2026', 'Khareef 2026', 'SURVEY', 'COMPLETED', MIN("createdAt"), CURRENT_TIMESTAMP,
       COALESCE(MIN("createdAt"), CURRENT_TIMESTAMP), CURRENT_TIMESTAMP
FROM "CampaignCustomer";

-- Its real delivery results, from the last survey message logged per phone.
UPDATE "CampaignCustomer" c
SET "sendStatus" = l."status"::"CampaignSendStatus",
    "sentAt" = CASE WHEN l."status" <> 'FAILED' THEN l."createdAt" END,
    "sendError" = CASE WHEN l."status" = 'FAILED' THEN l."error" END
FROM (
  SELECT DISTINCT ON ("to") "to", "status", "error", "createdAt"
  FROM "WhatsAppMessageLog"
  WHERE "templateName" IN ('ns_customer_survey', 'ns_customer_rating')
    AND "status" IN ('SENT', 'DELIVERED', 'READ', 'FAILED')
  ORDER BY "to", "createdAt" DESC
) l
WHERE c."campaignId" = 'KHAREEF_2026'
  AND l."to" = regexp_replace(c."phone", '[^0-9]', '', 'g');

-- AddForeignKey
ALTER TABLE "CampaignCustomer" ADD CONSTRAINT "CampaignCustomer_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
