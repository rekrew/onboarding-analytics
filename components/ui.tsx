"use client";
import React, { useEffect, useState } from "react";
import type { DateRange } from "./DateRangePicker";
import type { Trial, TrialsResponse, DateBy } from "@/lib/trials";

// ── Data ─────────────────────────────────────────────────────────────────────

/** Trials for a range; the server caches each range for 10 minutes. */
export function useTrials(range: DateRange, dateBy: DateBy = "created") {
  const [data, setData] = useState<TrialsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/trials?startDate=${range.startDate}&endDate=${range.endDate}&dateBy=${dateBy}${reload ? "&fresh=1" : ""}`)
      .then((r) => r.json())
      .then((d) => { if (d.error) throw new Error(d.error); if (!cancelled) setData(d); })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [range.startDate, range.endDate, dateBy, reload]);

  return { data, loading, error, refresh: () => setReload((n) => n + 1) };
}

/** GET a JSON endpoint; `refresh` re-fetches with fresh=1 to skip the server cache. */
export function useApi<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(url + (reload ? `${url.includes("?") ? "&" : "?"}fresh=1` : ""))
      .then((r) => r.json())
      .then((d) => { if (d.error) throw new Error(d.error); if (!cancelled) setData(d); })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [url, reload]);
  return { data, loading, error, refresh: () => setReload((n) => n + 1) };
}

export function dealLinkFor(portal: { portalId: number | null; uiDomain: string } | undefined) {
  return (id: string) => (portal?.portalId ? `https://${portal.uiDomain}/contacts/${portal.portalId}/record/0-3/${id}` : undefined);
}

export function defaultRange(): DateRange {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 2);
  return { startDate: d.toISOString().split("T")[0], endDate: new Date().toISOString().split("T")[0], label: "Last 3 Months" };
}

// ── Trial helpers ────────────────────────────────────────────────────────────

export type StageGroup = "pending" | "active" | "converting" | "paid" | "lost";
export const STAGE_GROUP: Record<string, StageGroup> = {
  "Needs To Be Opened": "pending", "Pending - Salesmen": "pending", "Pending - TelCom": "pending", "Pending - Support": "pending",
  "In Trial": "active", "Extended Trial": "active",
  "Needs To Pay": "converting", "Pitched Deal": "converting", "Pending Billing": "converting",
  "Paid": "paid",
  "Pending Deactivation": "lost", "Never Started": "lost", "Deadbeat Tried Service": "lost", "Canceled": "lost", "WOOD": "lost",
};
export const GROUP_STYLE: Record<StageGroup, { color: string; bg: string; label: string }> = {
  pending:    { color: "#64748b", bg: "#F1F5F9", label: "Not started" },
  active:     { color: "#0360E6", bg: "#E6EFFD", label: "In trial" },
  converting: { color: "#B45309", bg: "#FEF3C7", label: "Converting" },
  paid:       { color: "#047857", bg: "#D1FAE5", label: "Paid" },
  lost:       { color: "#B91C1C", bg: "#FEE2E2", label: "Lost" },
};

export function makeHelpers(data: TrialsResponse | null) {
  const stageLabel = new Map((data?.stages ?? []).map((s) => [s.id, s.label]));
  const pipelineLabel = new Map((data?.pipelines ?? []).map((p) => [p.id, p.label]));
  const stageOf = (t: Trial) => stageLabel.get(t.stageId) ?? t.stageId;
  const groupOf = (t: Trial): StageGroup => STAGE_GROUP[stageOf(t)] ?? "pending";
  const dealUrl = (id: string) =>
    data?.portal.portalId ? `https://${data.portal.uiDomain}/contacts/${data.portal.portalId}/record/0-3/${id}` : undefined;
  return { stageLabel, pipelineLabel, stageOf, groupOf, dealUrl };
}

export const BRAND_SHORT: Record<string, string> = {
  "ANSWERING LEGAL": "AL", "RING SAVVY": "RS", "ANSWERING REAL ESTATE": "ARE", AIRI: "AIRI",
};
export const brandShort = (b: string) => BRAND_SHORT[b] ?? b;

export type BrandFilter = "all" | "ANSWERING LEGAL" | "RING SAVVY";
export const BRAND_OPTIONS = [
  { v: "all", l: "All" }, { v: "ANSWERING LEGAL", l: "Answering Legal" }, { v: "RING SAVVY", l: "Ring Savvy" },
];
export type InboundFilter = "all" | "Yes" | "No";
export const INBOUND_OPTIONS = [{ v: "all", l: "All" }, { v: "Yes", l: "Yes" }, { v: "No", l: "No" }];

export const DAY = 86_400_000;
export const daysBetween = (a: string | null | undefined, b: string | null | undefined) =>
  a && b ? (new Date(b.length === 10 ? b + "T12:00:00Z" : b).getTime() - new Date(a.length === 10 ? a + "T12:00:00Z" : a).getTime()) / DAY : null;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");
export const fmtDays = (n: number | null) => (n == null ? "—" : `${Math.round(n)}d`);
/** "3d before" / "2d after" / "same day" for a deal's timing relative to its trial. */
export const fmtRelative = (daysBefore: number | null) =>
  daysBefore == null ? "—" : Math.abs(daysBefore) < 0.5 ? "same day" : `${Math.round(Math.abs(daysBefore))}d ${daysBefore > 0 ? "before" : "after"}`;
