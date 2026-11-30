import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/api-guard";
import { getTrials } from "@/lib/trials";

export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const denied = await guard();
  if (denied) return denied;

  const { searchParams } = request.nextUrl;
  const startDate = searchParams.get("startDate");
  const endDate = searchParams.get("endDate");
  if (!startDate || !endDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return NextResponse.json({ error: "startDate and endDate (YYYY-MM-DD) are required" }, { status: 400 });
  }

  try {
    const data = await getTrials(
      new Date(startDate).getTime(),
      new Date(endDate + "T23:59:59.999Z").getTime(),
      searchParams.get("dateBy") === "paid" ? "paid" : "created",
      searchParams.get("fresh") === "1",
    );
    return NextResponse.json(data);
  } catch (err: any) {
    console.error("trials:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
