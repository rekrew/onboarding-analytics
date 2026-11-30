import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/api-guard";
import { getDealHistories } from "@/lib/review";

export const maxDuration = 60;

/** Calls, notes and meetings on one deal, newest first. */
export async function GET(request: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!/^\d+$/.test(id)) return NextResponse.json({ error: "Bad deal id" }, { status: 400 });
  try {
    const items = (await getDealHistories([id])).get(id) ?? [];
    return NextResponse.json({ items });
  } catch (err: any) {
    console.error("deal-history:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
