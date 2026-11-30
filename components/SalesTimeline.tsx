"use client";
import { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import type { Trial } from "@/lib/trials";
import {
  useTrials, defaultRange, makeHelpers, BRAND_OPTIONS, INBOUND_OPTIONS, brandShort, pct, fmtDays, fmtDate, daysBetween,
  median, thRow, Card, SectionTitle, Note, Kpi, KpiRow, Segmented, FilterBar, RefreshButton, PageHeader, LoadState,
  Page, Body, Bar, DealLink, type BrandFilter, type InboundFilter,
} from "./ui";

const BUCKETS: { label: string; max: number }[] = [
  { label: "0–7 days", max: 7 }, { label: "8–14", max: 14 }, { label: "15–30", max: 30 },
  { label: "31–60", max: 60 }, { label: "61–90", max: 90 }, { label: "91–180", max: 180 }, { label: "180+", max: Infinity },
];

type Measure = "leadToPaid" | "trialToPaid" | "leadToTrial";
const MEASURES: { v: Measure; l: string }[] = [
  { v: "leadToPaid", l: "Lead → paid" }, { v: "trialToPaid", l: "Trial → paid" }, { v: "leadToTrial", l: "Lead → trial" },
];

function spans(t: Trial) {
  const lead = t.origin?.createdAt ?? null;
  const pos = (n: number | null) => (n != null && n >= -1 ? Math.max(0, n) : null);
  return {
    leadToTrial: pos(daysBetween(lead, t.createdAt)),
    trialToPaid: pos(daysBetween(t.createdAt, t.datePaid)),
    leadToPaid: pos(daysBetween(lead, t.datePaid)),
  };
}

export default function SalesTimeline() {
  const [range, setRange] = useState(defaultRange);
  const { data, loading, error, refresh } = useTrials(range, "paid");
  const h = useMemo(() => makeHelpers(data), [data]);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [inbound, setInbound] = useState<InboundFilter>("Yes");
  const [measure, setMeasure] = useState<Measure>("leadToPaid");
  const [shown, setShown] = useState(50);

  const paid = (data?.trials ?? []).filter((t) =>
    t.datePaid && (brand === "all" || t.brand === brand) && (inbound === "all" || t.inbound === inbound));
  const withSpans = paid.map((t) => ({ t, s: spans(t) }));
  const col = (m: Measure) => withSpans.flatMap(({ s }) => (s[m] != null ? [s[m]!] : []));

  const dist = BUCKETS.map((b, i) => {
    const lo = i ? BUCKETS[i - 1].max : -Infinity;
    return { ...b, n: col(measure).filter((d) => d > lo && d <= b.max).length };
  });
  const maxDist = Math.max(1, ...dist.map((d) => d.n));

  const months = useMemo(() => [...new Set(paid.map((t) => t.datePaid!.slice(0, 7)))].sort(), [paid]);

  const reps = useMemo(() => {
    const m = new Map<string, { rep: string; n: number; byMonth: Record<string, number>; l2t: number[]; t2p: number[]; l2p: number[] }>();
    for (const { t, s } of withSpans) {
      const r = m.get(t.salesRep) ?? { rep: t.salesRep, n: 0, byMonth: {}, l2t: [], t2p: [], l2p: [] };
      r.n++;
      const mo = t.datePaid!.slice(0, 7);
      r.byMonth[mo] = (r.byMonth[mo] || 0) + 1;
      if (s.leadToTrial != null) r.l2t.push(s.leadToTrial);
      if (s.trialToPaid != null) r.t2p.push(s.trialToPaid);
      if (s.leadToPaid != null) r.l2p.push(s.leadToPaid);
      m.set(t.salesRep, r);
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withSpans]);
  const maxRep = Math.max(1, ...reps.map((r) => r.n));

  const monthLabel = (m: string) => new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "2-digit" });

  return (
    <Page>
      <PageHeader
        title="Sales Timeline"
        intro={<>Accounts with a Date Paid in the range: how long they took from the lead deal to the trial to paying, and paid accounts per sales rep.</>}
      >
        <RefreshButton onClick={refresh} loading={loading} />
        <DateRangePicker value={range} onChange={(r) => { setRange(r); setShown(50); }} />
      </PageHeader>

      <FilterBar>
        <Segmented label="AL/RS" value={brand} onChange={(v) => setBrand(v as BrandFilter)} options={BRAND_OPTIONS} />
        <Segmented label="Inbound account?" value={inbound} onChange={(v) => setInbound(v as InboundFilter)} options={INBOUND_OPTIONS} />
      </FilterBar>

      <LoadState loading={loading} error={error} hasData={!!data} />

      {data && (
        <Body loading={loading}>
          <KpiRow>
            <Kpi label="Paid accounts" value={paid.length.toLocaleString()} sub={`Date Paid ${range.startDate} → ${range.endDate}`} accent="#047857" />
            <Kpi label="Median lead → trial" value={fmtDays(median(col("leadToTrial")))} sub="Origin deal created to trial created" />
            <Kpi label="Median trial → paid" value={fmtDays(median(col("trialToPaid")))} sub="Trial created to Date Paid" />
            <Kpi label="Median lead → paid" value={fmtDays(median(col("leadToPaid")))} sub={`${pct(col("leadToPaid").length, paid.length)} have an origin deal`} />
          </KpiRow>

          {inbound !== "Yes" && (
            <Note>
              For accounts that aren&apos;t inbound, the &ldquo;lead&rdquo; is the AL/RS Sales Pipe deal, which can sit in a lead pool long before anyone calls it, so lead-based times run long.
            </Note>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 24, alignItems: "start" }}>
            <Card>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <SectionTitle>How long it takes</SectionTitle>
                <Segmented label="" value={measure} onChange={(v) => setMeasure(v as Measure)} options={MEASURES} />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 16 }}>
                {dist.map((d) => (
                  <div key={d.label} style={{ display: "grid", gridTemplateColumns: "80px 1fr 80px", gap: 10, alignItems: "center", font: "500 12.5px var(--font-sans)" }}>
                    <span style={{ color: "var(--al-navy)" }}>{d.label}</span>
                    <span style={{ height: 16, borderRadius: 3, background: "var(--al-blue)", opacity: 0.8, width: `${(d.n / maxDist) * 100}%`, minWidth: d.n ? 3 : 0 }} />
                    <span style={{ textAlign: "right", fontWeight: 700 }}>{d.n} <span style={{ fontWeight: 500, color: "#94a3b8" }}>{pct(d.n, col(measure).length)}</span></span>
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <SectionTitle>By sales rep</SectionTitle>
              <div style={{ overflowX: "auto", marginTop: 14 }}>
                <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)", whiteSpace: "nowrap" }}>
                  <thead>
                    <tr style={thRow}>
                      <th className="pb-2 pr-3">Sales rep</th>
                      <th className="pb-2 px-2 text-right">Paid</th>
                      <th className="pb-2 px-2 text-right">Lead → trial</th>
                      <th className="pb-2 px-2 text-right">Trial → paid</th>
                      <th className="pb-2 pl-2 text-right">Lead → paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reps.map((r) => (
                      <tr key={r.rep} style={{ borderTop: "1px solid #F1F1F4" }}>
                        <td className="py-1.5 pr-3" style={{ minWidth: 150 }}>
                          <div style={{ fontWeight: 600, color: r.rep === "(not set)" ? "#94a3b8" : "var(--al-navy)" }}>{r.rep}</div>
                          <Bar value={r.n} max={maxRep} color="#10b981" />
                        </td>
                        <td className="py-1.5 px-2 text-right" style={{ fontWeight: 700, color: "#047857" }}>{r.n}</td>
                        <td className="py-1.5 px-2 text-right">{fmtDays(median(r.l2t))}</td>
                        <td className="py-1.5 px-2 text-right">{fmtDays(median(r.t2p))}</td>
                        <td className="py-1.5 pl-2 text-right">{fmtDays(median(r.l2p))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Note>Medians, in days.</Note>
            </Card>
          </div>

          {months.length > 1 && (
            <Card>
              <SectionTitle>Paid accounts per rep by month</SectionTitle>
              <div style={{ overflowX: "auto", marginTop: 14 }}>
                <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)", whiteSpace: "nowrap" }}>
                  <thead>
                    <tr style={thRow}>
                      <th className="pb-2 pr-3">Sales rep</th>
                      {months.map((m) => <th key={m} className="pb-2 px-2 text-right">{monthLabel(m)}</th>)}
                      <th className="pb-2 pl-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reps.map((r) => (
                      <tr key={r.rep} style={{ borderTop: "1px solid #F1F1F4" }}>
                        <td className="py-1.5 pr-3" style={{ fontWeight: 600 }}>{r.rep}</td>
                        {months.map((m) => <td key={m} className="py-1.5 px-2 text-right" style={{ color: r.byMonth[m] ? "var(--al-navy)" : "#cbd5e1" }}>{r.byMonth[m] || "—"}</td>)}
                        <td className="py-1.5 pl-2 text-right" style={{ fontWeight: 700 }}>{r.n}</td>
                      </tr>
                    ))}
                    <tr style={{ borderTop: "2px solid #E6E6EA" }}>
                      <td className="py-1.5 pr-3" style={{ fontWeight: 700 }}>Total</td>
                      {months.map((m) => <td key={m} className="py-1.5 px-2 text-right" style={{ fontWeight: 700 }}>{paid.filter((t) => t.datePaid!.startsWith(m)).length}</td>)}
                      <td className="py-1.5 pl-2 text-right" style={{ fontWeight: 700 }}>{paid.length}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card>
            <SectionTitle>Paid accounts ({paid.length})</SectionTitle>
            <div style={{ overflowX: "auto", marginTop: 12 }}>
              <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)", whiteSpace: "nowrap" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Account</th>
                    <th className="pb-2 px-2">AL/RS</th>
                    <th className="pb-2 px-2">Sales rep</th>
                    <th className="pb-2 px-2">Lead</th>
                    <th className="pb-2 px-2">Trial</th>
                    <th className="pb-2 px-2">Paid</th>
                    <th className="pb-2 px-2 text-right">Lead → trial</th>
                    <th className="pb-2 px-2 text-right">Trial → paid</th>
                    <th className="pb-2 pl-2 text-right">Lead → paid</th>
                  </tr>
                </thead>
                <tbody>
                  {[...withSpans].sort((a, b) => b.t.datePaid!.localeCompare(a.t.datePaid!)).slice(0, shown).map(({ t, s }) => (
                    <tr key={t.id} style={{ borderTop: "1px solid #F1F1F4" }}>
                      <td className="py-1.5 pr-3"><DealLink href={h.dealUrl(t.id)} strong>{t.name}</DealLink></td>
                      <td className="py-1.5 px-2">{brandShort(t.brand)}</td>
                      <td className="py-1.5 px-2">{t.salesRep}</td>
                      <td className="py-1.5 px-2">{t.origin ? <DealLink href={h.dealUrl(t.origin.dealId)}>{fmtDate(t.origin.createdAt)}</DealLink> : "—"}</td>
                      <td className="py-1.5 px-2">{fmtDate(t.createdAt)}</td>
                      <td className="py-1.5 px-2">{fmtDate(t.datePaid)}</td>
                      <td className="py-1.5 px-2 text-right">{fmtDays(s.leadToTrial)}</td>
                      <td className="py-1.5 px-2 text-right">{fmtDays(s.trialToPaid)}</td>
                      <td className="py-1.5 pl-2 text-right" style={{ fontWeight: 700 }}>{fmtDays(s.leadToPaid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {paid.length > shown && (
              <button onClick={() => setShown((n) => n + 100)} className="mt-3 border border-gray-200 rounded-lg px-3 py-1.5 bg-white hover:bg-gray-50"
                style={{ font: "600 12.5px var(--font-sans)", color: "var(--al-navy)", cursor: "pointer" }}>
                Show more ({(paid.length - shown).toLocaleString()} left)
              </button>
            )}
          </Card>
        </Body>
      )}
    </Page>
  );
}
