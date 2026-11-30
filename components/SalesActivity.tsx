"use client";
import { useMemo, useState } from "react";
import DateRangePicker from "./DateRangePicker";
import type { Lead, FeedItem } from "@/lib/leads";
import {
  useApi, defaultRange, dealLinkFor, BRAND_OPTIONS, brandShort, pct, fmtDate, fmtDays, median, DAY, thRow, chip,
  Card, SectionTitle, Note, Kpi, KpiRow, Segmented, FilterBar, RefreshButton, PageHeader, LoadState, Page, Body, Bar,
  DealLink, type BrandFilter,
} from "./ui";

interface LeadsResponse { leads: Lead[]; portal: { portalId: number | null; uiDomain: string } }
interface FeedResponse { items: FeedItem[]; portal: { portalId: number | null; uiDomain: string } }

const OPEN = new Set(["new", "working", "pool"]);
const AGES = [0, 1, 3, 7, 14, 21, 30, 45, 60];
const now = () => Date.now();
const idleDays = (l: Lead) => (now() - new Date(l.lastActivity ?? l.createdAt).getTime()) / DAY;
const hasNextStep = (l: Lead) => !!l.nextActivity && new Date(l.nextActivity).getTime() >= now();
/** Gone quiet: no activity for more than `n` days and nothing scheduled (a booked call-back isn't neglect). */
const isIdle = (l: Lead, n: number) => idleDays(l) > n && !hasNextStep(l);

