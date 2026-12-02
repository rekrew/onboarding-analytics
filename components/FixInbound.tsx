"use client";
import { useEffect, useState } from "react";
import type { Trial } from "@/lib/trials";
import { CHECKED_BRANDS, noOriginLabel } from "@/lib/rules";
import ExportButton from "./ExportButton";
import type { Resolved } from "@/app/api/resolved/route";
import { makeHelpers, brandShort, fmtDate, thRow, chip, Card, SectionTitle, Note, DealLink, StagePill } from "./ui";

/**
 * A trial whose "Is this an Inbound Account?" is disputed by the rule (its
 * origin deal, or a WhatConverts call / web form when it has none), or was left
 * blank. With no origin deal and no WhatConverts lead the field stands, so it
 * is never flagged. Only AL and RS trials are checked; other brands have no
 * inbound pipeline.
 */
export function inboundFieldIssue(t: Trial): { should: "Yes" | "No"; says: string } | null {
  if (!CHECKED_BRANDS[t.brand]) return null;
  return t.inboundField === t.inbound ? null : { should: t.inbound, says: t.inboundField };
}

/** Trials in the page's date range whose inbound field disagrees with their lead deal. */
export default function FixInboundAlert({ trials, h, rangeLabel }: { trials: Trial[]; h: ReturnType<typeof makeHelpers>; rangeLabel: string }) {
  const [shown, setShown] = useState(50);
  const [viewResolved, setViewResolved] = useState(false);
  // Deals someone marked resolved (stored in Supabase), keyed by deal id.
  const [resolved, setResolved] = useState<Map<string, Resolved>>(new Map());
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Rows ticked for bulk Resolve / Unresolve.
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/resolved?list=inbound-field")
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j.items as Resolved[]; })
      .then((items) => { if (!cancelled) setResolved(new Map(items.map((x) => [x.dealId, x]))); })
      .catch((e) => { if (!cancelled) setResolveError(e.message); });
    return () => { cancelled = true; };
  }, []);

  /** Resolve one or several trials; `key` marks which button shows as busy. */
  async function resolve(dealIds: string[], key: string) {
    const what = dealIds.length === 1 ? "this trial" : `these ${dealIds.length} trials`;
    const note = window.prompt(`Resolve ${what} so they stop showing here. Note (optional):`, "");
    if (note === null) return;
    setBusy(key); setResolveError(null);
    try {
      const res = await fetch("/api/resolved", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ list: "inbound-field", dealIds, note }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setResolved((m) => { const n = new Map(m); for (const it of j.items as Resolved[]) n.set(it.dealId, it); return n; });
      setSelected((s) => { const n = new Set(s); dealIds.forEach((id) => n.delete(id)); return n; });
    } catch (e) { setResolveError(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  }
  async function unresolve(dealIds: string[], key: string) {
    setBusy(key); setResolveError(null);
    try {
      const res = await fetch("/api/resolved", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ list: "inbound-field", dealIds }) });
      if (!res.ok) throw new Error((await res.json()).error);
      setResolved((m) => { const n = new Map(m); dealIds.forEach((id) => n.delete(id)); return n; });
      setSelected((s) => { const n = new Set(s); dealIds.forEach((id) => n.delete(id)); return n; });
    } catch (e) { setResolveError(e instanceof Error ? e.message : String(e)); } finally { setBusy(null); }
  }

  const allIssues = trials.flatMap((t) => { const i = inboundFieldIssue(t); return i ? [{ t, i }] : []; })
    .sort((a, b) => b.t.createdAt.localeCompare(a.t.createdAt));
  const issues = allIssues.filter(({ t }) => !resolved.has(t.id));
  const resolvedIssues = allIssues.filter(({ t }) => resolved.has(t.id));
  const rows = viewResolved ? resolvedIssues : issues;
  // Only ticks on rows in the current view count.
  const picked = rows.filter(({ t }) => selected.has(t.id)).map(({ t }) => t.id);
  const visibleIds = rows.slice(0, shown).map(({ t }) => t.id);
  const allVisiblePicked = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleVisible = () => setSelected((s) => { const n = new Set(s); visibleIds.forEach((id) => (allVisiblePicked ? n.delete(id) : n.add(id))); return n; });
  const checked = trials.filter((t) => CHECKED_BRANDS[t.brand]).length;
  const count = (says: string, should: string) => issues.filter(({ i }) => i.says === says && i.should === should).length;
  const kinds = [
    { l: "Field No, has an inbound deal / WhatConverts lead", n: count("No", "Yes") },
    { l: "Field Yes, origin is a sales pipe deal", n: count("Yes", "No") },
    { l: "Blank, has an inbound deal / WhatConverts lead", n: count("(not set)", "Yes") },
    { l: "Blank, no inbound deal", n: count("(not set)", "No") },
  ].filter((k) => k.n);

  return (
    <Card style={{ borderLeft: `4px solid ${issues.length ? "#DC2626" : "#10B981"}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
      <SectionTitle>
        {issues.length
          ? `Fix now: ${issues.length.toLocaleString()} of ${checked.toLocaleString()} trials (${rangeLabel}) have the wrong “Is this an Inbound Account?”`
          : `“Is this an Inbound Account?” matches the lead deal on all ${checked.toLocaleString()} trials (${rangeLabel})`}
      </SectionTitle>
      <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      {resolvedIssues.length > 0 && (
        <button onClick={() => { setViewResolved(!viewResolved); setShown(50); setSelected(new Set()); }} style={chip(viewResolved ? "#0360E6" : "#475569", viewResolved ? "#E6EFFD" : "#F1F5F9")}>
          {viewResolved ? "Back to open ×" : `Resolved (${resolvedIssues.length})`}
        </button>
      )}
      {issues.length > 0 && (
        <ExportButton name="inbound-fix-list" rows={() => issues.map(({ t, i }) => ({
          id: t.id, createdAt: t.createdAt, Trial: t.name, "AL/RS": brandShort(t.brand), "Sales rep": t.salesRep,
          "Field says": i.says, "Should be": i.should, Status: h.stageOf(t),
          "Origin deal": t.origin ? `${h.pipelineLabel.get(t.origin.pipelineId) ?? ""} · ${t.origin.stage}` : noOriginLabel(t),
          "Origin deal ID": t.origin?.dealId ?? "", "Origin deal created": t.origin?.createdAt?.slice(0, 10) ?? "",
          "WhatConverts lead": t.wc ? `${t.wc.lead.type} · ${t.wc.lead.at.slice(0, 10)} · ${t.wc.on}` : "",
          "WhatConverts lead ID": t.wc?.lead.id ?? "",
        }))} />
      )}
      </span>
      </div>
      {resolveError && <div style={{ color: "#B45309", font: "500 12px var(--font-sans)", margin: "6px 0" }}>{resolveError}</div>}
      <Note>
        &ldquo;Is this an Inbound Account?&rdquo; should be <b>Yes</b> when the trial&apos;s latest deal in Inbound Leads, AL Sales Pipe, RS Inbound or RS Sales Pipe created before the trial is an inbound lead deal, and <b>No</b> when it&apos;s a sales pipe deal. With no such deal, a WhatConverts phone call or web form from the trial&apos;s phones or email makes it <b>Yes</b>; with neither, the rep&apos;s answer stands and isn&apos;t flagged. Blank counts as wrong.
        Use the date picker to choose which trials to check. Fixing the field in HubSpot clears the row on the next refresh; if the lead deal isn&apos;t linked yet, linking it changes &ldquo;should be&rdquo;. If a row is right as it is, <b>Resolve</b> it and it won&apos;t show here again.
      </Note>
      {rows.length > 0 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "4px 0 8px", minHeight: 26 }}>
          {picked.length > 0 ? (
            <>
              <span style={{ font: "600 12.5px var(--font-sans)", color: "var(--al-navy)" }}>{picked.length.toLocaleString()} selected</span>
              {viewResolved
                ? <button onClick={() => unresolve(picked, "bulk")} disabled={busy === "bulk"} style={chip("#475569", "#F1F5F9")}>{busy === "bulk" ? "…" : `Unresolve ${picked.length}`}</button>
                : <button onClick={() => resolve(picked, "bulk")} disabled={busy === "bulk"} style={chip("#047857", "#D1FAE5")}>{busy === "bulk" ? "…" : `Resolve ${picked.length}`}</button>}
              {picked.length < rows.length && (
                <button onClick={() => setSelected((s) => new Set([...s, ...rows.map(({ t }) => t.id)]))} style={chip("#0360E6", "#E6EFFD")}>Select all {rows.length.toLocaleString()}</button>
              )}
              <button onClick={() => setSelected(new Set())} style={chip("#475569", "#F1F5F9")}>Clear</button>
            </>
          ) : <span style={{ color: "#94a3b8", font: "500 12px var(--font-sans)" }}>Tick rows to {viewResolved ? "unresolve" : "resolve"} several at once.</span>}
        </div>
      )}
      {kinds.length > 0 && !viewResolved && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "4px 0 8px" }}>
          {kinds.map((k) => <span key={k.l} style={chip("#B91C1C", "#FEE2E2")}>{k.l}: <b>{k.n.toLocaleString()}</b></span>)}
        </div>
      )}
      {rows.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)" }}>
            <thead>
              <tr style={thRow}>
                <th className="pb-2 pr-2" style={{ width: 24 }}>
                  <input type="checkbox" checked={allVisiblePicked} onChange={toggleVisible} aria-label="Select all shown rows" title="Select all shown rows" />
                </th>
                <th className="pb-2 pr-3">Trial</th>
                <th className="pb-2 px-2">Opened</th>
                <th className="pb-2 px-2">AL/RS</th>
                <th className="pb-2 px-2">Sales rep</th>
                <th className="pb-2 px-2">Field says</th>
                <th className="pb-2 px-2">Should be</th>
                <th className="pb-2 px-2">Inbound lead deal</th>
                <th className="pb-2 px-2">Status</th>
                <th className="pb-2 pl-2">{viewResolved ? "Resolved" : ""}</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map(({ t, i }) => {
                const res = resolved.get(t.id);
                return (
                <tr key={t.id} style={{ borderTop: "1px solid #F1F1F4", verticalAlign: "top", background: selected.has(t.id) ? "#F0F6FF" : undefined }}>
                  <td className="py-2 pr-2"><input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Select ${t.name}`} /></td>
                  <td className="py-2 pr-3"><DealLink href={h.dealUrl(t.id)} strong>{t.name}</DealLink></td>
                  <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>{fmtDate(t.createdAt)}</td>
                  <td className="py-2 px-2">{brandShort(t.brand)}</td>
                  <td className="py-2 px-2">{t.salesRep}</td>
                  <td className="py-2 px-2"><span style={chip("#B91C1C", "#FEE2E2")}>{i.says}</span></td>
                  <td className="py-2 px-2"><span style={chip("#047857", "#D1FAE5")}>{i.should}</span></td>
                  <td className="py-2 px-2" style={{ minWidth: 180 }}>
                    {t.lead
                      ? <><DealLink href={h.dealUrl(t.lead.dealId)}>{h.pipelineLabel.get(t.lead.pipelineId)}</DealLink> <span style={{ color: "#64748b" }}>· {t.lead.stage}</span></>
                      : t.wc
                        ? <span title={`Lead ${t.wc.lead.id} · matched on ${t.wc.on}`}>WhatConverts {t.wc.lead.type.toLowerCase()} <span style={{ color: "#64748b" }}>· {fmtDate(t.wc.lead.at)}</span></span>
                        : <span style={{ color: "#64748b" }}>{t.origin ? "None" : noOriginLabel(t)}</span>}
                  </td>
                  <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}><StagePill t={t} h={h} /></td>
                  <td className="py-2 pl-2" style={{ whiteSpace: "nowrap" }}>
                    {res ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <span style={{ color: "#64748b" }}>{fmtDate(res.at)}{res.by ? ` · ${res.by.split("@")[0]}` : ""}</span>
                        {res.note && <span style={{ color: "#334155", whiteSpace: "normal", maxWidth: 240 }}>{res.note}</span>}
                        <button onClick={() => unresolve([t.id], t.id)} disabled={busy === t.id} style={{ ...chip("#475569", "#F1F5F9"), alignSelf: "flex-start" }}>{busy === t.id ? "…" : "Unresolve"}</button>
                      </div>
                    ) : (
                      <button onClick={() => resolve([t.id], t.id)} disabled={busy === t.id} style={chip("#047857", "#D1FAE5")}>{busy === t.id ? "…" : "Resolve"}</button>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length > shown && (
            <button onClick={() => setShown(shown + 100)} style={{ ...chip("#0360E6", "#E6EFFD"), marginTop: 10 }}>
              Show more ({(rows.length - shown).toLocaleString()} left)
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