export const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s.length === 10 ? s + "T12:00:00Z" : s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" }) : "—";

// ── Components ───────────────────────────────────────────────────────────────

export const thRow: React.CSSProperties = { font: "600 10.5px var(--font-sans)", letterSpacing: "0.06em", textTransform: "uppercase", color: "#94a3b8" };

export function chip(color: string, bg: string): React.CSSProperties {
  return { display: "inline-flex", alignItems: "center", background: bg, color, borderRadius: 999, padding: "2px 9px", font: "600 11.5px var(--font-sans)", border: 0, cursor: "inherit", whiteSpace: "nowrap" };
}

export function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ background: "#fff", borderRadius: 12, border: "1px solid var(--border-subtle)", boxShadow: "var(--shadow-card)", padding: 20, ...style }}>
      {children}
    </div>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ display: "inline-block", width: 9, height: 9, background: "var(--al-teal)", borderRadius: 2, transform: "rotate(45deg)", flexShrink: 0 }} />
      <span style={{ font: "700 11px/1 var(--font-sans)", letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--al-blue)" }}>{children}</span>
    </div>
  );
}

export function Note({ children }: { children: React.ReactNode }) {
  return <p style={{ margin: "6px 0 12px", font: "500 12px/1.55 var(--font-sans)", color: "#64748b" }}>{children}</p>;
}

export function Kpi({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <Card>
      <div style={{ font: "600 11px var(--font-sans)", letterSpacing: "0.04em", textTransform: "uppercase", color: "#64748b" }}>{label}</div>
      <div style={{ font: "800 30px/1.1 var(--font-sans)", color: accent ?? "var(--al-navy)", marginTop: 6, letterSpacing: "-0.02em" }}>{value}</div>
      {sub && <div style={{ font: "500 11.5px var(--font-sans)", color: "#94a3b8", marginTop: 4 }}>{sub}</div>}
    </Card>
  );
}

export function KpiRow({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 16 }}>{children}</div>;
}

export function Segmented({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { v: string; l: string }[] }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ font: "600 11px var(--font-sans)", letterSpacing: "0.04em", textTransform: "uppercase", color: "#64748b" }}>{label}</span>
      <div style={{ display: "inline-flex", background: "#fff", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: 2 }}>
        {options.map((o) => (
          <button key={o.v} onClick={() => onChange(o.v)}
            style={{ border: 0, borderRadius: 6, padding: "4px 10px", cursor: "pointer", font: "600 12px var(--font-sans)", background: value === o.v ? "var(--al-navy)" : "transparent", color: value === o.v ? "#fff" : "var(--al-navy)" }}>
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FilterBar({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>{children}</div>;
}

export function RefreshButton({ onClick, loading }: { onClick: () => void; loading: boolean }) {
  return (
    <button onClick={onClick} disabled={loading}
      className="border border-gray-200 rounded-lg px-3 py-1.5 bg-white shadow-sm hover:bg-gray-50"
      style={{ font: "600 13px var(--font-sans)", color: "var(--al-navy)", cursor: loading ? "wait" : "pointer" }}
      title="Fetch fresh data from HubSpot (otherwise cached for 10 minutes)">
      Refresh
    </button>
  );
}

export function PageHeader({ title, intro, children }: { title: string; intro: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
      <div style={{ maxWidth: 760 }}>
        <h1 style={{ font: "700 28px/1.15 var(--font-sans)", color: "var(--al-navy)", letterSpacing: "-0.02em", margin: "0 0 8px" }}>{title}</h1>
        <p style={{ margin: 0, font: "500 13px/1.5 var(--font-sans)", color: "#64748b" }}>{intro}</p>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>{children}</div>
    </div>
  );
}

export function LoadState({ loading, error, hasData }: { loading: boolean; error: string | null; hasData: boolean }) {
  if (error) return <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-5 text-sm">{error}</div>;
  if (loading && !hasData) {
    return (
      <Card>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, height: 160, color: "#64748b", font: "500 13px var(--font-sans)" }}>
          <div className="animate-spin rounded-full h-6 w-6 border-b-2" style={{ borderColor: "var(--al-blue)" }} />
          Loading trials, linked deals and attribution from HubSpot…
        </div>
      </Card>
    );
  }
  return null;
}

export function Page({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 24, paddingBottom: 64 }}>{children}</div>;
}

export function Body({ loading, children }: { loading: boolean; children: React.ReactNode }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: 24, opacity: loading ? 0.5 : 1, transition: "opacity 150ms" }}>{children}</div>;
}

export function Bar({ value, max, color = "var(--al-teal)" }: { value: number; max: number; color?: string }) {
  return <div style={{ height: 4, borderRadius: 2, background: color, width: `${max ? (value / max) * 100 : 0}%`, marginTop: 3, opacity: 0.75 }} />;
}

export function DealLink({ href, children, strong }: { href?: string; children: React.ReactNode; strong?: boolean }) {
  return href
    ? <a href={href} target="_blank" rel="noreferrer" style={{ color: strong ? "var(--al-blue)" : "var(--al-navy)", fontWeight: 600 }}>{children}</a>
    : <span style={{ fontWeight: 600 }}>{children}</span>;
}

export function StagePill({ t, h }: { t: Trial; h: ReturnType<typeof makeHelpers> }) {
  const g = GROUP_STYLE[h.groupOf(t)];
  return <span style={chip(g.color, g.bg)}>{h.stageOf(t)}</span>;
}
