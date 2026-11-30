"use client";
import { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import type { Trial } from "@/lib/trials";
import { BRAND_PIPELINES, INBOUND_WINDOW_DAYS } from "@/lib/rules";
import {
  useTrials, defaultRange, makeHelpers, BRAND_OPTIONS, brandShort, pct, fmtDate, daysBetween, thRow, chip, Card,
  SectionTitle, Note, Kpi, KpiRow, Segmented, FilterBar, RefreshButton, PageHeader, LoadState, Page, Body, DealLink,
  StagePill, type BrandFilter,
} from "./ui";

type RuleKind = "inbound" | "outbound" | "none";
const RULE_LABEL: Record<RuleKind, string> = { inbound: "Inbound lead deal", outbound: "Sales pipe deal", none: "No origin deal" };
const ruleOf = (t: Trial): RuleKind => t.origin?.kind ?? "none";

/** Disagrees with "Is this an Inbound Account?" */
function mismatch(t: Trial): boolean {
  if (t.inbound === "Yes") return ruleOf(t) !== "inbound";
  if (t.inbound === "No") return ruleOf(t) === "inbound";
  return false;
}

export default function LinkingRules() {
  const [range, setRange] = useState(defaultRange);
  const { data, loading, error, refresh } = useTrials(range);
  const h = useMemo(() => makeHelpers(data), [data]);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [cell, setCell] = useState<{ prop: string; rule: RuleKind } | null>(null);

  const trials = (data?.trials ?? []).filter((t) => (brand === "all" ? t.brand in BRAND_PIPELINES : t.brand === brand));
  const agree = trials.filter((t) => t.inbound !== "(not set)" && !mismatch(t)).length;
  const mismatches = trials.filter(mismatch);
  const multi = trials.filter((t) => {
    const p = BRAND_PIPELINES[t.brand];
    return p && t.linked.filter((l) => l.pipelineId === p.inbound).length > 1;
  }).length;

  const matrix = (["Yes", "No", "(not set)"] as const).map((prop) => ({
    prop,
    counts: (["inbound", "outbound", "none"] as RuleKind[]).map((rule) => ({ rule, n: trials.filter((t) => t.inbound === prop && ruleOf(t) === rule).length })),
  })).filter((r) => r.counts.some((c) => c.n));

  const list = cell ? trials.filter((t) => t.inbound === cell.prop && ruleOf(t) === cell.rule) : mismatches;

  /** Why the rule landed where it did, from the trial's linked inbound-pipeline deals. */
  function reason(t: Trial): string {
    const p = BRAND_PIPELINES[t.brand];
    if (!p) return "Brand has no inbound pipeline";
    const inb = t.linked.filter((l) => l.pipelineId === p.inbound);
    if (t.origin?.kind === "inbound") return `Inbound lead deal ${Math.round(t.origin.daysBeforeTrial ?? 0)}d before the trial (${t.origin.stage})`;
    if (!inb.length) return `No ${h.pipelineLabel.get(p.inbound)} deal linked`;
    const ages = inb.map((l) => daysBetween(l.createdAt, t.createdAt) ?? 0);
    if (ages.every((a) => a < -1)) return "Inbound lead deal created after the trial";
    return `Inbound lead deal is ${Math.round(Math.min(...ages.filter((a) => a >= -1)))}d older than the trial (window is ${INBOUND_WINDOW_DAYS}d)`;
  }

  return (
    <Page>
      <PageHeader
        title="Linking Rules"
        intro={<>How each Onboarding 2 trial is tied to the deal it came from, and how that compares with &ldquo;Is this an Inbound Account?&rdquo;. Use the review list to decide whether the rule or the field is right.</>}
      >
        <RefreshButton onClick={refresh} loading={loading} />
        <DateRangePicker value={range} onChange={setRange} />
      </PageHeader>

      <FilterBar>
        <Segmented label="AL/RS" value={brand} onChange={(v) => { setBrand(v as BrandFilter); setCell(null); }} options={BRAND_OPTIONS} />
      </FilterBar>

      <LoadState loading={loading} error={error} hasData={!!data} />

      {data && (
        <Body loading={loading}>
          <KpiRow>
            <Kpi label="Trials (AL + RS)" value={trials.length.toLocaleString()} />
            <Kpi label="Rule agrees with field" value={pct(agree, trials.length)} sub={`${agree.toLocaleString()} trials`} accent="#047857" />
            <Kpi label="To review" value={mismatches.length.toLocaleString()} sub="Field and rule disagree" accent={mismatches.length ? "#B45309" : undefined} />
            <Kpi label="Several inbound deals" value={multi.toLocaleString()} sub="Linked to 2+ lead deals; rule picks one" />
          </KpiRow>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 24, alignItems: "start" }}>
            <Card>
              <SectionTitle>The rules</SectionTitle>
              <ol style={{ margin: "12px 0 0", paddingLeft: 20, font: "500 12.5px/1.7 var(--font-sans)", color: "#334155" }}>
                <li>Trials are linked to other deals by HubSpot <b>deal-to-deal associations</b>.</li>
                <li>Only deals in the trial&apos;s own brand count. <b>Inbound:</b> Inbound Leads (AL), RS Inbound (RS). <b>Outbound:</b> AL Sales Pipe, RS Sales Pipe. They must be created no later than a day after the trial.</li>
                <li>An inbound lead deal created within <b>{INBOUND_WINDOW_DAYS} days</b> before the trial makes it inbound. Older ones are earlier leads that went nowhere.</li>
                <li>If there are several, duplicates and junk (Qualified Null, Bad/Spam Lead, Fake Info) lose, then Closed - Won wins, then the most recent.</li>
                <li>No inbound lead deal → the sales pipe deal, picked the same way. Neither → no origin deal.</li>
              </ol>
              <Note>Measured on Sep–Nov 2026 trials marked inbound: the lead deal was created a median 2 days before the trial, 90% within 46 days and 95% within 123. The window and stage rules live in lib/rules.ts.</Note>
            </Card>

            <Card>
              <SectionTitle>Field vs rule</SectionTitle>
              <Note>Rows are &ldquo;Is this an Inbound Account?&rdquo;; columns are the origin deal the rule found. Click a cell to list those trials.</Note>
              <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Inbound field</th>
                    {(["inbound", "outbound", "none"] as RuleKind[]).map((r) => <th key={r} className="pb-2 px-2 text-right">{RULE_LABEL[r]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row) => (
                    <tr key={row.prop} style={{ borderTop: "1px solid #F1F1F4" }}>
                      <td className="py-2 pr-3" style={{ fontWeight: 700 }}>{row.prop}</td>
                      {row.counts.map(({ rule, n }) => {
                        const bad = (row.prop === "Yes" && rule !== "inbound") || (row.prop === "No" && rule === "inbound");
                        const good = (row.prop === "Yes" && rule === "inbound") || (row.prop === "No" && rule !== "inbound");
                        const sel = cell?.prop === row.prop && cell?.rule === rule;
                        return (
                          <td key={rule} className="py-1 px-1 text-right">
                            <button disabled={!n} onClick={() => setCell(sel ? null : { prop: row.prop, rule })}
                              style={{ border: sel ? "2px solid var(--al-blue)" : "2px solid transparent", borderRadius: 8, padding: "6px 10px", minWidth: 64, cursor: n ? "pointer" : "default", font: "700 14px var(--font-sans)", background: !n ? "transparent" : bad ? "#FEF3C7" : good ? "#ECFDF5" : "#F1F5F9", color: !n ? "#cbd5e1" : bad ? "#B45309" : good ? "#047857" : "#475569" }}>
                              {n}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          <Card>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <SectionTitle>{cell ? `Field = ${cell.prop}, rule = ${RULE_LABEL[cell.rule]} (${list.length})` : `To review: field and rule disagree (${list.length})`}</SectionTitle>
              {cell && <button onClick={() => setCell(null)} style={chip("#0360E6", "#E6EFFD")}>Show disagreements ×</button>}
            </div>
            <div style={{ overflowX: "auto", marginTop: 12 }}>
              <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Trial</th>
                    <th className="pb-2 px-2">Created</th>
                    <th className="pb-2 px-2">AL/RS</th>
                    <th className="pb-2 px-2">Field</th>
                    <th className="pb-2 px-2">Status</th>
                    <th className="pb-2 px-2">Why the rule says this</th>
                    <th className="pb-2 pl-2">Linked lead / sales deals</th>
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, 300).map((t) => {
                    const p = BRAND_PIPELINES[t.brand];
                    const rel = t.linked.filter((l) => p && (l.pipelineId === p.inbound || l.pipelineId === p.outbound));
                    return (
                      <tr key={t.id} style={{ borderTop: "1px solid #F1F1F4", verticalAlign: "top" }}>
                        <td className="py-2 pr-3"><DealLink href={h.dealUrl(t.id)} strong>{t.name}</DealLink></td>
                        <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>{fmtDate(t.createdAt)}</td>
                        <td className="py-2 px-2">{brandShort(t.brand)}</td>
                        <td className="py-2 px-2" style={{ fontWeight: 700 }}>{t.inbound}</td>
                        <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}><StagePill t={t} h={h} /></td>
                        <td className="py-2 px-2" style={{ minWidth: 220 }}>{reason(t)}</td>
                        <td className="py-2 pl-2" style={{ minWidth: 240 }}>
                          {rel.length === 0 && <span style={{ color: "#cbd5e1" }}>—</span>}
                          {rel.map((l) => (
                            <div key={l.id} style={{ fontWeight: t.origin?.dealId === l.id ? 700 : 500 }}>
                              <DealLink href={h.dealUrl(l.id)}>{h.pipelineLabel.get(l.pipelineId)}</DealLink>
                              <span style={{ color: "#64748b" }}> · {l.stage} · {fmtDate(l.createdAt)}</span>
                              {t.origin?.dealId === l.id && <span style={{ ...chip("#047857", "#D1FAE5"), marginLeft: 6, padding: "0 6px", fontSize: 10 }}>origin</span>}
                            </div>
                          ))}
                        </td>
                      </tr>
                    );
                  })}
                  {list.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-gray-400">Nothing to review</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </Body>
      )}
    </Page>
  );
}
