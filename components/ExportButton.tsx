"use client";
import { useState } from "react";

/**
 * Downloads a CSV of `rows` from /api/export, which adds the account form's
 * deal ID, email and phone numbers, and WhatConverts leads for those.
 */
export default function ExportButton({ rows, name, label = "Export CSV" }: { rows: () => Record<string, string>[]; name: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function run() {
    const data = rows();
    if (!data.length) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/export", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, rows: data, whatconverts: true }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Export failed (${res.status})`);
      const note = decodeURIComponent(res.headers.get("X-Export-Note") ?? "");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `${name}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMsg(note || null);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <button onClick={run} disabled={busy}
        title="CSV with deal ID and HubSpot link, the account form's email and phone numbers, and matching WhatConverts leads"
        style={{ border: "1px solid #E2E8F0", background: "#fff", color: "var(--al-navy)", borderRadius: 8, padding: "5px 12px", font: "600 12.5px var(--font-sans)", cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1 }}>
        {busy ? "Exporting…" : label}
      </button>
      {msg && <span style={{ font: "500 11.5px var(--font-sans)", color: "#B45309", maxWidth: 360 }}>{msg}</span>}
    </span>
  );
}
