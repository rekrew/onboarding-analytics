import { NextRequest, NextResponse } from "next/server";
import { userWithTab } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * Deals marked resolved on a review list, stored in Supabase
 * (supabase/migrations/onboarding_0001_resolved.sql). RLS repeats the tab check.
 */
const LISTS = new Set(["inbound-field"]);
const TABLE = "onboarding_resolved";

export interface Resolved { dealId: string; note: string; by: string | null; at: string }

function missingTable(err: { code?: string; message?: string } | null) {
  return !!err && (err.code === "42P01" || err.code === "PGRST205" || /onboarding_resolved/.test(err.message ?? ""));
}
const setupError = NextResponse.json(
  { error: "Resolving needs the onboarding_resolved table. Run supabase/migrations/onboarding_0001_resolved.sql in Supabase's SQL Editor.", setup: true },
  { status: 503 },
);

export async function GET(request: NextRequest) {
  if (!(await userWithTab("onboarding-trials"))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const list = request.nextUrl.searchParams.get("list") ?? "";
  if (!LISTS.has(list)) return NextResponse.json({ error: "Unknown list" }, { status: 400 });
  const supabase = await createClient();
  const { data, error } = await supabase.from(TABLE).select("deal_id, note, resolved_by_email, resolved_at").eq("list", list);
  if (missingTable(error)) return setupError;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const items: Resolved[] = (data ?? []).map((r) => ({ dealId: r.deal_id, note: r.note, by: r.resolved_by_email, at: r.resolved_at }));
  return NextResponse.json({ items });
}

export async function POST(request: NextRequest) {
  const me = await userWithTab("onboarding-trials");
  if (!me) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const body = await request.json().catch(() => null);
  const list = String(body?.list ?? ""), dealId = String(body?.dealId ?? "");
  const note = String(body?.note ?? "").slice(0, 500);
  if (!LISTS.has(list) || !/^\d+$/.test(dealId)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const supabase = await createClient();
  const { error } = await supabase.from(TABLE).upsert({ list, deal_id: dealId, note, resolved_by_email: me.email, resolved_at: new Date().toISOString() });
  if (missingTable(error)) return setupError;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, item: { dealId, note, by: me.email, at: new Date().toISOString() } satisfies Resolved });
}

export async function DELETE(request: NextRequest) {
  if (!(await userWithTab("onboarding-trials"))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const body = await request.json().catch(() => null);
  const list = String(body?.list ?? ""), dealId = String(body?.dealId ?? "");
  if (!LISTS.has(list) || !/^\d+$/.test(dealId)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const supabase = await createClient();
  const { error } = await supabase.from(TABLE).delete().eq("list", list).eq("deal_id", dealId);
  if (missingTable(error)) return setupError;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
