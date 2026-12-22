/**
 * 10:00 Oman (06:00 UTC, see vercel.json): receptionists are reminded of
 * guests leaving today — or who should already have left — who still owe money.
 */
import { DUES_TYPE, planDuesReminders, runReceptionAlert } from "@/lib/receptionAlerts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export function GET(req: Request) {
  return runReceptionAlert(req, DUES_TYPE, planDuesReminders);
}
