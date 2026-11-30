import { NextRequest, NextResponse } from "next/server";
import { guard, parseRange } from "@/lib/api-guard";
import { getLeads } from "@/lib/leads";
import { getPortalInfo } from "@/lib/hubspot";

export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  const sp = request.nextUrl.searchParams;
  const range = parseRange(sp);
  if (!range) return NextResponse.json({ error: "startDate and endDate (YYYY-MM-DD) are required" }, { status: 400 });
  try {
    const [leads, portal] = await Promise.all([
      getLeads(
        range.startMs, range.endMs, sp.get("dateBy") === "won" ? "won" : "created",
        { withTrials: sp.get("trials") === "1", withLastCall: sp.get("lastCall") === "1" },
        sp.get("fresh") === "1",
      ),
      getPortalInfo(),
    ]);
    return NextResponse.json({ leads, portal, generatedAt: new Date().toISOString() });
  } catch (err: any) {
    console.error("leads:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
