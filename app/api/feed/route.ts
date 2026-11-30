import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/api-guard";
import { getFeed } from "@/lib/leads";
import { getPortalInfo } from "@/lib/hubspot";

export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  const sp = request.nextUrl.searchParams;
  const days = Math.min(7, Math.max(1, Number(sp.get("days")) || 1));
  try {
    const [items, portal] = await Promise.all([getFeed(days, sp.get("fresh") === "1"), getPortalInfo()]);
    return NextResponse.json({ items, portal, generatedAt: new Date().toISOString() });
  } catch (err: any) {
    console.error("feed:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
