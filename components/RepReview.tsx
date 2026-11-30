"use client";
import { useMemo, useState } from "react";
import type { Lead } from "@/lib/leads";
import type { HistoryItem, RepSummary } from "@/lib/review";
import { fmtDate, thRow, chip, DAY, Card, SectionTitle, Note, DealLink, brandShort } from "./ui";

/** The only stage a rep should be holding a lead in. */
const ALLOWED = /scheduled appt/i;
type Verdict = "ok" | "review" | "other";
const verdictOf = (l: Lead): Verdict => (ALLOWED.test(l.stage) ? "ok" : l.status === "working" ? "review" : "other");
const VERDICT: Record<Verdict, { label: string; color: string; bg: string }> = {
  ok: { label: "OK · Scheduled Appt", color: "#047857", bg: "#D1FAE5" },
  review: { label: "Needs review", color: "#B91C1C", bg: "#FEE2E2" },
  other: { label: "Not an appointment", color: "#B45309", bg: "#FEF3C7" },
};
const ACTION_STYLE: Record<string, { color: string; bg: string }> = {
  "follow up": { color: "#0360E6", bg: "#E6EFFD" },
  "send something": { color: "#6D28D9", bg: "#EDE9FE" },
  "give up": { color: "#475569", bg: "#F1F5F9" },
};
const daysSince = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / DAY) : null);

