"use client";
import { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import FixInboundAlert from "./FixInbound";
import ExportButton from "./ExportButton";
import type { Trial } from "@/lib/trials";
import { noOriginLabel } from "@/lib/rules";
import {
  useTrials, defaultRange, makeHelpers, GROUP_STYLE, STAGE_GROUP, BRAND_OPTIONS, INBOUND_OPTIONS, brandShort,
  pct, fmtDate, fmtRelative, thRow, chip, Card, SectionTitle, Kpi, KpiRow, Segmented, FilterBar, RefreshButton,
  PageHeader, LoadState, Page, Body, Bar, DealLink, StagePill, type BrandFilter, type InboundFilter,
} from "./ui";

const SEGMENTS = [
  { brand: "ANSWERING LEGAL", inbound: "Yes", label: "AL · Inbound" },
  { brand: "ANSWERING LEGAL", inbound: "No", label: "AL · Not inbound" },
  { brand: "RING SAVVY", inbound: "Yes", label: "RS · Inbound" },
  { brand: "RING SAVVY", inbound: "No", label: "RS · Not inbound" },
];
const segKey = (t: Trial) => {
  const s = SEGMENTS.find((x) => x.brand === t.brand && x.inbound === t.inbound);
  return s ? s.label : "Other brand";
};

export default function OnboardingTrials() {
  const [range, setRange] = useState(defaultRange);
  const { data, loading, error, refresh } = useTrials(range);
  const h = useMemo(() => makeHelpers(data), [data]);

  const [brand, setBrand] = useState<BrandFilter>("all");
  const [inbound, setInbound] = useState<InboundFilter>("all");
  const [segment, setSegment] = useState<string | null>(null);
  const [stageFilter, setStageFilter] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(50);

  // Each panel applies every filter except its own, so you can still see the
  // alternatives to what you clicked.
  type Skip = "segment" | "stage" | null;
  const filtered = (skip: Skip) => (data?.trials ?? []).filter((t) => {
    if (brand !== "all" && t.brand !== brand) return false;
    if (inbound !== "all" && t.inbound !== inbound) return false;
    if (skip !== "segment" && segment !== null && segKey(t) !== segment) return false;
    if (skip !== "stage" && stageFilter !== null && t.stageId !== stageFilter) return false;
    return true;
  });
  const all = filtered(null);
  const forSegment = filtered("segment");
  const forStage = filtered("stage");

  const segmentRows = useMemo(() => {
    const m = new Map<string, { n: number; active: number; paid: number; lost: number; origin: number }>();
    for (const s of [...SEGMENTS.map((x) => x.label), "Other brand"]) m.set(s, { n: 0, active: 0, paid: 0, lost: 0, origin: 0 });
    for (const t of forSegment) {
      const r = m.get(segKey(t))!;
      r.n++;
      const g = h.groupOf(t);
      if (g === "active") r.active++;
      if (g === "paid") r.paid++;
      if (g === "lost") r.lost++;
      if (t.origin) r.origin++;
    }
    return [...m.entries()].filter(([, r]) => r.n > 0);
  }, [forSegment, h]);

  const stageRows = (data?.stages ?? []).map((s) => ({ ...s, n: forStage.filter((t) => t.stageId === s.id).length }));

  const q = query.trim().toLowerCase();
  const tableRows = q ? all.filter((t) => t.name.toLowerCase().includes(q)) : all;

  const k = {
    total: all.length,
    inbound: all.filter((t) => t.inbound === "Yes").length,
    active: all.filter((t) => h.groupOf(t) === "active").length,
    paid: all.filter((t) => h.groupOf(t) === "paid").length,
    origin: all.filter((t) => t.origin).length,
  };

  const activeFilters: { label: string; clear: () => void }[] = [];
  if (segment !== null) activeFilters.push({ label: segment, clear: () => setSegment(null) });
  if (stageFilter !== null) activeFilters.push({ label: `Stage: ${h.stageLabel.get(stageFilter)}`, clear: () => setStageFilter(null) });

  return (
    <Page>
      <PageHeader
        title="Onboarding Trials"
        intro={<>Deals in the Onboarding 2 pipeline created in the selected range, split by AL/RS and inbound (its latest deal created before the trial is an inbound lead deal), with where each one is now and the deal it came from. The Fix-now list checks every trial in the range for an inbound field that doesn&apos;t match its lead deal.</>}
      >
        <RefreshButton onClick={refresh} loading={loading} />
        <DateRangePicker value={range} onChange={(r) => { setRange(r); setShown(50); }} />
      </PageHeader>

      <FilterBar>
        <Segmented label="AL/RS" value={brand} onChange={(v) => setBrand(v as BrandFilter)} options={BRAND_OPTIONS} />
        <Segmented label="Inbound account?" value={inbound} onChange={(v) => setInbound(v as InboundFilter)} options={INBOUND_OPTIONS} />
        {activeFilters.map((f) => (
          <button key={f.label} onClick={f.clear} style={chip("#0360E6", "#E6EFFD")} title="Clear filter">
            {f.label} <span aria-hidden="true" style={{ marginLeft: 4 }}>×</span>
          </button>
        ))}
      </FilterBar>

      <LoadState loading={loading} error={error} hasData={!!data} />

      {data && (
        <Body loading={loading}>
          <KpiRow>
            <Kpi label="Trials" value={k.total.toLocaleString()} sub={`${range.startDate} → ${range.endDate}`} />
            <Kpi label="Inbound accounts" value={k.inbound.toLocaleString()} sub={`${pct(k.inbound, k.total)} · inbound deal, WhatConverts lead, or rep's field (see Linking Rules)`} />
            <Kpi label="In trial now" value={k.active.toLocaleString()} sub={`${pct(k.active, k.total)} · In Trial + Extended`} />
            <Kpi label="Paid" value={k.paid.toLocaleString()} sub={`${pct(k.paid, k.total)} currently in Paid`} />
            <Kpi label="Origin deal found" value={k.origin.toLocaleString()} sub={`${pct(k.origin, k.total)} · see Linking Rules`} />
          </KpiRow>

          <FixInboundAlert trials={(data?.trials ?? []).filter((t) => brand === "all" || t.brand === brand)} h={h} rangeLabel={range.label} />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 24, alignItems: "start" }}>
            <Card>
              <SectionTitle>Where trials come from</SectionTitle>
              <div style={{ overflowX: "auto", marginTop: 14 }}>
                <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)", whiteSpace: "nowrap" }}>
                  <thead>
                    <tr style={thRow}>
                      <th className="pb-2 pr-3">AL/RS · Inbound?</th>
                      <th className="pb-2 px-2 text-right">Trials</th>
                      <th className="pb-2 px-2 text-right">In trial</th>
                      <th className="pb-2 px-2 text-right">Paid</th>
                      <th className="pb-2 px-2 text-right">Lost</th>
                      <th className="pb-2 pl-2 text-right" title="Share with an origin deal under the linking rules">Origin deal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {segmentRows.map(([key, r]) => {
                      const sel = segment === key;
                      const max = Math.max(1, ...segmentRows.map(([, x]) => x.n));
                      return (
                        <tr key={key} onClick={() => setSegment(sel ? null : key)} className="hover:bg-gray-50"
                          style={{ cursor: "pointer", borderTop: "1px solid #F1F1F4", background: sel ? "#E6EFFD" : undefined }}>
                          <td className="py-2 pr-3" style={{ minWidth: 130 }}>
                            <div style={{ color: "var(--al-navy)", fontWeight: 600 }}>{key}</div>
                            <Bar value={r.n} max={max} />
                          </td>
                          <td className="py-2 px-2 text-right" style={{ fontWeight: 700 }}>{r.n}</td>
                          <td className="py-2 px-2 text-right">{r.active || "—"}</td>
                          <td className="py-2 px-2 text-right" style={{ color: "#047857" }}>{r.paid ? `${r.paid} (${pct(r.paid, r.n)})` : "—"}</td>
                          <td className="py-2 px-2 text-right" style={{ color: "#B91C1C" }}>{r.lost || "—"}</td>
                          <td className="py-2 pl-2 text-right">{pct(r.origin, r.n)}</td>
                        </tr>
                      );
                    })}
                    {segmentRows.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-400">No trials</td></tr>}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card>
              <SectionTitle>Status in Onboarding 2</SectionTitle>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 14 }}>
                {stageRows.map((s) => {
                  const g = GROUP_STYLE[STAGE_GROUP[s.label] ?? "pending"];
                  const max = Math.max(1, ...stageRows.map((x) => x.n));
                  const sel = stageFilter === s.id;
                  return (
                    <button key={s.id} onClick={() => setStageFilter(sel ? null : s.id)} disabled={!s.n && !sel}
                      style={{ display: "grid", gridTemplateColumns: "170px 1fr 80px", alignItems: "center", gap: 10, padding: "4px 6px", border: 0, borderRadius: 6, background: sel ? "#E6EFFD" : "transparent", cursor: s.n ? "pointer" : "default", textAlign: "left", font: "500 12.5px var(--font-sans)", color: s.n ? "var(--al-navy)" : "#cbd5e1" }}>
                      <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.label}</span>
                      <span style={{ height: 14, borderRadius: 3, background: g.color, width: `${(s.n / max) * 100}%`, minWidth: s.n ? 3 : 0, opacity: 0.85 }} />
                      <span style={{ textAlign: "right", fontWeight: 700 }}>{s.n} <span style={{ fontWeight: 500, color: "#94a3b8" }}>{pct(s.n, forStage.length)}</span></span>
                    </button>
                  );
                })}
              </div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
                {Object.values(GROUP_STYLE).map((g) => (
                  <span key={g.label} style={{ display: "inline-flex", alignItems: "center", gap: 5, font: "500 11px var(--font-sans)", color: "#64748b" }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: g.color }} />{g.label}
                  </span>
                ))}
              </div>
            </Card>
          </div>

          <Card>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
              <SectionTitle>Trials ({tableRows.length.toLocaleString()})</SectionTitle>
              <span style={{ display: "inline-flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <ExportButton name="onboarding-trials" rows={() => tableRows.map((t) => ({
                id: t.id, createdAt: t.createdAt, Trial: t.name, "AL/RS": brandShort(t.brand), "Inbound?": t.inbound,
                "Inbound field": t.inboundField, Status: h.stageOf(t), "Sales rep": t.salesRep,
                "Origin deal": t.origin ? `${h.pipelineLabel.get(t.origin.pipelineId) ?? ""} · ${t.origin.stage}` : noOriginLabel(t),
                "Origin deal ID": t.origin?.dealId ?? "", "Origin deal created": t.origin?.createdAt?.slice(0, 10) ?? "",
                Channel: t.attribution?.channel ?? "", "Date paid": t.datePaid?.slice(0, 10) ?? "",
              }))} />
              <input value={query} onChange={(e) => { setQuery(e.target.value); setShown(50); }} placeholder="Search by name"
                className="border border-gray-200 rounded-lg px-3 py-1.5 bg-white focus:outline-none"
                style={{ font: "500 13px var(--font-sans)", width: 220 }} />
              </span>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Trial</th>
                    <th className="pb-2 px-2">Created</th>
                    <th className="pb-2 px-2">AL/RS</th>
                    <th className="pb-2 px-2">Inbound?</th>
                    <th className="pb-2 px-2">Onboarding 2 status</th>
                    <th className="pb-2 px-2">Origin deal</th>
                    <th className="pb-2 px-2">Channel</th>
                    <th className="pb-2 pl-2">Sales rep</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.slice(0, shown).map((t) => (
                    <tr key={t.id} style={{ borderTop: "1px solid #F1F1F4", verticalAlign: "top" }}>
                      <td className="py-2 pr-3" style={{ minWidth: 150 }}><DealLink href={h.dealUrl(t.id)} strong>{t.name}</DealLink></td>
                      <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>{fmtDate(t.createdAt)}</td>
                      <td className="py-2 px-2">{brandShort(t.brand)}</td>
                      <td className="py-2 px-2">{t.inbound}</td>
                      <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>
                        <StagePill t={t} h={h} />
                        {t.trialEnds && h.groupOf(t) === "active" && <div style={{ color: "#94a3b8", fontSize: 11, marginTop: 3 }}>ends {fmtDate(t.trialEnds)}</div>}
                      </td>
                      <td className="py-2 px-2" style={{ minWidth: 180 }}>
                        {t.origin ? (
                          <>
                            <DealLink href={h.dealUrl(t.origin.dealId)}>{h.pipelineLabel.get(t.origin.pipelineId)}</DealLink>
                            <div style={{ color: "#64748b", fontSize: 11.5 }}>{t.origin.stage} · {fmtRelative(t.origin.daysBeforeTrial)}</div>
                          </>
                        ) : t.streakImport
                          ? <span style={{ color: "#475569", fontWeight: 600 }} title="No deal in the 4 pipes; this trial was imported from Streak">Streak</span>
                          : <span style={{ color: "#B91C1C", fontWeight: 600 }}>None found</span>}
                      </td>
                      <td className="py-2 px-2" style={{ minWidth: 150 }}>
                        {t.attribution ? (
                          <>
                            <div style={{ fontWeight: 600 }}>{t.attribution.channel}{t.attribution.via === "whatconverts" && <span style={{ color: "#94a3b8", fontWeight: 500, fontSize: 11 }} title={t.wc ? `WhatConverts ${t.wc.lead.type} ${t.wc.lead.id}` : undefined}> · WhatConverts</span>}</div>
                            {t.attribution.detail && <div style={{ color: "#94a3b8", fontSize: 11, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={t.attribution.detail}>{t.attribution.detail}</div>}
                          </>
                        ) : <span style={{ color: "#cbd5e1" }}>{t.origin?.kind === "outbound" ? "Outbound" : "—"}</span>}
                      </td>
                      <td className="py-2 pl-2" style={{ whiteSpace: "nowrap" }}>{t.salesRep}</td>
                    </tr>
                  ))}
                  {tableRows.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-gray-400">No trials match these filters</td></tr>}
                </tbody>
              </table>
            </div>
            {tableRows.length > shown && (
              <button onClick={() => setShown((n) => n + 100)} className="mt-3 border border-gray-200 rounded-lg px-3 py-1.5 bg-white hover:bg-gray-50"
                style={{ font: "600 12.5px var(--font-sans)", color: "var(--al-navy)", cursor: "pointer" }}>
                Show more ({(tableRows.length - shown).toLocaleString()} left)
              </button>
            )}
          </Card>

          <p style={{ font: "500 11px var(--font-sans)", color: "#94a3b8", margin: 0 }}>
            Updated {new Date(data.generatedAt).toLocaleString()} · cached for 10 minutes
          </p>
        </Body>
      )}
    </Page>
  );
}
