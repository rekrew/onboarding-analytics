"use client";
import React, { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import type { Trial } from "@/lib/trials";
import type { AdSpendResponse, Platform, SpendBrand } from "@/lib/ad-spend";
import { makeSpendMatcher, spendBrandOf, PLATFORM_OF_CHANNEL, CHANNEL_OF_PLATFORM } from "@/lib/attribution/spend-match";
import {
  useTrials, useApi, defaultRange, makeHelpers, BRAND_OPTIONS, pct, thRow, Card, SectionTitle, Note, Kpi, KpiRow,
  Segmented, FilterBar, RefreshButton, PageHeader, LoadState, Page, Body, Bar, type BrandFilter,
} from "./ui";

const BUCKET_ORDER = [
  "Paid Search", "Bing Ads", "Paid Social", "Paid AI", "Organic Search", "Organic Social", "Direct",
  "Inbound Form / Meeting", "Email", "Referral", "Offline", "Other",
];
const PAID_BUCKETS = ["Paid Search", "Bing Ads", "Paid Social", "Paid AI"];

/** Spend is null where there's no ad cost to show (non-paid rows, or a campaign no platform reported). */
interface Tally { n: number; active: number; paid: number; stillPaid: number; lost: number; cost: number | null; estimated?: boolean }
const empty = (): Tally => ({ n: 0, active: 0, paid: 0, stillPaid: 0, lost: 0, cost: null });

const money = (n: number) => `$${Math.round(n).toLocaleString()}`;
const per = (cost: number | null, d: number) => (cost == null || !d ? "—" : money(cost / d));
const addCost = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : a + b);

type Channel = { tally: Tally; details: Map<string, Tally> };
type Bucket = { tally: Tally; channels: Map<string, Channel> };

