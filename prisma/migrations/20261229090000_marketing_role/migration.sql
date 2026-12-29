-- New staff role for the marketing team: WhatsApp campaigns and the message
-- log only (enforced in code via lib/marketing/permissions.ts). Adding an enum
-- value does not rewrite the table.

-- AlterEnum
ALTER TYPE "StaffRole" ADD VALUE 'MARKETING';
