import { NextResponse } from "next/server";
import { getCurrentUser, visibleTabs } from "./auth";

/** Every tab reads these endpoints, so any visible tab is enough. Returns a 403 response, or null when allowed. */
export async function guard(): Promise<NextResponse | null> {
  const user = await getCurrentUser();
  return user && visibleTabs(user).length ? null : NextResponse.json({ error: "Not allowed" }, { status: 403 });
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function parseRange(sp: URLSearchParams): { startMs: number; endMs: number } | null {
  const s = sp.get("startDate"), e = sp.get("endDate");
  if (!s || !e || !DAY.test(s) || !DAY.test(e)) return null;
  return { startMs: new Date(s).getTime(), endMs: new Date(e + "T23:59:59.999Z").getTime() };
}
