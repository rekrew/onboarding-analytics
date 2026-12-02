"use client";
import React, { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import type { Trial } from "@/lib/trials";
import {
  useTrials, defaultRange, makeHelpers, BRAND_OPTIONS, pct, thRow, Card, SectionTitle, Note, Kpi, KpiRow,
  Segmented, FilterBar, RefreshButton, PageHeader, LoadState, Page, Body, Bar, type BrandFilter,
} from "./ui";

const BUCKET_ORDER = [
  "Paid Search", "Bing Ads", "Paid Social", "Paid AI", "Organic Search", "Organic Social", "Direct",
  "Inbound Form / Meeting", "Email", "Referral", "Offline", "Other",
];

interface Tally { n: number; active: number; paid: number; stillPaid: number; lost: number }
const empty = (): Tally => ({ n: 0, active: 0, paid: 0, stillPaid: 0, lost: 0 });

export default function TrialAttribution() {
  const [range, setRange] = useState(defaultRange);
  const { data, loading, error, refresh } = useTrials(range);
  const h = useMemo(() => makeHelpers(data), [data]);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [open, setOpen] = useState<Set<string>>(new Set());

  const trials = (data?.trials ?? []).filter((t) => brand === "all" || t.brand === brand);
  const attributed = trials.filter((t) => t.attribution);
  const fromWc = attributed.filter((t) => t.attribution!.via === "whatconverts").length;
  // Inbound only because the rep said so (no deal or WhatConverts lead), so there's nothing to credit.
  const inboundByField = trials.filter((t) => t.inbound === "Yes" && t.inboundBy === "field");

  const add = (r: Tally, t: Trial) => {
    r.n++;
    const g = h.groupOf(t);
    if (g === "active") r.active++;
    if (g === "lost") r.lost++;
    if (g === "paid") r.stillPaid++;
    if (t.datePaid) r.paid++;
  };

  const buckets = useMemo(() => {
    const m = new Map<string, { tally: Tally; channels: Map<string, { tally: Tally; details: Map<string, Tally> }> }>();
    for (const t of attributed) {
      const a = t.attribution!;
      const b = m.get(a.bucket) ?? { tally: empty(), channels: new Map() };
      add(b.tally, t);
      const c = b.channels.get(a.channel) ?? { tally: empty(), details: new Map() };
      add(c.tally, t);
      const dk = a.detail || "(none recorded)";
      const d = c.details.get(dk) ?? empty();
      add(d, t);
      c.details.set(dk, d);
      b.channels.set(a.channel, c);
      m.set(a.bucket, b);
    }
    return [...m.entries()].sort((x, y) => {
      const ix = BUCKET_ORDER.indexOf(x[0]), iy = BUCKET_ORDER.indexOf(y[0]);
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attributed, h]);

  const total = empty();
  attributed.forEach((t) => add(total, t));
  const maxN = Math.max(1, ...buckets.map(([, b]) => b.tally.n));

  const toggle = (key: string) => setOpen((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const cells = (r: Tally, strong = false) => (
    <>
      <td className="py-1.5 px-2 text-right" style={{ fontWeight: strong ? 700 : 500 }}>{r.n}</td>
      <td className="py-1.5 px-2 text-right">{r.active || "—"}</td>
      <td className="py-1.5 px-2 text-right" style={{ color: "#047857", fontWeight: strong ? 700 : 500 }}>{r.paid || "—"}</td>
      <td className="py-1.5 px-2 text-right">{pct(r.paid, r.n)}</td>
      <td className="py-1.5 px-2 text-right">{r.stillPaid || "—"}</td>
      <td className="py-1.5 pl-2 text-right" style={{ color: "#B91C1C" }}>{r.lost || "—"}</td>
    </>
  );

  return (
    <Page>
      <PageHeader
        title="Trial Attribution"
        intro={<>Each trial credited to the marketing channel of the inbound lead deal it came from (Inbound Leads for Answering Legal, RS Inbound for Ring Savvy), using each dashboard&apos;s own attribution rules, or, when it has no origin deal, of the WhatConverts call or web form that made it inbound.</>}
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
            <Kpi label="Attributed trials" value={attributed.length.toLocaleString()} sub={`${(attributed.length - fromWc).toLocaleString()} from an inbound lead deal, ${fromWc.toLocaleString()} from WhatConverts`} />
            <Kpi label="Paid" value={total.paid.toLocaleString()} sub={`${pct(total.paid, total.n)} have a Date Paid`} accent="#047857" />
            <Kpi label="Paid channels" value={pct(attributed.filter((t) => ["Paid Search", "Bing Ads", "Paid Social", "Paid AI"].includes(t.attribution!.bucket)).length, attributed.length)} sub="Google, Bing, Meta and AI ads" />
            <Kpi label="Inbound by rep's field only" value={inboundByField.length.toLocaleString()} sub={`"Is this an Inbound Account?" = Yes with no deal or WhatConverts lead; counted as inbound, no channel to credit`} accent={inboundByField.length ? "#B45309" : undefined} />
          </KpiRow>

          <Card>
            <SectionTitle>Trials by channel</SectionTitle>
            <Note>Click a bucket to see its channels and campaigns. &ldquo;Paid&rdquo; means the trial has a Date Paid; &ldquo;Still paid&rdquo; means it&apos;s in the Paid stage now.</Note>
            <div style={{ overflowX: "auto" }}>
              <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)", whiteSpace: "nowrap" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Lead bucket / channel / campaign</th>
                    <th className="pb-2 px-2 text-right">Trials</th>
                    <th className="pb-2 px-2 text-right">In trial</th>
                    <th className="pb-2 px-2 text-right">Paid</th>
                    <th className="pb-2 px-2 text-right">Paid %</th>
                    <th className="pb-2 px-2 text-right">Still paid</th>
                    <th className="pb-2 pl-2 text-right">Lost</th>
                  </tr>
                </thead>
                <tbody>
                  {buckets.map(([bucket, b]) => {
                    const isOpen = open.has(bucket);
                    return (
                      <React.Fragment key={bucket}>
                        <tr onClick={() => toggle(bucket)} className="hover:bg-gray-50" style={{ cursor: "pointer", borderTop: "1px solid #EEEEF2" }}>
                          <td className="py-2 pr-3" style={{ minWidth: 240 }}>
                            <span style={{ display: "inline-block", width: 14, color: "#94a3b8", fontSize: 10, transform: isOpen ? "rotate(90deg)" : undefined, transition: "transform 120ms" }}>▶</span>
                            <span style={{ fontWeight: 700, color: "var(--al-navy)" }}>{bucket}</span>
                            <Bar value={b.tally.n} max={maxN} />
                          </td>
                          {cells(b.tally, true)}
                        </tr>
                        {isOpen && [...b.channels.entries()].sort((x, y) => y[1].tally.n - x[1].tally.n).map(([channel, c]) => (
                          <React.Fragment key={channel}>
                            <tr style={{ background: "#FAFAFC" }}>
                              <td className="py-1.5 pr-3" style={{ paddingLeft: 26, fontWeight: 600 }}>{channel}</td>
                              {cells(c.tally)}
                            </tr>
                            {[...c.details.entries()].sort((x, y) => y[1].n - x[1].n).map(([detail, d]) => (
                              <tr key={detail} style={{ background: "#FAFAFC", color: "#64748b" }}>
                                <td className="py-1 pr-3" style={{ paddingLeft: 44, maxWidth: 380, overflow: "hidden", textOverflow: "ellipsis" }} title={detail}>{detail}</td>
                                {cells(d)}
                              </tr>
                            ))}
                          </React.Fragment>
                        ))}
                      </React.Fragment>
                    );
                  })}
                  <tr style={{ borderTop: "2px solid #E6E6EA" }}>
                    <td className="py-2 pr-3" style={{ fontWeight: 700 }}>Total attributed</td>
                    {cells(total, true)}
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <SectionTitle>How trials are credited</SectionTitle>
            <ol style={{ margin: "12px 0 0", paddingLeft: 20, font: "500 12.5px/1.7 var(--font-sans)", color: "#334155" }}>
              <li>Each trial is credited through its <b>inbound lead deal</b> (Inbound Leads or RS Inbound), when that is the trial&apos;s latest deal created before it. Other trials aren&apos;t marketing leads and aren&apos;t attributed.</li>
              <li>The lead deal&apos;s first and last touch are recovered from property history when HubSpot overwrote them with a form or meeting link, or with &ldquo;Auto-tagged PPC&rdquo;.</li>
              <li><b>Answering Legal only:</b> Bing Ads if any field names Bing and there&apos;s no Google click id; then Paid AI if an AI assistant is the UTM source with a paid medium.</li>
              <li><b>Paid channels count on first OR last touch:</b> Google Ads (gclid or a paid-search signal), then Meta Ads (fbclid or a paid-social signal).</li>
              <li>Otherwise the <b>last touch</b>: Inbound Form / Meeting if nothing upstream was recorded, then Offline, Organic Search, Email, Direct, Referral, or HubSpot&apos;s own source.</li>
              <li><b>No origin deal, but a WhatConverts phone call or web form</b> made the trial inbound: credited from that lead&apos;s source / medium. A paid medium is Bing Ads, Paid AI, Google Ads or Meta Ads by source (for both brands); otherwise an AI assistant, then organic, social, email, referral, offline or direct. The campaign (or referring source) is the detail.</li>
            </ol>
            <Note>
              Copied from the Answering Legal and Ring Savvy dashboards&apos; Monthly Reporting rules. Two checks there need the live ad accounts and are skipped here:
              moving a &ldquo;Google&rdquo; deal whose campaign is really a Meta campaign to Meta, and the Paid AI campaign check. Campaign names are shown as HubSpot recorded them.
            </Note>
          </Card>
        </Body>
      )}
    </Page>
  );
}
