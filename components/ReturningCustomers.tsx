"use client";
import { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import ExportButton from "./ExportButton";
import { noOriginLabel } from "@/lib/rules";
import type { Trial } from "@/lib/trials";
import {
  useTrials, defaultRange, makeHelpers, BRAND_OPTIONS, brandShort, pct, fmtDate, fmtRelative, thRow, chip,
  Card, SectionTitle, Note, Kpi, KpiRow, Segmented, FilterBar, RefreshButton, PageHeader, LoadState, Page, Body, DealLink, StagePill,
  type BrandFilter,
} from "./ui";

/**
 * Trials marked "Returning Customer" (How Did You Hear About Us? or Data Source),
 * checked against the dashboard's inbound rule (lib/rules.ts) and the customer's
 * account history, so a mislabeled inbound account stands out. Also counts paid
 * trials that meet the inbound rule.
 */

type Verdict = "inbound-new" | "none" | "returning-inbound" | "returning";
const VERDICT: Record<Verdict, { label: string; color: string; bg: string; note: string }> = {
  "inbound-new":       { label: "Inbound, no earlier account", color: "#B91C1C", bg: "#FEE2E2", note: "Meets the inbound rule and shows no earlier account: most likely not a returning customer." },
  none:                { label: "No history found",            color: "#B45309", bg: "#FEF3C7", note: "Not inbound, but no earlier account either: check by hand." },
  "returning-inbound": { label: "Returning, came in inbound",  color: "#0360E6", bg: "#E6EFFD", note: "Had an account before and came back through an inbound lead deal or WhatConverts lead." },
  returning:           { label: "Returning, not inbound",      color: "#475569", bg: "#F1F5F9", note: "Had an account before and didn't come in inbound: label looks right." },
};
const ORDER: Verdict[] = ["inbound-new", "none", "returning-inbound", "returning"];

const hasEarlier = (t: Trial) => t.earlier.onboarding > 0 || t.earlier.customerRecord;
function verdictOf(t: Trial): Verdict {
  if (t.inbound === "Yes") return hasEarlier(t) ? "returning-inbound" : "inbound-new";
  return hasEarlier(t) ? "returning" : "none";
}
function earlierText(t: Trial): string {
  const e = t.earlier;
  if (e.onboarding) {
    return `${e.onboarding} earlier onboarding deal${e.onboarding > 1 ? "s" : ""}${e.paid ? ", paid before" : ""}`;
  }
  return e.customerRecord ? "Customer record, no earlier onboarding deal" : "None found";
}
const inboundByLabel = (t: Trial) =>
  t.inboundBy === "deal" ? (t.lead ? "Inbound lead deal" : "Origin deal") : t.inboundBy === "whatconverts" ? "WhatConverts" : "Rep's field";

export default function ReturningCustomers() {
  const [range, setRange] = useState(defaultRange);
  const { data, loading, error, refresh } = useTrials(range);
  const h = useMemo(() => makeHelpers(data), [data]);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [show, setShow] = useState<"all" | Verdict>("all");

  const inBrand = (data?.trials ?? []).filter((t) => brand === "all" || t.brand === brand);
  const marked = inBrand.filter((t) => t.returningBy.length);
  const rows = marked
    .filter((t) => show === "all" || verdictOf(t) === show)
    .sort((a, b) => ORDER.indexOf(verdictOf(a)) - ORDER.indexOf(verdictOf(b)) || b.createdAt.localeCompare(a.createdAt));

  const markedInbound = marked.filter((t) => t.inbound === "Yes");
  const markedPaidInbound = markedInbound.filter((t) => t.datePaid);
  const allPaidInbound = inBrand.filter((t) => t.inbound === "Yes" && t.datePaid);
  const allPaid = inBrand.filter((t) => t.datePaid);
  const counts = ORDER.map((v) => {
    const ts = marked.filter((t) => verdictOf(t) === v);
    return { v, n: ts.length, paid: ts.filter((t) => t.datePaid).length };
  });

  return (
    <Page>
      <PageHeader
        title="Returning Customers"
        intro={<>Onboarding 2 trials created in the range that are marked &ldquo;Returning Customer&rdquo; in How Did You Hear About Us? or Data Source,
          checked against the dashboard&apos;s inbound rule (Linking Rules) and the customer&apos;s earlier accounts.</>}
      >
        <RefreshButton onClick={refresh} loading={loading} />
        <DateRangePicker value={range} onChange={setRange} />
      </PageHeader>

      <FilterBar>
        <Segmented label="AL/RS" value={brand} onChange={(v) => setBrand(v as BrandFilter)} options={BRAND_OPTIONS} />
      </FilterBar>

      <LoadState loading={loading} error={error} hasData={!!data} />

      {data && (
        <Body loading={loading}>
          <KpiRow>
            <Kpi label="Marked returning" value={marked.length.toLocaleString()} sub={`${pct(marked.length, inBrand.length)} of ${inBrand.length.toLocaleString()} trials`} />
            <Kpi label="Of those, inbound" value={markedInbound.length.toLocaleString()} sub={`${pct(markedInbound.length, marked.length)} meet the inbound rule`} accent="#B91C1C" />
            <Kpi label="Marked returning, paid + inbound" value={markedPaidInbound.length.toLocaleString()} sub={`${markedPaidInbound.filter((t) => !hasEarlier(t)).length} with no earlier account`} accent="#047857" />
            <Kpi label="All paid from inbound" value={allPaidInbound.length.toLocaleString()} sub={`${pct(allPaidInbound.length, allPaid.length)} of ${allPaid.length.toLocaleString()} paid trials in the range`} accent="#047857" />
          </KpiRow>

          <Card>
            <SectionTitle>By verdict</SectionTitle>
            <Note>
              &ldquo;Inbound&rdquo; is the dashboard&apos;s rule: the origin deal is an Inbound Leads / RS Inbound deal, else a WhatConverts call or web form,
              else the rep&apos;s field. An earlier account is an onboarding, Current Customers or Account Deactivation deal of the trial, its contact or its
              company created more than a week before the trial. &ldquo;Paid&rdquo; = has a Date Paid. Click a row to filter the list.
            </Note>
            <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)" }}>
              <thead>
                <tr style={thRow}>
                  <th className="pb-2 pr-3">Verdict</th>
                  <th className="pb-2 px-2 text-right">Trials</th>
                  <th className="pb-2 px-2 text-right">Paid</th>
                  <th className="pb-2 pl-3">What it means</th>
                </tr>
              </thead>
              <tbody>
                {counts.map(({ v, n, paid }) => (
                  <tr key={v} onClick={() => setShow(show === v ? "all" : v)}
                    style={{ borderTop: "1px solid #F1F1F4", cursor: "pointer", background: show === v ? "#F8FAFC" : undefined }}>
                    <td className="py-2 pr-3"><span style={chip(VERDICT[v].color, VERDICT[v].bg)}>{VERDICT[v].label}</span></td>
                    <td className="py-2 px-2 text-right" style={{ fontWeight: 700 }}>{n}</td>
                    <td className="py-2 px-2 text-right" style={{ color: "#047857", fontWeight: 700 }}>{paid || "—"}</td>
                    <td className="py-2 pl-3" style={{ color: "#64748b" }}>{VERDICT[v].note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
              <SectionTitle>Trials marked returning{show !== "all" ? ` · ${VERDICT[show].label}` : ""}</SectionTitle>
              <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                {show !== "all" && (
                  <button onClick={() => setShow("all")} style={{ border: 0, background: "none", color: "var(--al-blue)", font: "600 12.5px var(--font-sans)", cursor: "pointer" }}>Show all</button>
                )}
                <ExportButton name="returning-customers" rows={() => rows.map((t) => ({
                  Trial: t.name, "Trial ID": t.id, Created: t.createdAt.slice(0, 10), "AL/RS": brandShort(t.brand),
                  Verdict: VERDICT[verdictOf(t)].label, Inbound: t.inbound, "Inbound by": inboundByLabel(t),
                  "Origin deal": t.origin ? `${h.pipelineLabel.get(t.origin.pipelineId) ?? ""} · ${t.origin.stage}` : noOriginLabel(t),
                  "Origin deal ID": t.origin?.dealId ?? "", "Earlier account": earlierText(t),
                  "Marked returning in": t.returningBy.join(" + "), "Inbound field": t.inboundField,
                  Status: h.stageOf(t), "Date paid": t.datePaid?.slice(0, 10) ?? "", "Sales rep": t.salesRep,
                }))} />
              </span>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Trial</th>
                    <th className="pb-2 px-2">Created</th>
                    <th className="pb-2 px-2">AL/RS</th>
                    <th className="pb-2 px-2">Verdict</th>
                    <th className="pb-2 px-2">Origin deal</th>
                    <th className="pb-2 px-2">Earlier account</th>
                    <th className="pb-2 px-2">Inbound field</th>
                    <th className="pb-2 px-2">Status</th>
                    <th className="pb-2 pl-2">Sales rep</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => {
                    const v = VERDICT[verdictOf(t)];
                    return (
                      <tr key={t.id} style={{ borderTop: "1px solid #F1F1F4", verticalAlign: "top" }}>
                        <td className="py-2 pr-3" style={{ minWidth: 150 }}>
                          <DealLink href={h.dealUrl(t.id)} strong>{t.name}</DealLink>
                          <div style={{ color: "#94a3b8", fontSize: 11 }}>marked in {t.returningBy.join(" + ")}</div>
                        </td>
                        <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>{fmtDate(t.createdAt)}</td>
                        <td className="py-2 px-2">{brandShort(t.brand)}</td>
                        <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>
                          <span style={chip(v.color, v.bg)}>{v.label}</span>
                          <div style={{ color: "#94a3b8", fontSize: 11, marginTop: 3 }}>{t.inbound === "Yes" ? `Inbound by ${inboundByLabel(t)}` : "Not inbound"}</div>
                        </td>
                        <td className="py-2 px-2" style={{ minWidth: 170 }}>
                          {t.origin ? (
                            <>
                              <DealLink href={h.dealUrl(t.origin.dealId)}>{h.pipelineLabel.get(t.origin.pipelineId)}</DealLink>
                              <div style={{ color: "#64748b", fontSize: 11.5 }}>{t.origin.stage} · {fmtRelative(t.origin.daysBeforeTrial)}</div>
                            </>
                          ) : t.wc
                            ? <span title={`WhatConverts ${t.wc.lead.type} ${t.wc.lead.id}`}>WhatConverts {t.wc.lead.type.toLowerCase()}</span>
                            : <span style={{ color: "#94a3b8" }}>{noOriginLabel(t)}</span>}
                        </td>
                        <td className="py-2 px-2" style={{ minWidth: 170 }}>
                          {t.earlier.latest
                            ? <>
                                <DealLink href={h.dealUrl(t.earlier.latest.id)}>{earlierText(t)}</DealLink>
                                <div style={{ color: "#64748b", fontSize: 11.5 }}>latest {t.earlier.latest.stage} · {fmtDate(t.earlier.latest.createdAt)}</div>
                              </>
                            : <span style={{ color: hasEarlier(t) ? "#475569" : "#B91C1C", fontWeight: hasEarlier(t) ? 500 : 600 }}>{earlierText(t)}</span>}
                        </td>
                        <td className="py-2 px-2">{t.inboundField}</td>
                        <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>
                          <StagePill t={t} h={h} />
                          {t.datePaid && <div style={{ color: "#94a3b8", fontSize: 11, marginTop: 3 }}>paid {fmtDate(t.datePaid)}</div>}
                        </td>
                        <td className="py-2 pl-2" style={{ whiteSpace: "nowrap" }}>{t.salesRep}</td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && <tr><td colSpan={9} className="py-8 text-center text-gray-400">No trials marked Returning Customer in this range</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>

          <p style={{ font: "500 11px var(--font-sans)", color: "#94a3b8", margin: 0 }}>
            Updated {new Date(data.generatedAt).toLocaleString()} · cached for 10 minutes
          </p>
        </Body>
      )}
    </Page>
  );
}
