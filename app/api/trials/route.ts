import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, visibleTabs } from "@/lib/auth";
import { getTrials } from "@/lib/trials";

export const maxDuration = 300;

export async function GET(request: NextRequest) {
  // Every tab reads this endpoint, so any visible tab is enough.
  const user = await getCurrentUser();
  if (!user || visibleTabs(user).length === 0) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }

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
