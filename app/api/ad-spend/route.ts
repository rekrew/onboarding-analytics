import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/api-guard";
import { getAdSpend } from "@/lib/ad-spend";

export const maxDuration = 120;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  const denied = await guard();
  if (denied) return denied;

  const { searchParams } = request.nextUrl;
  const startDate = searchParams.get("startDate"), endDate = searchParams.get("endDate");
  if (!startDate || !endDate || !DAY.test(startDate) || !DAY.test(endDate)) {
    return NextResponse.json({ error: "startDate and endDate (YYYY-MM-DD) are required" }, { status: 400 });
  }
  try {
    return NextResponse.json(await getAdSpend(startDate, endDate, searchParams.get("fresh") === "1"));
  } catch (err: any) {
    console.error("ad-spend:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
