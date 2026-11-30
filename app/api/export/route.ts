import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/api-guard";
import { buildExport, type ExportRow } from "@/lib/export";

export const maxDuration = 300;

/** CSV of the given trial rows plus account-form email/phones and WhatConverts matches. */
export async function POST(request: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const rows: ExportRow[] = (Array.isArray(body?.rows) ? body.rows : [])
    .filter((r: any) => /^\d+$/.test(String(r?.id)) && typeof r?.createdAt === "string")
    .slice(0, 20_000)
    .map((r: any) => Object.fromEntries(Object.entries(r).map(([k, v]) => [String(k).slice(0, 60), String(v ?? "").slice(0, 500)])) as ExportRow);
  if (!rows.length) return NextResponse.json({ error: "Nothing to export" }, { status: 400 });
  try {
    const { csv, note } = await buildExport(rows, body.whatconverts !== false);
    return new NextResponse("﻿" + csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${String(body.name ?? "trials").replace(/[^\w-]+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv"`,
        "X-Export-Note": encodeURIComponent(note),
      },
    });
  } catch (err: any) {
    console.error("export:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
