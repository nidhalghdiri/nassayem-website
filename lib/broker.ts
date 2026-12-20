/**
 * Broker helpers shared by the /new-broker form and the retry cron.
 */

import prisma from "@/lib/prisma";
import { isBrokerSuiteletConfigured, pushBrokerToNetsuite } from "@/lib/netsuite";

/** After this many failed pushes the cron stops retrying (visible in admin). */
export const MAX_BROKER_SYNC_ATTEMPTS = 10;

/**
 * Sends one broker to NetSuite and records the outcome. Never throws: the
 * broker is already saved in our database.
 */
export async function syncBrokerToNetsuite(id: string): Promise<boolean> {
  // Not set up yet: stay PENDING so the cron sends it once it is.
  if (!isBrokerSuiteletConfigured()) return false;
  const row = await prisma.broker.findUnique({ where: { id } });
  if (!row || !row.active || row.nsSyncStatus === "SYNCED") return false;
  const sentAt = row.updatedAt;

  let result: Awaited<ReturnType<typeof pushBrokerToNetsuite>>;
  try {
    result = await pushBrokerToNetsuite({ websiteId: row.id, name: row.name, phone: row.phone });
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  // Only record the outcome if the broker didn't change while we were
  // sending: a newer sign-up reset it to PENDING and must be sent again.
  await prisma.broker.updateMany({
    where: { id, updatedAt: sentAt },
    data: result.ok
      ? {
          nsSyncStatus: "SYNCED",
          netsuiteId: result.netsuiteId,
          nsSyncError: null,
          nsSyncedAt: new Date(),
          nsSyncAttempts: 0,
        }
      : {
          nsSyncStatus: "FAILED",
          nsSyncError: result.error.slice(0, 1000),
          nsSyncAttempts: { increment: 1 },
        },
  });
  return result.ok;
}
