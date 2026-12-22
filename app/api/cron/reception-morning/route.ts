/**
 * 08:00 Oman (04:00 UTC, see vercel.json): each receptionist gets a summary of
 * the day in their buildings — arrivals, departures and late guests.
 */
import { MORNING_TYPE, planMorningSummaries, runReceptionAlert } from "@/lib/receptionAlerts";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export function GET(req: Request) {
  return runReceptionAlert(req, MORNING_TYPE, planMorningSummaries);
}