export default function RepReview({ open, dealUrl }: { open: Lead[]; dealUrl: (id: string) => string | undefined }) {
  const reps = useMemo(() => {
    const m = new Map<string, { held: number; ok: number; review: number; other: number }>();
    for (const l of open) {
      if (!l.holder) continue;
      const r = m.get(l.holder) ?? { held: 0, ok: 0, review: 0, other: 0 };
      r.held++;
      r[verdictOf(l)]++;
      m.set(l.holder, r);
    }
    return [...m.entries()].sort((a, b) => b[1].review - a[1].review || b[1].held - a[1].held);
  }, [open]);
  const unheld = open.filter((l) => !l.holder).length;

  const [rep, setRep] = useState<string | null>(null);
  const selected = rep ?? reps[0]?.[0] ?? null;
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const held = open
    .filter((l) => l.holder === selected)
    .sort((a, b) => ["review", "other", "ok"].indexOf(verdictOf(a)) - ["review", "other", "ok"].indexOf(verdictOf(b))
      || (daysSince(b.stageEnteredAt) ?? 0) - (daysSince(a.stageEnteredAt) ?? 0));
  const flagged = held.filter((l) => verdictOf(l) === "review");
  const rows = onlyFlagged ? flagged : held;

  // Expanded deal histories.
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [histories, setHistories] = useState<Record<string, HistoryItem[] | "loading" | { error: string }>>({});
  async function toggle(id: string) {
    setOpenRow(openRow === id ? null : id);
    if (histories[id]) return;
    setHistories((h) => ({ ...h, [id]: "loading" }));
    try {
      const res = await fetch(`/api/deal-history?id=${id}`);
      const json = await res.json();
      setHistories((h) => ({ ...h, [id]: res.ok ? json.items : { error: json.error ?? "Failed" } }));
    } catch (e: any) {
      setHistories((h) => ({ ...h, [id]: { error: e.message } }));
    }
  }

  // Manager summaries, per rep.
  const [summaries, setSummaries] = useState<Record<string, RepSummary>>({});
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const summary = selected ? summaries[selected] : undefined;
  const ai = new Map(summary?.deals.map((d) => [d.dealId, d]) ?? []);

  async function summarize(fresh = false) {
    if (!selected || !flagged.length) return;
    setSummarizing(true); setSummaryError(null);
    try {
      const res = await fetch("/api/rep-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rep: selected, fresh,
          deals: flagged.map((l) => ({ id: l.id, name: l.name, stage: l.stage, createdAt: l.createdAt, stageEnteredAt: l.stageEnteredAt, calls: l.calls, lastTouchAt: l.lastTouchAt })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      setSummaries((s) => ({ ...s, [selected]: json }));
    } catch (e: any) {
      setSummaryError(e.message);
    } finally {
      setSummarizing(false);
    }
  }

  function summaryText(): string {
    if (!summary || !selected) return "";
    const byId = new Map(flagged.map((l) => [l.id, l]));
    const lines = [
      `Lead review: ${selected} — ${fmtDate(summary.generatedAt)}`,
      `${selected} holds ${held.length} open leads: ${held.filter((l) => verdictOf(l) === "ok").length} Scheduled Appt, ${flagged.length} in a Working stage (need review).`,
      "",
      summary.overview,
      "",
    ];
    for (const d of summary.deals) {
      const l = byId.get(d.dealId);
      if (!l) continue;
      lines.push(
        `• ${l.name} — ${l.stage}, ${daysSince(l.stageEnteredAt) ?? "?"}d in stage, ${l.calls} calls`,
        `  Why: ${d.why}`,
        `  Recommend: ${d.action.toUpperCase()} — ${d.next}`,
        `  ${dealUrl(l.id) ?? ""}`,
        "",
      );
    }
    return lines.join("\n");
  }
  async function copy() {
    await navigator.clipboard.writeText(summaryText());
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  function download() {
    const url = URL.createObjectURL(new Blob([summaryText()], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `lead-review-${selected?.replace(/\W+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const btn = (primary = false): React.CSSProperties => ({
    border: primary ? "none" : "1px solid #E2E8F0", background: primary ? "var(--al-blue)" : "#fff", color: primary ? "#fff" : "#334155",
    borderRadius: 8, padding: "6px 12px", font: "600 12.5px var(--font-sans)", cursor: "pointer",
  });

  return (
    <Card>
      <SectionTitle>Rep review: what each rep is holding</SectionTitle>
      <Note>
        A rep holds an open lead when it&apos;s in their &ldquo;Working&rdquo; stage, else when they&apos;re its Deal Owner, else when they logged its most recent call, note or meeting.
        Reps should only hold <b>Scheduled Appt</b> leads; anything in a Working stage is flagged for review.
        {unheld ? ` ${unheld} open leads have no holder (no Working stage, owner or logged activity).` : ""}
      </Note>

      <div style={{ overflowX: "auto", marginTop: 8 }}>
        <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)" }}>
          <thead>
            <tr style={thRow}>
              <th className="pb-2 pr-3">Rep</th>
              <th className="pb-2 px-2 text-right">Holding</th>
              <th className="pb-2 px-2 text-right">Scheduled Appt</th>
              <th className="pb-2 px-2 text-right">Needs review (Working)</th>
              <th className="pb-2 pl-2 text-right">Other stages</th>
            </tr>
          </thead>
          <tbody>
            {reps.map(([name, r]) => {
              const sel = name === selected;
              return (
                <tr key={name} onClick={() => { setRep(name); setOpenRow(null); }}
                  style={{ borderTop: "1px solid #F1F1F4", cursor: "pointer", background: sel ? "#EEF4FE" : undefined }}>
                  <td className="py-1.5 pr-3" style={{ fontWeight: 700, color: "var(--al-navy)" }}>{name}</td>
                  <td className="py-1.5 px-2 text-right">{r.held}</td>
                  <td className="py-1.5 px-2 text-right" style={{ color: r.ok ? "#047857" : "#cbd5e1" }}>{r.ok || "—"}</td>
                  <td className="py-1.5 px-2 text-right" style={{ color: r.review ? "#B91C1C" : "#cbd5e1", fontWeight: r.review ? 700 : 500 }}>{r.review || "—"}</td>
                  <td className="py-1.5 pl-2 text-right" style={{ color: r.other ? "#B45309" : "#cbd5e1" }}>{r.other || "—"}</td>
                </tr>
              );
            })}
            {!reps.length && <tr><td colSpan={5} className="py-6 text-center text-gray-400">No open leads with a holder</td></tr>}
          </tbody>
        </table>
      </div>

      {selected && (
        <div style={{ marginTop: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <label style={{ font: "600 12px var(--font-sans)", color: "#64748b" }}>Rep</label>
              <select value={selected} onChange={(e) => { setRep(e.target.value); setOpenRow(null); }}
                style={{ border: "1px solid #E2E8F0", borderRadius: 8, padding: "6px 10px", font: "600 13px var(--font-sans)", color: "var(--al-navy)" }}>
                {reps.map(([name, r]) => <option key={name} value={name}>{name} ({r.held})</option>)}
              </select>
              <button onClick={() => setOnlyFlagged(!onlyFlagged)} style={chip(onlyFlagged ? "#B91C1C" : "#475569", onlyFlagged ? "#FEE2E2" : "#F1F5F9")}>
                {onlyFlagged ? "Showing needs review only ×" : "Show needs review only"}
              </button>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {summary && <button onClick={copy} style={btn()}>{copied ? "Copied" : "Copy summary"}</button>}
              {summary && <button onClick={download} style={btn()}>Download .txt</button>}
              <button onClick={() => summarize(!!summary)} disabled={summarizing || !flagged.length} style={{ ...btn(true), opacity: summarizing || !flagged.length ? 0.5 : 1 }}>
                {summarizing ? "Reading notes…" : summary ? "Redo summary" : `Summarize ${flagged.length} flagged for manager`}
              </button>
            </div>
          </div>
          {summaryError && <div style={{ marginTop: 8, color: "#B91C1C", font: "500 12.5px var(--font-sans)" }}>{summaryError}</div>}
          {summary && (
            <div style={{ marginTop: 12, padding: "12px 14px", background: "#F8FAFC", border: "1px solid #E2E8F0", borderRadius: 10, font: "500 13px/1.6 var(--font-sans)", color: "#1e293b" }}>
              <div style={{ font: "700 11px var(--font-sans)", letterSpacing: "0.06em", textTransform: "uppercase", color: "#64748b", marginBottom: 4 }}>
                Summary for the sales manager · written by Claude from the deal notes, {fmtDate(summary.generatedAt)}
              </div>
              {summary.overview}
            </div>
          )}

          <div style={{ overflowX: "auto", marginTop: 12 }}>
            <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)" }}>
              <thead>
                <tr style={thRow}>
                  <th className="pb-2 pr-3">Lead</th>
                  <th className="pb-2 px-2">Stage</th>
                  <th className="pb-2 px-2">Verdict</th>
                  <th className="pb-2 px-2 text-right">Days in stage</th>
                  <th className="pb-2 px-2 text-right">Calls</th>
                  <th className="pb-2 px-2">Last touched</th>
                  <th className="pb-2 pl-2">{summary ? "Why it's stuck · recommendation" : "Held via"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => {
                  const v = VERDICT[verdictOf(l)];
                  const s = ai.get(l.id);
                  const h = histories[l.id];
                  const isOpen = openRow === l.id;
                  return [
                    <tr key={l.id} onClick={() => toggle(l.id)} style={{ borderTop: "1px solid #F1F1F4", verticalAlign: "top", cursor: "pointer", background: isOpen ? "#F8FAFC" : undefined }}>
                      <td className="py-2 pr-3" style={{ minWidth: 180 }}>
                        <span style={{ color: "#94a3b8", marginRight: 4 }}>{isOpen ? "▾" : "▸"}</span>
                        <span onClick={(e) => e.stopPropagation()}><DealLink href={dealUrl(l.id)} strong>{l.name}</DealLink></span>
                        <span style={{ color: "#94a3b8" }}> · {brandShort(l.brand)}</span>
                      </td>
                      <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>{l.stage}</td>
                      <td className="py-2 px-2"><span style={{ ...chip(v.color, v.bg), whiteSpace: "nowrap" }}>{v.label}</span></td>
                      <td className="py-2 px-2 text-right">{daysSince(l.stageEnteredAt) ?? "—"}</td>
                      <td className="py-2 px-2 text-right" style={{ color: l.calls ? undefined : "#B45309" }}>{l.calls}</td>
                      <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>
                        {l.lastTouchAt ? <>{fmtDate(l.lastTouchAt)} <span style={{ color: "#94a3b8" }}>({daysSince(l.lastTouchAt)}d{l.lastTouchBy ? `, ${l.lastTouchBy.split(" ")[0]}` : ""})</span></> : <span style={{ color: "#B45309" }}>Never</span>}
                      </td>
                      <td className="py-2 pl-2" style={{ minWidth: 260 }}>
                        {s ? (
                          <>
                            <div>{s.why}</div>
                            <div style={{ marginTop: 4 }}>
                              <span style={{ ...chip(ACTION_STYLE[s.action]?.color ?? "#475569", ACTION_STYLE[s.action]?.bg ?? "#F1F5F9"), marginRight: 6 }}>{s.action}</span>
                              <span style={{ color: "#334155" }}>{s.next}</span>
                            </div>
                          </>
                        ) : <span style={{ color: "#64748b" }}>{l.holderVia === "stage" ? "Working stage" : l.holderVia === "owner" ? "Deal Owner" : "Last touch"}</span>}
                      </td>
                    </tr>,
                    isOpen && (
                      <tr key={l.id + ":h"} style={{ background: "#F8FAFC" }}>
                        <td colSpan={7} className="pb-3 px-3">
                          {h === "loading" && <div style={{ color: "#94a3b8", padding: 8 }}>Loading notes and calls…</div>}
                          {h && typeof h === "object" && "error" in h && <div style={{ color: "#B91C1C", padding: 8 }}>{h.error}</div>}
                          {Array.isArray(h) && !h.length && <div style={{ color: "#94a3b8", padding: 8 }}>Nothing logged on this deal.</div>}
                          {Array.isArray(h) && h.length > 0 && (
                            <div style={{ display: "grid", gap: 6, maxHeight: 360, overflowY: "auto", padding: "4px 0" }}>
                              {h.map((it, i) => (
                                <div key={i} style={{ display: "grid", gridTemplateColumns: "96px 1fr", gap: 10, font: "500 12.5px/1.5 var(--font-sans)" }}>
                                  <div style={{ color: "#64748b", whiteSpace: "nowrap" }}>{fmtDate(it.at)}</div>
                                  <div>
                                    <b style={{ color: "var(--al-navy)", textTransform: "capitalize" }}>{it.type}</b>
                                    {it.by && <span style={{ color: "#64748b" }}> · {it.by}</span>}
                                    {it.title && it.type !== "note" && <span> · {it.title}</span>}
                                    {it.meta && <span style={{ color: "#64748b" }}> · {it.meta}</span>}
                                    {it.body && <div style={{ color: "#334155", whiteSpace: "pre-wrap" }}>{it.body}</div>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    ),
                  ];
                })}
                {!rows.length && <tr><td colSpan={7} className="py-6 text-center text-gray-400">Nothing to show</td></tr>}
              </tbody>
            </table>
          </div>
          <Note>
            &ldquo;Summarize&rdquo; sends this rep&apos;s flagged deals and their notes to Claude (Anthropic&apos;s API) and shows its read here. Nothing is sent to the manager or anyone else; copy or download it to pass it on.
          </Note>
        </div>
      )}
    </Card>
  );
}
