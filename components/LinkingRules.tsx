"use client";
import { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import type { Trial } from "@/lib/trials";
import { CHECKED_BRANDS, ORIGIN_PIPELINES, originCandidates, skipsLost, LOST_STAGE, createdBefore } from "@/lib/rules";
import {
  useTrials, defaultRange, makeHelpers, BRAND_OPTIONS, brandShort, pct, fmtDate, fmtRelative, thRow, chip, Card,
  SectionTitle, Note, Kpi, KpiRow, Segmented, FilterBar, RefreshButton, PageHeader, LoadState, Page, Body, DealLink,
  StagePill, type BrandFilter,
} from "./ui";

type RuleKind = "inbound" | "wc" | "outbound" | "none";
const RULE_KINDS: RuleKind[] = ["inbound", "wc", "outbound", "none"];
const RULE_LABEL: Record<RuleKind, string> = { inbound: "Latest before trial is inbound", wc: "No deal, WhatConverts call / form", outbound: "Latest before trial is sales pipe", none: "No deal or WhatConverts lead (field stands)" };
const ruleOf = (t: Trial): RuleKind => (t.lead ? "inbound" : t.origin ? "outbound" : t.wc ? "wc" : "none");

/** The rule has proof against the field. With no deal and no WhatConverts lead, nothing disputes the field. */
function disputes(prop: string, rule: RuleKind): boolean {
  if (prop === "Yes") return rule === "outbound";
  if (prop === "No") return rule === "inbound" || rule === "wc";
  return false;
}
/** Disagrees with "Is this an Inbound Account?" */
const mismatch = (t: Trial): boolean => disputes(t.inboundField, ruleOf(t));

export default function LinkingRules() {
  const [range, setRange] = useState(defaultRange);
  const { data, loading, error, refresh } = useTrials(range);
  const h = useMemo(() => makeHelpers(data), [data]);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [cell, setCell] = useState<{ prop: string; rule: RuleKind } | null>(null);

  const trials = (data?.trials ?? []).filter((t) => (brand === "all" ? t.brand in CHECKED_BRANDS : t.brand === brand));
  const agree = trials.filter((t) => t.inboundField !== "(not set)" && !mismatch(t)).length;
  const mismatches = trials.filter(mismatch);
  const multi = trials.filter((t) => t.linked.filter((l) => l.pipelineId in ORIGIN_PIPELINES).length > 1).length;

  const matrix = (["Yes", "No", "(not set)"] as const).map((prop) => ({
    prop,
    counts: RULE_KINDS.map((rule) => ({ rule, n: trials.filter((t) => t.inboundField === prop && ruleOf(t) === rule).length })),
  })).filter((r) => r.counts.some((c) => c.n));

  const list = cell ? trials.filter((t) => t.inboundField === cell.prop && ruleOf(t) === cell.rule) : mismatches;

  const isAfter = (t: Trial, d: { id: string; pipelineId: string; stage: string; createdAt: string | null; imported?: boolean }) => !createdBefore(d, t.createdAt);

  /** What the rule found among the trial's deals in the four origin pipelines. */
  function reason(t: Trial): string {
    const when = (d: { daysBeforeTrial: number | null }) => `${fmtRelative(d.daysBeforeTrial)}${Math.abs(d.daysBeforeTrial ?? 0) < 0.5 ? " as" : ""} the trial`;
    const later = originCandidates(t.linked).some((c) => isAfter(t, c));
    const none = "No associated deal in Inbound Leads, AL Sales Pipe, RS Inbound or RS Sales Pipe created before the trial" + (later ? " (only ones created after it)" : "");
    if (!t.origin && t.wc) return `${none}. WhatConverts ${t.wc.lead.type.toLowerCase()} on ${fmtDate(t.wc.lead.at)} from ${t.wc.on}${t.wc.lead.source ? ` (${[t.wc.lead.source, t.wc.lead.medium].filter(Boolean).join(" / ")})` : ""}, so inbound.`;
    const stands = `${none}, and no WhatConverts call or web form, so the field stands.`;
    if (!t.origin && t.streakImport) return `Imported from Streak. ${stands}`;
    if (!t.origin) return stands;
    const origin = `Latest before the trial: ${h.pipelineLabel.get(t.origin.pipelineId)} deal created ${when(t.origin)} (${t.origin.stage})`;
    const older = originCandidates(t.linked).filter((l) => ORIGIN_PIPELINES[l.pipelineId].kind === "inbound" && l.id !== t.origin!.dealId && !isAfter(t, l));
    if (t.origin.kind === "outbound" && older.length) return `${origin}. Not inbound: its ${h.pipelineLabel.get(older[0].pipelineId)} deal is older.`;
    return origin;
  }

  return (
    <Page>
      <PageHeader
        title="Linking Rules"
        intro={<>How each Onboarding 2 trial is tied to the deal it came from, and how that compares with &ldquo;Is this an Inbound Account?&rdquo;. The dashboard counts a trial as inbound by the rule; the field is used only when the rule has no deal or WhatConverts lead to go on.</>}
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
            <Kpi label="Several candidate deals" value={multi.toLocaleString()} sub="2+ deals in the 4 pipes; the latest before the trial is the origin" />
          </KpiRow>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 24, alignItems: "start" }}>
            <Card>
              <SectionTitle>The rules</SectionTitle>
              <ol style={{ margin: "12px 0 0", paddingLeft: 20, font: "500 12.5px/1.7 var(--font-sans)", color: "#334155" }}>
                <li>A trial&apos;s candidate deals are the deals <b>associated with it</b>, plus the deals of its <b>contact</b> and <b>company</b>. A company with more than 10 deals is skipped as a catch-all record (e.g. &ldquo;na&rdquo;, Better Business Bureau).</li>
                <li>Only associated deals in <b>Inbound Leads, AL Sales Pipe, RS Inbound and RS Sales Pipe</b> count, whatever the trial&apos;s AL/RS. No pipeline is preferred over another.</li>
                <li>A deal in <b>Qualified Null</b> is ignored when the trial has more than one deal in that same pipeline.</li>
                <li>Only deals <b>created before the trial</b> (the Onboarding 2 deal) count; deals created after it are ignored. <b>Imported</b> deals always count, because their create date is the import day (mostly Oct 31, 2024), not when the lead came in.</li>
                <li>If one of those is <b>won</b> (Closed - Won or CLOSED DEAL), <b>lost</b> deals are ignored (Not Interested, Not Interested - No Pitch, NFDM Not Interested, NOT FOR ME, NGOP, BAD LEAD, SPAM LEAD, FAKE INFO, Features Not Offered, 3rd party vendors, DO NOT TOUCH).</li>
                <li>The <b>origin deal</b> is the remaining one created <b>closest to the trial</b>, i.e. the most recent one before it.</li>
                <li>The trial is an <b>inbound account</b> when that deal is in Inbound Leads or RS Inbound. An older inbound deal doesn&apos;t count if a sales pipe deal was created after it. The marketing channel comes from that inbound deal.</li>
                <li>With <b>no origin deal</b>, the trial is inbound when <b>WhatConverts</b> has a <b>phone call or web form</b> from one of its account-form phone numbers or its email in the 395 days up to the trial.</li>
                <li>With no origin deal and no such WhatConverts lead, nothing disputes the sales rep, so <b>&ldquo;Is this an Inbound Account?&rdquo; stands</b> as they set it (blank counts as No).</li>
              </ol>
              <Note>The rules live in lib/rules.ts.</Note>
            </Card>

            <Card>
              <SectionTitle>Field vs rule</SectionTitle>
              <Note>Rows are &ldquo;Is this an Inbound Account?&rdquo;; columns are the origin deal the rule found. Click a cell to list those trials.</Note>
              <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Inbound field</th>
                    {RULE_KINDS.map((r) => <th key={r} className="pb-2 px-2 text-right">{RULE_LABEL[r]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row) => (
                    <tr key={row.prop} style={{ borderTop: "1px solid #F1F1F4" }}>
                      <td className="py-2 pr-3" style={{ fontWeight: 700 }}>{row.prop}</td>
                      {row.counts.map(({ rule, n }) => {
                        const bad = disputes(row.prop, rule);
                        const good = (row.prop === "Yes" || row.prop === "No") && !bad;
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
                    const rel = t.linked.filter((l) => l.pipelineId in ORIGIN_PIPELINES).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
                    const counted = new Set(originCandidates(t.linked).map((c) => c.id));
                    const dropLost = skipsLost(t.createdAt, originCandidates(t.linked));
                    const lostSkipped = (l: { id: string; stage: string }) => dropLost && counted.has(l.id) && LOST_STAGE.test(l.stage.trim());
                    return (
                      <tr key={t.id} style={{ borderTop: "1px solid #F1F1F4", verticalAlign: "top" }}>
                        <td className="py-2 pr-3"><DealLink href={h.dealUrl(t.id)} strong>{t.name}</DealLink></td>
                        <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>{fmtDate(t.createdAt)}</td>
                        <td className="py-2 px-2">{brandShort(t.brand)}</td>
                        <td className="py-2 px-2" style={{ fontWeight: 700 }}>{t.inboundField}</td>
                        <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}><StagePill t={t} h={h} /></td>
                        <td className="py-2 px-2" style={{ minWidth: 220 }}>{reason(t)}</td>
                        <td className="py-2 pl-2" style={{ minWidth: 240 }}>
                          {rel.length === 0 && <span style={{ color: "#cbd5e1" }}>—</span>}
                          {rel.map((l) => (
                            <div key={l.id} style={{ fontWeight: t.origin?.dealId === l.id ? 700 : 500, opacity: counted.has(l.id) && !isAfter(t, l) && !lostSkipped(l) ? 1 : 0.55 }}>
                              <DealLink href={h.dealUrl(l.id)}>{h.pipelineLabel.get(l.pipelineId)}</DealLink>
                              <span style={{ color: "#64748b" }}> · {l.stage} · {fmtDate(l.createdAt)}{l.via !== "deal" && ` · via ${l.via}`}{l.imported && " · imported"}</span>
                              {lostSkipped(l) && !isAfter(t, l) && <span style={{ ...chip("#64748b", "#F1F5F9"), marginLeft: 6, padding: "0 6px", fontSize: 10 }}>ignored: lost, a won deal exists</span>}
                              {counted.has(l.id) && isAfter(t, l) && <span style={{ ...chip("#64748b", "#F1F5F9"), marginLeft: 6, padding: "0 6px", fontSize: 10 }}>ignored: created after trial</span>}
                              {!counted.has(l.id) && <span style={{ ...chip("#64748b", "#F1F5F9"), marginLeft: 6, padding: "0 6px", fontSize: 10 }}>ignored: Qualified Null</span>}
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
