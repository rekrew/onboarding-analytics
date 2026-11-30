"use client";
import { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import {
  useTrials, defaultRange, makeHelpers, BRAND_OPTIONS, INBOUND_OPTIONS, pct, fmtDays, daysBetween, median, thRow,
  Card, SectionTitle, Note, Kpi, KpiRow, Segmented, FilterBar, RefreshButton, PageHeader, LoadState, Page, Body, Bar,
  type BrandFilter, type InboundFilter,
} from "./ui";

interface Row {
  rep: string; trials: number; inbound: number; outbound: number; active: number;
  paid: number; stillPaid: number; lost: number; daysToPay: number[];
}
type SortKey = "rep" | "trials" | "inbound" | "outbound" | "active" | "paid" | "rate" | "stillPaid" | "lost" | "days";

export default function SalesmenPerformance() {
  const [range, setRange] = useState(defaultRange);
  const { data, loading, error, refresh } = useTrials(range);
  const h = useMemo(() => makeHelpers(data), [data]);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [inbound, setInbound] = useState<InboundFilter>("all");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "paid", desc: true });

  const trials = (data?.trials ?? []).filter((t) =>
    (brand === "all" || t.brand === brand) && (inbound === "all" || t.inbound === inbound));

  const rows = useMemo(() => {
    const m = new Map<string, Row>();
    for (const t of trials) {
      const r = m.get(t.salesRep) ?? { rep: t.salesRep, trials: 0, inbound: 0, outbound: 0, active: 0, paid: 0, stillPaid: 0, lost: 0, daysToPay: [] };
      r.trials++;
      if (t.inbound === "Yes") r.inbound++; else if (t.inbound === "No") r.outbound++;
      const g = h.groupOf(t);
      if (g === "active") r.active++;
      if (g === "paid") r.stillPaid++;
      if (g === "lost") r.lost++;
      if (t.datePaid) {
        r.paid++;
        const d = daysBetween(t.createdAt, t.datePaid);
        if (d != null && d >= 0) r.daysToPay.push(d);
      }
      m.set(t.salesRep, r);
    }
    const val = (r: Row): number | string => {
      switch (sort.key) {
        case "rep": return r.rep.toLowerCase();
        case "rate": return r.trials ? r.paid / r.trials : 0;
        case "days": return median(r.daysToPay) ?? Infinity;
        default: return r[sort.key];
      }
    };
    return [...m.values()].sort((a, b) => {
      const x = val(a), y = val(b);
      const c = x < y ? -1 : x > y ? 1 : 0;
      return sort.desc ? -c : c;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trials, h, sort]);

  const totalPaid = trials.filter((t) => t.datePaid).length;
  const allDays = trials.flatMap((t) => { const d = daysBetween(t.createdAt, t.datePaid); return d != null && d >= 0 ? [d] : []; });
  const maxPaid = Math.max(1, ...rows.map((r) => r.paid));
  const reps = rows.filter((r) => r.rep !== "(not set)").length;

  const Th = ({ k, children, left }: { k: SortKey; children: React.ReactNode; left?: boolean }) => (
    <th className={`pb-2 px-2 ${left ? "" : "text-right"}`}>
      <button onClick={() => setSort((s) => ({ key: k, desc: s.key === k ? !s.desc : k !== "rep" }))}
        style={{ border: 0, background: "none", padding: 0, font: "inherit", letterSpacing: "inherit", textTransform: "inherit", color: sort.key === k ? "var(--al-navy)" : "inherit", cursor: "pointer" }}>
        {children}{sort.key === k ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );

  return (
    <Page>
      <PageHeader
        title="Salesmen Performance"
        intro={<>Onboarding 2 trials created in the range, by the deal&apos;s Sales Rep: how many each opened, how many paid, and how fast.</>}
      >
        <RefreshButton onClick={refresh} loading={loading} />
        <DateRangePicker value={range} onChange={setRange} />
      </PageHeader>

      <FilterBar>
        <Segmented label="AL/RS" value={brand} onChange={(v) => setBrand(v as BrandFilter)} options={BRAND_OPTIONS} />
        <Segmented label="Inbound account?" value={inbound} onChange={(v) => setInbound(v as InboundFilter)} options={INBOUND_OPTIONS} />
      </FilterBar>

      <LoadState loading={loading} error={error} hasData={!!data} />

      {data && (
        <Body loading={loading}>
          <KpiRow>
            <Kpi label="Sales reps" value={String(reps)} sub="With at least one trial" />
            <Kpi label="Trials" value={trials.length.toLocaleString()} sub={`${range.startDate} → ${range.endDate}`} />
            <Kpi label="Paid" value={totalPaid.toLocaleString()} sub={`${pct(totalPaid, trials.length)} of trials have a Date Paid`} accent="#047857" />
            <Kpi label="Median trial → paid" value={fmtDays(median(allDays))} sub="Trial created to Date Paid" />
          </KpiRow>

          <Card>
            <SectionTitle>By sales rep</SectionTitle>
            <Note>
              Grouped by the trial&apos;s Sales Rep field. &ldquo;Paid&rdquo; = has a Date Paid (ever paid); &ldquo;Still paid&rdquo; = in the Paid stage now.
              A trial created in the range can pay later, so recent ranges undercount paid. Click a column to sort.
            </Note>
            <div style={{ overflowX: "auto" }}>
              <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)", whiteSpace: "nowrap" }}>
                <thead>
                  <tr style={thRow}>
                    <Th k="rep" left>Sales rep</Th>
                    <Th k="trials">Trials</Th>
                    <Th k="inbound">Inbound</Th>
                    <Th k="outbound">Not inbound</Th>
                    <Th k="active">In trial</Th>
                    <Th k="paid">Paid</Th>
                    <Th k="rate">Paid %</Th>
                    <Th k="stillPaid">Still paid</Th>
                    <Th k="lost">Lost</Th>
                    <Th k="days">Median days to pay</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.rep} style={{ borderTop: "1px solid #F1F1F4" }}>
                      <td className="py-2 px-2" style={{ minWidth: 170 }}>
                        <div style={{ fontWeight: 600, color: r.rep === "(not set)" ? "#94a3b8" : "var(--al-navy)" }}>{r.rep}</div>
                        <Bar value={r.paid} max={maxPaid} color="#10b981" />
                      </td>
                      <td className="py-2 px-2 text-right" style={{ fontWeight: 700 }}>{r.trials}</td>
                      <td className="py-2 px-2 text-right">{r.inbound || "—"}</td>
                      <td className="py-2 px-2 text-right">{r.outbound || "—"}</td>
                      <td className="py-2 px-2 text-right">{r.active || "—"}</td>
                      <td className="py-2 px-2 text-right" style={{ color: "#047857", fontWeight: 700 }}>{r.paid || "—"}</td>
                      <td className="py-2 px-2 text-right">{pct(r.paid, r.trials)}</td>
                      <td className="py-2 px-2 text-right">{r.stillPaid || "—"}</td>
                      <td className="py-2 px-2 text-right" style={{ color: "#B91C1C" }}>{r.lost || "—"}</td>
                      <td className="py-2 px-2 text-right">{fmtDays(median(r.daysToPay))}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && <tr><td colSpan={10} className="py-8 text-center text-gray-400">No trials</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </Body>
      )}
    </Page>
  );
}
