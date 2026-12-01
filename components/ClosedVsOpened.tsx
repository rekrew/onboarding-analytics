"use client";
import { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import type { Lead } from "@/lib/leads";
import type { TrialsResponse } from "@/lib/trials";
import {
  useApi, defaultRange, dealLinkFor, BRAND_OPTIONS, brandShort, pct, fmtDate, fmtDays, daysBetween, median, thRow,
  chip, Card, SectionTitle, Note, Kpi, KpiRow, Segmented, FilterBar, RefreshButton, PageHeader, LoadState, Page, Body,
  DealLink, STAGE_GROUP, GROUP_STYLE, type BrandFilter,
} from "./ui";

interface LeadsResponse { leads: Lead[]; portal: { portalId: number | null; uiDomain: string } }

const monthOf = (s: string) => s.slice(0, 7);
const monthLabel = (m: string) => new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric" });

export default function ClosedVsOpened() {
  const [range, setRange] = useState(defaultRange);
  const q = `startDate=${range.startDate}&endDate=${range.endDate}`;
  const won = useApi<LeadsResponse>(`/api/leads?${q}&dateBy=won&trials=1`);
  const trials = useApi<TrialsResponse>(`/api/trials?${q}&dateBy=created`);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [shown, setShown] = useState(60);

  const dealUrl = dealLinkFor(won.data?.portal);
  const leads = (won.data?.leads ?? []).filter((l) => l.wonAt && (brand === "all" || l.brand === brand));
  const trialList = (trials.data?.trials ?? []).filter((t) => brand === "all" || t.brand === brand);

  const months = useMemo(() => {
    const m = new Map<string, { won: number; opened: number; inboundTrials: number; otherTrials: number; paid: number }>();
    const get = (k: string) => m.get(k) ?? m.set(k, { won: 0, opened: 0, inboundTrials: 0, otherTrials: 0, paid: 0 }).get(k)!;
    for (const l of leads) { const r = get(monthOf(l.wonAt!)); r.won++; if (l.trial) r.opened++; if (l.trial?.datePaid) r.paid++; }
    for (const t of trialList) { const r = get(monthOf(t.createdAt)); if (t.inbound === "Yes") r.inboundTrials++; else r.otherTrials++; }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [leads, trialList]);

  const leadToWon = leads.flatMap((l) => { const d = daysBetween(l.createdAt, l.wonAt); return d != null && d >= 0 ? [d] : []; });
  const wonToOpen = leads.flatMap((l) => { const d = l.trial ? daysBetween(l.wonAt, l.trial.createdAt) : null; return d != null ? [d] : []; });
  const opened = leads.filter((l) => l.trial).length;
  const paid = leads.filter((l) => l.trial?.datePaid).length;
  const totals = months.reduce((s, [, r]) => ({ won: s.won + r.won, trials: s.trials + r.inboundTrials + r.otherTrials, other: s.other + r.otherTrials }), { won: 0, trials: 0, other: 0 });

  const rows = (onlyMissing ? leads.filter((l) => !l.trial) : leads).sort((a, b) => b.wonAt!.localeCompare(a.wonAt!));
  const loading = won.loading || trials.loading;
  const error = won.error || trials.error;

  return (
    <Page>
      <PageHeader
        title="Closed vs Opened"
        intro={<>Every inbound lead deal that went Closed - Won in the range (Inbound Leads for AL, RS Inbound for RS), the Onboarding 2 account it became, and how long each step took. Shows why monthly trials run higher than closed deals.</>}
      >
        <RefreshButton onClick={() => { won.refresh(); trials.refresh(); }} loading={loading} />
        <DateRangePicker value={range} onChange={(r) => { setRange(r); setShown(60); }} />
      </PageHeader>

      <FilterBar>
        <Segmented label="AL/RS" value={brand} onChange={(v) => setBrand(v as BrandFilter)} options={BRAND_OPTIONS} />
      </FilterBar>

      <LoadState loading={loading} error={error} hasData={!!won.data && !!trials.data} />

      {won.data && trials.data && (
        <Body loading={loading}>
          <KpiRow>
            <Kpi label="Closed won" value={leads.length.toLocaleString()} sub="Inbound lead deals that entered Closed - Won" />
            <Kpi label="Account opened" value={pct(opened, leads.length)} sub={`${opened} have an Onboarding 2 deal`} accent="#047857" />
            <Kpi label="Median lead → closed" value={fmtDays(median(leadToWon))} sub="Lead deal created to Closed - Won" />
            <Kpi label="Median closed → opened" value={fmtDays(median(wonToOpen))} sub="Closed - Won to Onboarding 2 deal created" />
            <Kpi label="Paid" value={pct(paid, opened)} sub={`${paid} of opened accounts have a Date Paid`} />
          </KpiRow>

          <Card>
            <SectionTitle>Why trials are higher than closed deals</SectionTitle>
            <Note>
              Closing a lead and opening its account happen together, so inbound closed-won and inbound trials track each other month to month.
              The gap is the trials that aren&apos;t inbound: cold-called and sales-pipe accounts go straight into Onboarding 2 and never pass through
              an inbound lead pipeline. In this range that&apos;s <b>{totals.other.toLocaleString()} of {totals.trials.toLocaleString()} trials</b> against {totals.won.toLocaleString()} closed-won leads.
            </Note>
            <div style={{ overflowX: "auto" }}>
              <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)", whiteSpace: "nowrap" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Month</th>
                    <th className="pb-2 px-2 text-right">Closed won (inbound)</th>
                    <th className="pb-2 px-2 text-right">→ account opened</th>
                    <th className="pb-2 px-2 text-right">Inbound trials</th>
                    <th className="pb-2 px-2 text-right">Not-inbound trials</th>
                    <th className="pb-2 px-2 text-right">All trials</th>
                    <th className="pb-2 pl-2 text-right">Gap (trials − closed)</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map(([m, r]) => {
                    const all = r.inboundTrials + r.otherTrials;
                    return (
                      <tr key={m} style={{ borderTop: "1px solid #F1F1F4" }}>
                        <td className="py-2 pr-3" style={{ fontWeight: 600 }}>{monthLabel(m)}</td>
                        <td className="py-2 px-2 text-right" style={{ fontWeight: 700 }}>{r.won}</td>
                        <td className="py-2 px-2 text-right">{r.opened} <span style={{ color: "#94a3b8" }}>{pct(r.opened, r.won)}</span></td>
                        <td className="py-2 px-2 text-right">{r.inboundTrials}</td>
                        <td className="py-2 px-2 text-right" style={{ color: "#B45309", fontWeight: 700 }}>{r.otherTrials}</td>
                        <td className="py-2 px-2 text-right" style={{ fontWeight: 700 }}>{all}</td>
                        <td className="py-2 pl-2 text-right">{all - r.won > 0 ? `+${all - r.won}` : all - r.won}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Note>Closed won is dated by when the lead entered Closed - Won; trials by when the Onboarding 2 deal was created; a trial is &ldquo;inbound&rdquo; when its latest deal created before it (of Inbound Leads, AL Sales Pipe, RS Inbound, RS Sales Pipe) is an inbound lead deal.</Note>
          </Card>

          <Card>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <SectionTitle>Closed-won leads ({rows.length})</SectionTitle>
              <Segmented label="Show" value={onlyMissing ? "missing" : "all"} onChange={(v) => { setOnlyMissing(v === "missing"); setShown(60); }}
                options={[{ v: "all", l: "All" }, { v: "missing", l: `No account (${leads.length - opened})` }]} />
            </div>
            <div style={{ overflowX: "auto", marginTop: 12 }}>
              <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)", whiteSpace: "nowrap" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Lead</th>
                    <th className="pb-2 px-2">AL/RS</th>
                    <th className="pb-2 px-2">Lead in</th>
                    <th className="pb-2 px-2">Closed won</th>
                    <th className="pb-2 px-2 text-right">Lead → closed</th>
                    <th className="pb-2 px-2">Onboarding 2 account</th>
                    <th className="pb-2 px-2">Opened</th>
                    <th className="pb-2 pl-2">Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, shown).map((l) => {
                    const g = l.trial ? GROUP_STYLE[STAGE_GROUP[l.trial.stage] ?? "pending"] : null;
                    return (
                      <tr key={l.id} style={{ borderTop: "1px solid #F1F1F4" }}>
                        <td className="py-1.5 pr-3"><DealLink href={dealUrl(l.id)} strong>{l.name}</DealLink></td>
                        <td className="py-1.5 px-2">{brandShort(l.brand)}</td>
                        <td className="py-1.5 px-2">{fmtDate(l.createdAt)}</td>
                        <td className="py-1.5 px-2">{fmtDate(l.wonAt)}</td>
                        <td className="py-1.5 px-2 text-right" style={{ fontWeight: 700 }}>{fmtDays(daysBetween(l.createdAt, l.wonAt))}</td>
                        <td className="py-1.5 px-2">
                          {l.trial && g ? <a href={dealUrl(l.trial.id)} target="_blank" rel="noreferrer" style={chip(g.color, g.bg)}>{l.trial.stage}</a>
                            : <span style={{ color: "#B91C1C", fontWeight: 600 }}>No Onboarding 2 deal</span>}
                        </td>
                        <td className="py-1.5 px-2">{l.trial ? fmtDate(l.trial.createdAt) : "—"}</td>
                        <td className="py-1.5 pl-2" style={{ color: l.trial?.datePaid ? "#047857" : "#cbd5e1", fontWeight: 600 }}>{fmtDate(l.trial?.datePaid)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.length > shown && (
              <button onClick={() => setShown((n) => n + 100)} className="mt-3 border border-gray-200 rounded-lg px-3 py-1.5 bg-white hover:bg-gray-50"
                style={{ font: "600 12.5px var(--font-sans)", color: "var(--al-navy)", cursor: "pointer" }}>
                Show more ({(rows.length - shown).toLocaleString()} left)
              </button>
            )}
          </Card>
        </Body>
      )}
    </Page>
  );
}
