import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/api-guard";
import { summarizeRep, type ReviewDeal } from "@/lib/review";

export const maxDuration = 300;

/** Claude's read of a rep's flagged deals, for the sales manager. Sends nothing anywhere. */
export async function POST(request: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "ANTHROPIC_API_KEY is not set" }, { status: 500 });
  const body = await request.json().catch(() => null);
  const rep = typeof body?.rep === "string" ? body.rep.slice(0, 100) : "";
  const deals: ReviewDeal[] = Array.isArray(body?.deals) ? body.deals.filter((d: any) => /^\d+$/.test(String(d?.id))).slice(0, 60) : [];
  if (!rep || !deals.length) return NextResponse.json({ error: "Need a rep and at least one deal" }, { status: 400 });
  try {
    const summary = await summarizeRep(rep, deals, body.fresh === true);
    return NextResponse.json(summary);
  } catch (err: any) {
    console.error("rep-review:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