export default function TrialAttribution() {
  const [range, setRange] = useState(defaultRange);
  const { data, loading, error, refresh } = useTrials(range);
  const spendApi = useApi<AdSpendResponse>(`/api/ad-spend?startDate=${range.startDate}&endDate=${range.endDate}`);
  const spend = spendApi.data;
  const h = useMemo(() => makeHelpers(data), [data]);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [open, setOpen] = useState<Set<string>>(new Set());

  const trials = (data?.trials ?? []).filter((t) => brand === "all" || t.brand === brand);
  const attributed = trials.filter((t) => t.attribution);
  const spendBrands: SpendBrand[] = brand === "all" ? ["AL", "RS"] : [spendBrandOf(brand)!];
  const fromWc = attributed.filter((t) => t.attribution!.via === "whatconverts").length;
  // Inbound only because the rep said so (no deal or WhatConverts lead), so there's nothing to credit.
  const inboundByField = trials.filter((t) => t.inbound === "Yes" && t.inboundBy === "field");

  // Paid accounts are counted by Date Paid in the range (a second load of trials by paid date),
  // not as the trials created in the range that later paid: this is for historical look-backs.
  const paidData = useTrials(range, "paid");
  const paidAttributed = (paidData.data?.trials ?? []).filter((t) => (brand === "all" || t.brand === brand) && t.attribution);

  /** A trial created in the range. */
  const add = (r: Tally, t: Trial) => {
    r.n++;
    const g = h.groupOf(t);
    if (g === "active") r.active++;
    if (g === "lost") r.lost++;
    if (g === "paid") r.stillPaid++;
  };
  /** An account whose Date Paid is in the range. */
  const addPaid = (r: Tally) => { r.paid++; };

  const buckets = useMemo(() => {
    const matcher = makeSpendMatcher(spend);
    const m = new Map<string, Bucket>();
    const bucketOf = (name: string) => { const b = m.get(name) ?? { tally: empty(), channels: new Map() }; m.set(name, b); return b; };
    const channelOf = (b: Bucket, name: string) => { const c = b.channels.get(name) ?? { tally: empty(), details: new Map() }; b.channels.set(name, c); return c; };
    // Campaigns each detail row stands for (brand|campaign), so a campaign's spend counts once.
    const campaignsOfRow = new Map<Tally, Set<string>>();

    const place = (t: Trial, count: (r: Tally) => void) => {
      const a = t.attribution!;
      const b = bucketOf(a.bucket), c = channelOf(b, a.channel);
      const platform = PLATFORM_OF_CHANNEL[a.channel], sb = spendBrandOf(t.brand);
      // A matched campaign is shown under its ad-platform name, so HubSpot's and WhatConverts'
      // spellings of one campaign land on one row with its spend.
      const campaign = platform && sb ? matcher.match(sb, platform, a.detail) : null;
      const dk = campaign ?? (a.detail || "(none recorded)");
      const d = c.details.get(dk) ?? empty();
      c.details.set(dk, d);
      [b.tally, c.tally, d].forEach(count);
      if (campaign) {
        const set = campaignsOfRow.get(d) ?? new Set();
        campaignsOfRow.set(d, set.add(`${sb}|${campaign}`));
      }
    };
    for (const t of attributed) place(t, (r) => add(r, t));
    for (const t of paidAttributed) place(t, addPaid);

    // Spend: every campaign the platforms reported, including those with no trials, so a
    // channel's cost per trial carries all of its spend.
    if (spend) {
      for (const [platform, where] of Object.entries(CHANNEL_OF_PLATFORM) as [Platform, { bucket: string; channel: string }][]) {
        const reports = spendBrands.map((sb) => [sb, spend.brands[sb]?.[platform]] as const).filter(([, p]) => p && !p.error && p.campaigns.length);
        if (!reports.length) continue;
        const c = channelOf(bucketOf(where.bucket), where.channel);
        c.tally.cost = 0;
        c.tally.estimated = reports.some(([, p]) => p!.estimated);
        for (const [sb, p] of reports) {
          for (const camp of p!.campaigns) {
            c.tally.cost += camp.spend;
            if (platform === "chatgpt") continue; // one budget for the channel, not per campaign
            const counted = [...c.details.values()].some((d) => campaignsOfRow.get(d)?.has(`${sb}|${camp.name}`));
            if (!counted && !c.details.has(camp.name) && camp.spend > 0) c.details.set(camp.name, empty());
            const d = c.details.get(camp.name);
            if (d && !counted) {
              const set = campaignsOfRow.get(d) ?? new Set();
              campaignsOfRow.set(d, set.add(`${sb}|${camp.name}`));
            }
          }
        }
        for (const d of c.details.values()) {
          for (const key of campaignsOfRow.get(d) ?? []) {
            const [sb, ...name] = key.split("|");
            d.cost = addCost(d.cost, matcher.spendOf(sb as SpendBrand, platform, name.join("|")));
          }
        }
      }
      for (const b of m.values()) {
        for (const c of b.channels.values()) {
          b.tally.cost = addCost(b.tally.cost, c.tally.cost);
          if (c.tally.estimated) b.tally.estimated = true;
        }
      }
    }

    return [...m.entries()].sort((x, y) => {
      const ix = BUCKET_ORDER.indexOf(x[0]), iy = BUCKET_ORDER.indexOf(y[0]);
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attributed, paidAttributed, h, spend, brand]);

  const isPaidChannel = (t: Trial) => PAID_BUCKETS.includes(t.attribution!.bucket);
  const total = empty();
  attributed.forEach((t) => add(total, t));
  paidAttributed.forEach(() => addPaid(total));
  const paidTotal = empty();
  attributed.filter(isPaidChannel).forEach((t) => add(paidTotal, t));
  paidAttributed.filter(isPaidChannel).forEach(() => addPaid(paidTotal));
  for (const [, b] of buckets) {
    paidTotal.cost = addCost(paidTotal.cost, b.tally.cost);
    if (b.tally.estimated) paidTotal.estimated = true;
  }
  total.cost = paidTotal.cost;
  total.estimated = paidTotal.estimated;
  const spendErrors = spend
    ? spendBrands.flatMap((sb) => Object.entries(spend.brands[sb] ?? {}).filter(([, p]) => p?.error).map(([pl, p]) => `${sb} ${pl}: ${p!.error}`))
    : [];
  const maxN = Math.max(1, ...buckets.map(([, b]) => b.tally.n));

  const toggle = (key: string) => setOpen((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const cells = (r: Tally, strong = false) => (
    <>
      <td className="py-1.5 px-2 text-right" style={{ fontWeight: strong ? 700 : 500 }}>{r.n}</td>
      <td className="py-1.5 px-2 text-right">{r.active || "—"}</td>
      <td className="py-1.5 px-2 text-right" style={{ color: "#047857", fontWeight: strong ? 700 : 500 }}>{r.paid || "—"}</td>
      <td className="py-1.5 px-2 text-right">{pct(r.paid, r.n)}</td>
      <td className="py-1.5 px-2 text-right">{r.stillPaid || "—"}</td>
      <td className="py-1.5 px-2 text-right" style={{ color: "#B91C1C" }}>{r.lost || "—"}</td>
      <td className="py-1.5 px-2 text-right" style={{ borderLeft: "1px solid #EEEEF2", fontWeight: strong ? 700 : 500 }} title={r.estimated ? "Includes ChatGPT Ads, estimated from its monthly budget" : undefined}>
        {r.cost == null ? (spendApi.loading ? "…" : "—") : `${money(r.cost)}${r.estimated ? "*" : ""}`}
      </td>
      <td className="py-1.5 px-2 text-right">{per(r.cost, r.n)}</td>
      <td className="py-1.5 pl-2 text-right" style={{ color: "#047857" }}>{per(r.cost, r.paid)}</td>
    </>
  );

  return (
    <Page>
      <PageHeader
        title="Trial Attribution"
        intro={<>Each trial credited to the marketing channel of the inbound lead deal it came from (Inbound Leads for Answering Legal, RS Inbound for Ring Savvy), using each dashboard&apos;s own attribution rules, or, when it has no origin deal, of the WhatConverts call or web form that made it inbound.</>}
      >
        <RefreshButton onClick={() => { refresh(); paidData.refresh(); spendApi.refresh(); }} loading={loading || paidData.loading || spendApi.loading} />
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
            <Kpi label="Paid" value={paidData.loading ? "…" : total.paid.toLocaleString()} sub="Attributed accounts with a Date Paid in the range" accent="#047857" />
            <Kpi label="Paid channels" value={pct(paidTotal.n, attributed.length)} sub="Google, Bing, Meta and AI ads" />
            <Kpi
              label="Paid media spend"
              value={paidTotal.cost == null ? (spendApi.loading ? "…" : "—") : money(paidTotal.cost)}
              sub={`${per(paidTotal.cost, paidTotal.n)} per paid-channel trial, ${per(paidTotal.cost, paidTotal.paid)} per paid account`}
            />
            <Kpi label="Inbound by rep's field only" value={inboundByField.length.toLocaleString()} sub={`"Is this an Inbound Account?" = Yes with no deal or WhatConverts lead; counted as inbound, no channel to credit`} accent={inboundByField.length ? "#B45309" : undefined} />
          </KpiRow>

          <Card>
            <SectionTitle>Trials by channel</SectionTitle>
            <Note>Click a bucket to see its channels and campaigns. Trials, In trial, Still paid and Lost count trials <b>created</b> in the range; &ldquo;Paid&rdquo; counts accounts whose <b>Date Paid</b> is in the range, whenever their trial was created, so Paid % is paid ÷ trials for the period, not a cohort rate.</Note>
            <Note>
              Cost is each ad platform&apos;s spend in the date range above (Google from GA4, Meta, Microsoft Ads; ChatGPT Ads* estimated from its budget). Cost / trial and Cost / paid set that spend against the trials created and the accounts paid in the same range, so lead-to-trial and trial-to-paid lag isn&apos;t adjusted for.
              A channel&apos;s cost is all of its spend, campaigns with no trials included; a campaign row shows cost only where its name matches a campaign the platform reported.
              {spendErrors.length > 0 && <><br /><span style={{ color: "#B45309" }}>Spend not loaded: {spendErrors.join("; ")}</span></>}
              {spendApi.error && <><br /><span style={{ color: "#B45309" }}>Spend not loaded: {spendApi.error}</span></>}
            </Note>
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
                    <th className="pb-2 px-2 text-right">Lost</th>
                    <th className="pb-2 px-2 text-right" style={{ borderLeft: "1px solid #EEEEF2" }}>Cost</th>
                    <th className="pb-2 px-2 text-right">Cost / trial</th>
                    <th className="pb-2 pl-2 text-right">Cost / paid</th>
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
                    <td className="py-2 pr-3" style={{ fontWeight: 700 }}>Paid channels</td>
                    {cells(paidTotal, true)}
                  </tr>
                  <tr>
                    <td className="py-2 pr-3" style={{ fontWeight: 700 }}>Total attributed <span style={{ fontWeight: 500, color: "#94a3b8" }}>(blended)</span></td>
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