export default function SalesActivity() {
  const [range, setRange] = useState(defaultRange);
  const leadsApi = useApi<LeadsResponse>(`/api/leads?startDate=${range.startDate}&endDate=${range.endDate}&dateBy=created`);
  const [brand, setBrand] = useState<BrandFilter>("all");
  const [threshold, setThreshold] = useState("14");
  const [stageFilter, setStageFilter] = useState<string | null>(null);
  const [shown, setShown] = useState(50);

  const dealUrl = dealLinkFor(leadsApi.data?.portal);
  const N = Number(threshold);
  const leads = (leadsApi.data?.leads ?? []).filter((l) => brand === "all" || l.brand === brand);
  const real = leads.filter((l) => l.status !== "junk");
  const open = real.filter((l) => OPEN.has(l.status));
  const idle = open.filter((l) => isIdle(l, N));
  const handoffHours = real.flatMap((l) => (l.handoffAt ? [(new Date(l.handoffAt).getTime() - new Date(l.createdAt).getTime()) / 3_600_000] : []));

  // Of the leads still open on day X, how many went on to close won.
  const survival = useMemo(() => AGES.map((x) => {
    const elig = real.filter((l) => {
      const c = new Date(l.createdAt).getTime();
      if (now() - c < x * DAY) return false;
      const end = l.wonAt ? new Date(l.wonAt).getTime() : l.closedAt ? new Date(l.closedAt).getTime() : now();
      return end - c >= x * DAY;
    });
    return { x, n: elig.length, won: elig.filter((l) => l.wonAt).length };
  }), [real]);
  const cutoff = survival.find((s) => s.n >= 20 && s.won / s.n < 0.1);

  const byStage = useMemo(() => {
    const m = new Map<string, { open: number; idle: number; noNext: number; idles: number[] }>();
    for (const l of open) {
      const r = m.get(l.stage) ?? { open: 0, idle: 0, noNext: 0, idles: [] };
      r.open++;
      if (isIdle(l, N)) r.idle++;
      if (!hasNextStep(l)) r.noNext++;
      r.idles.push(idleDays(l));
      m.set(l.stage, r);
    }
    return [...m.entries()].sort((a, b) => b[1].idle - a[1].idle || b[1].open - a[1].open);
  }, [open, N]);

  const byRep = useMemo(() => {
    const m = new Map<string, { handed: number; hours: number[]; won: number; openNow: number; idleNow: number }>();
    for (const l of real) {
      if (!l.handoffTo) continue;
      const r = m.get(l.handoffTo) ?? { handed: 0, hours: [], won: 0, openNow: 0, idleNow: 0 };
      r.handed++;
      r.hours.push((new Date(l.handoffAt!).getTime() - new Date(l.createdAt).getTime()) / 3_600_000);
      if (l.status === "won") r.won++;
      if (OPEN.has(l.status)) { r.openNow++; if (isIdle(l, N)) r.idleNow++; }
      m.set(l.handoffTo, r);
    }
    return [...m.entries()].sort((a, b) => b[1].handed - a[1].handed);
  }, [real, N]);
  const neverHanded = real.filter((l) => !l.handoffTo);

  const list = (stageFilter ? idle.filter((l) => l.stage === stageFilter) : idle).sort((a, b) => idleDays(b) - idleDays(a));
  const fmtHours = (h: number | null) => (h == null ? "—" : h < 48 ? `${Math.round(h)}h` : `${Math.round(h / 24)}d`);

  return (
    <Page>
      <PageHeader
        title="Sales Activity"
        intro={<>Inbound lead deals (Inbound Leads, RS Inbound) created in the range: which open leads have gone quiet, where they sit, how they&apos;re handed off, and how long a lead is worth working.</>}
      >
        <RefreshButton onClick={leadsApi.refresh} loading={leadsApi.loading} />
        <DateRangePicker value={range} onChange={(r) => { setRange(r); setShown(50); }} />
      </PageHeader>

      <FilterBar>
        <Segmented label="AL/RS" value={brand} onChange={(v) => setBrand(v as BrandFilter)} options={BRAND_OPTIONS} />
        <Segmented label="Idle after" value={threshold} onChange={(v) => { setThreshold(v); setShown(50); }}
          options={[{ v: "3", l: "3 days" }, { v: "7", l: "7 days" }, { v: "14", l: "14 days" }, { v: "30", l: "30 days" }]} />
        {stageFilter && <button onClick={() => setStageFilter(null)} style={chip("#0360E6", "#E6EFFD")}>Stage: {stageFilter} ×</button>}
      </FilterBar>

      <LoadState loading={leadsApi.loading} error={leadsApi.error} hasData={!!leadsApi.data} />

      {leadsApi.data && (
        <Body loading={leadsApi.loading}>
          <KpiRow>
            <Kpi label="Open leads" value={open.length.toLocaleString()} sub="Not won, lost or junk" />
            <Kpi label={`Idle > ${N} days`} value={idle.length.toLocaleString()} sub={`${pct(idle.length, open.length)} of open leads · no activity and nothing scheduled`} accent={idle.length ? "#B45309" : undefined} />
            <Kpi label="No next step" value={open.filter((l) => !hasNextStep(l)).length.toLocaleString()} sub={`${pct(open.filter((l) => !hasNextStep(l)).length, open.length)} of open leads have nothing scheduled`} />
            <Kpi label="Never touched" value={open.filter((l) => !l.activities).length.toLocaleString()} sub="Open with zero sales activities" />
            <Kpi label="Median time to handoff" value={fmtHours(median(handoffHours))} sub="Created → first “… Working” stage" />
          </KpiRow>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 24, alignItems: "start" }}>
            <Card>
              <SectionTitle>How long should a lead sit?</SectionTitle>
              <Note>Of the leads still open on each day after they came in, the share that went on to close won. Junk leads are left out.</Note>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {survival.map((s) => {
                  const rate = s.n ? s.won / s.n : 0;
                  return (
                    <div key={s.x} style={{ display: "grid", gridTemplateColumns: "70px 1fr 120px", gap: 10, alignItems: "center", font: "500 12.5px var(--font-sans)" }}>
                      <span style={{ color: "var(--al-navy)", fontWeight: 600 }}>Day {s.x}</span>
                      <span style={{ height: 14, borderRadius: 3, background: rate >= 0.1 ? "#10b981" : "#f59e0b", width: `${Math.min(100, rate * 300)}%`, minWidth: s.won ? 3 : 0 }} />
                      <span style={{ textAlign: "right" }}><b>{pct(s.won, s.n)}</b> <span style={{ color: "#94a3b8" }}>{s.won}/{s.n}</span></span>
                    </div>
                  );
                })}
              </div>
              <Note>
                {cutoff
                  ? <>From <b>day {cutoff.x}</b>, fewer than 1 in 10 leads still open goes on to close. Past that, a lead is better moved to a nurture sequence or closed out than left sitting.</>
                  : <>Not enough data in this range to find where the odds drop below 1 in 10.</>}
                {" "}Recent leads haven&apos;t had time to close, so use a range that ends at least a month ago for a firmer read.
              </Note>
            </Card>

            <Card>
              <SectionTitle>Where idle leads sit</SectionTitle>
              <Note>Open leads by current stage. Idle means no activity for {N}+ days and nothing scheduled. Click a stage to list its idle leads.</Note>
              <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)", whiteSpace: "nowrap" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Stage</th>
                    <th className="pb-2 px-2 text-right">Open</th>
                    <th className="pb-2 px-2 text-right">Idle &gt; {N}d</th>
                    <th className="pb-2 px-2 text-right">No next step</th>
                    <th className="pb-2 pl-2 text-right">Median idle</th>
                  </tr>
                </thead>
                <tbody>
                  {byStage.map(([stage, r]) => (
                    <tr key={stage} onClick={() => setStageFilter(stageFilter === stage ? null : stage)} className="hover:bg-gray-50"
                      style={{ cursor: "pointer", borderTop: "1px solid #F1F1F4", background: stageFilter === stage ? "#E6EFFD" : undefined }}>
                      <td className="py-1.5 pr-3" style={{ fontWeight: 600 }}>{stage}</td>
                      <td className="py-1.5 px-2 text-right">{r.open}</td>
                      <td className="py-1.5 px-2 text-right" style={{ color: r.idle ? "#B45309" : "#cbd5e1", fontWeight: 700 }}>{r.idle || "—"}</td>
                      <td className="py-1.5 px-2 text-right">{r.noNext}</td>
                      <td className="py-1.5 pl-2 text-right">{fmtDays(median(r.idles))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))", gap: 24, alignItems: "start" }}>
            <Card>
              <SectionTitle>Handoff</SectionTitle>
              <Note>
                Leads are handed off by moving them into a &ldquo;&lt;Rep&gt; Working&rdquo; stage (Deal Owner is set on only a minority). Time is from the
                lead coming in to its first Working stage. {neverHanded.length.toLocaleString()} leads in range never went through one
                ({real.filter((l) => !l.handoffTo && l.status === "won").length} of them still closed won).
              </Note>
              <table className="w-full text-left" style={{ font: "500 13px var(--font-sans)", whiteSpace: "nowrap" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Rep</th>
                    <th className="pb-2 px-2 text-right">Handed</th>
                    <th className="pb-2 px-2 text-right">Median to handoff</th>
                    <th className="pb-2 px-2 text-right">Won</th>
                    <th className="pb-2 px-2 text-right">Open now</th>
                    <th className="pb-2 pl-2 text-right">Idle &gt; {N}d</th>
                  </tr>
                </thead>
                <tbody>
                  {byRep.map(([rep, r]) => (
                    <tr key={rep} style={{ borderTop: "1px solid #F1F1F4" }}>
                      <td className="py-1.5 pr-3" style={{ fontWeight: 600 }}>{rep}<Bar value={r.handed} max={byRep[0]?.[1].handed ?? 1} /></td>
                      <td className="py-1.5 px-2 text-right">{r.handed}</td>
                      <td className="py-1.5 px-2 text-right">{fmtHours(median(r.hours))}</td>
                      <td className="py-1.5 px-2 text-right" style={{ color: "#047857" }}>{r.won} <span style={{ color: "#94a3b8" }}>{pct(r.won, r.handed)}</span></td>
                      <td className="py-1.5 px-2 text-right">{r.openNow || "—"}</td>
                      <td className="py-1.5 pl-2 text-right" style={{ color: r.idleNow ? "#B45309" : "#cbd5e1", fontWeight: 700 }}>{r.idleNow || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card>
              <SectionTitle>When does it trigger an email?</SectionTitle>
              <Note>From the enabled HubSpot workflows that send emails (checked Nov 30, 2026):</Note>
              <ul style={{ margin: 0, paddingLeft: 18, font: "500 12.5px/1.7 var(--font-sans)", color: "#334155" }}>
                <li><b>Form submissions</b> send the lead an email right away or after 3 minutes: Pricing (AL and RS), Talk to Sales with or without a booked meeting (AL and RS), and the AL Welcome Packet.</li>
                <li><b>Closed lost</b> enrolls the contact in the 6-email &ldquo;Retargeting Campaign&rdquo; over about 38 days.</li>
                <li>Onboarding 2 stages trigger Sendblue texts (In Trial, Needs To Pay, Google review), not emails.</li>
                <li style={{ color: "#B45309" }}><b>Nothing fires when a lead deal sits idle.</b> No workflow emails the lead or alerts the rep based on time since last activity.</li>
              </ul>
              <Note>
                The curve above suggests where one would fit: alert the rep when an open lead has gone a few days with no activity and nothing
                scheduled, and move it to a nurture email sequence once it&apos;s past day {cutoff?.x ?? 7}, when its odds of closing fall below 1 in 10.
              </Note>
            </Card>
          </div>

          <Card>
            <SectionTitle>{stageFilter ? `Idle leads in ${stageFilter}` : "Idle leads"} ({list.length})</SectionTitle>
            <div style={{ overflowX: "auto", marginTop: 12 }}>
              <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)", whiteSpace: "nowrap" }}>
                <thead>
                  <tr style={thRow}>
                    <th className="pb-2 pr-3">Lead</th>
                    <th className="pb-2 px-2">AL/RS</th>
                    <th className="pb-2 px-2">Stage</th>
                    <th className="pb-2 px-2">Came in</th>
                    <th className="pb-2 px-2">Last activity</th>
                    <th className="pb-2 px-2 text-right">Days idle</th>
                    <th className="pb-2 px-2 text-right">Activities</th>
                    <th className="pb-2 px-2 text-right">Calls</th>
                    <th className="pb-2 px-2">Next step</th>
                    <th className="pb-2 pl-2">Owner</th>
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, shown).map((l) => (
                    <tr key={l.id} style={{ borderTop: "1px solid #F1F1F4" }}>
                      <td className="py-1.5 pr-3"><DealLink href={dealUrl(l.id)} strong>{l.name}</DealLink></td>
                      <td className="py-1.5 px-2">{brandShort(l.brand)}</td>
                      <td className="py-1.5 px-2">{l.stage}</td>
                      <td className="py-1.5 px-2">{fmtDate(l.createdAt)}</td>
                      <td className="py-1.5 px-2">{fmtDate(l.lastActivity)}</td>
                      <td className="py-1.5 px-2 text-right" style={{ fontWeight: 700, color: "#B45309" }}>{Math.floor(idleDays(l))}</td>
                      <td className="py-1.5 px-2 text-right">{l.activities}</td>
                      <td className="py-1.5 px-2 text-right">{l.calls}</td>
                      <td className="py-1.5 px-2">{hasNextStep(l) ? fmtDate(l.nextActivity) : <span style={{ color: "#B91C1C" }}>None</span>}</td>
                      <td className="py-1.5 pl-2">{l.owner ?? <span style={{ color: "#cbd5e1" }}>—</span>}</td>
                    </tr>
                  ))}
                  {list.length === 0 && <tr><td colSpan={10} className="py-8 text-center text-gray-400">No idle leads</td></tr>}
                </tbody>
              </table>
            </div>
            {list.length > shown && (
              <button onClick={() => setShown((n) => n + 100)} className="mt-3 border border-gray-200 rounded-lg px-3 py-1.5 bg-white hover:bg-gray-50"
                style={{ font: "600 12.5px var(--font-sans)", color: "var(--al-navy)", cursor: "pointer" }}>
                Show more ({(list.length - shown).toLocaleString()} left)
              </button>
            )}
          </Card>

          <ActivityFeed brand={brand} />
        </Body>
      )}
    </Page>
  );
}

const TYPE_STYLE: Record<FeedItem["type"], { color: string; bg: string; label: string }> = {
  call: { color: "#0360E6", bg: "#E6EFFD", label: "Call" },
  meeting: { color: "#7C3AED", bg: "#EDE9FE", label: "Meeting" },
  note: { color: "#475569", bg: "#F1F5F9", label: "Note" },
  task: { color: "#B45309", bg: "#FEF3C7", label: "Task" },
};

function ActivityFeed({ brand }: { brand: BrandFilter }) {
  const [days, setDays] = useState("1");
  const feed = useApi<FeedResponse>(`/api/feed?days=${days}`);
  const [rep, setRep] = useState("all");
  const [shown, setShown] = useState(100);
  const dealUrl = dealLinkFor(feed.data?.portal);
  const items = (feed.data?.items ?? []).filter((i) => (brand === "all" || i.brand === brand));
  const reps = [...new Set(items.map((i) => i.owner ?? "(no owner)"))].sort();
  const list = items.filter((i) => rep === "all" || (i.owner ?? "(no owner)") === rep);
  const counts = (["call", "meeting", "note", "task"] as const).map((t) => [t, list.filter((i) => i.type === t).length] as const);

  return (
    <Card>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <SectionTitle>Activity feed</SectionTitle>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <Segmented label="Last" value={days} onChange={(v) => { setDays(v); setShown(100); }} options={[{ v: "1", l: "24h" }, { v: "3", l: "3 days" }, { v: "7", l: "7 days" }]} />
          <select value={rep} onChange={(e) => { setRep(e.target.value); setShown(100); }} className="border border-gray-200 rounded-lg px-2 py-1 bg-white"
            style={{ font: "600 12.5px var(--font-sans)", color: "var(--al-navy)" }}>
            <option value="all">All reps</option>
            {reps.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <RefreshButton onClick={feed.refresh} loading={feed.loading} />
        </div>
      </div>
      <Note>
        Calls, meetings, notes and tasks logged on inbound lead deals.{" "}
        {counts.map(([t, n]) => `${n} ${TYPE_STYLE[t].label.toLowerCase()}${n === 1 ? "" : "s"}`).join(" · ")}.{" "}
        Emails aren&apos;t shown: the HubSpot app the dashboard uses doesn&apos;t have permission to read sales emails yet.
      </Note>
      {feed.error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 text-sm">{feed.error}</div>}
      {feed.loading && !feed.data && <div style={{ padding: 24, textAlign: "center", color: "#64748b", font: "500 13px var(--font-sans)" }}>Loading activity…</div>}
      <div style={{ display: "flex", flexDirection: "column", opacity: feed.loading ? 0.5 : 1 }}>
        {list.slice(0, shown).map((i) => {
          const s = TYPE_STYLE[i.type];
          return (
            <div key={`${i.type}-${i.id}`} style={{ display: "grid", gridTemplateColumns: "92px 76px minmax(140px, 200px) 1fr", gap: 12, padding: "8px 0", borderTop: "1px solid #F1F1F4", alignItems: "start", font: "500 12.5px/1.45 var(--font-sans)" }}>
              <span style={{ color: "#64748b", whiteSpace: "nowrap" }}>{new Date(i.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
              <span><span style={chip(s.color, s.bg)}>{s.label}</span></span>
              <span style={{ minWidth: 0 }}>
                <DealLink href={dealUrl(i.dealId)}>{i.dealName}</DealLink>
                <div style={{ color: "#94a3b8", fontSize: 11 }}>{brandShort(i.brand)} · {i.dealStage}</div>
              </span>
              <span style={{ minWidth: 0 }}>
                <b style={{ color: "var(--al-navy)" }}>{i.owner ?? "(no owner)"}</b> · {i.title}
                {i.detail && <div style={{ color: "#64748b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={i.detail}>{i.detail}</div>}
              </span>
            </div>
          );
        })}
        {feed.data && list.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "#94a3b8" }}>No activity</div>}
      </div>
      {list.length > shown && (
        <button onClick={() => setShown((n) => n + 100)} className="mt-3 border border-gray-200 rounded-lg px-3 py-1.5 bg-white hover:bg-gray-50"
          style={{ font: "600 12.5px var(--font-sans)", color: "var(--al-navy)", cursor: "pointer" }}>
          Show more ({(list.length - shown).toLocaleString()} left)
        </button>
      )}
    </Card>
  );
}
