"use client";
import { useState } from "react";
import type { Trial } from "@/lib/trials";
import { CHECKED_BRANDS } from "@/lib/rules";
import ExportButton from "./ExportButton";
import { makeHelpers, brandShort, fmtDate, thRow, chip, Card, SectionTitle, Note, DealLink, StagePill } from "./ui";

/**
 * A trial whose "Is this an Inbound Account?" doesn't match whether it has a
 * newest deal in the four pipes (Yes exactly when it is an inbound lead deal), or was
 * left blank. Only AL and RS trials are checked; other brands have no inbound
 * pipeline.
 */
export function inboundFieldIssue(t: Trial): { should: "Yes" | "No"; says: string } | null {
  if (!CHECKED_BRANDS[t.brand]) return null;
  return t.inboundField === t.inbound ? null : { should: t.inbound, says: t.inboundField };
}

/** Trials in the page's date range whose inbound field disagrees with their lead deal. */
export default function FixInboundAlert({ trials, h, rangeLabel }: { trials: Trial[]; h: ReturnType<typeof makeHelpers>; rangeLabel: string }) {
  const [shown, setShown] = useState(50);
  const issues = trials.flatMap((t) => { const i = inboundFieldIssue(t); return i ? [{ t, i }] : []; })
    .sort((a, b) => b.t.createdAt.localeCompare(a.t.createdAt));
  const checked = trials.filter((t) => CHECKED_BRANDS[t.brand]).length;
  const count = (says: string, should: string) => issues.filter(({ i }) => i.says === says && i.should === should).length;
  const kinds = [
    { l: "Field No, has an inbound deal", n: count("No", "Yes") },
    { l: "Field Yes, no inbound deal", n: count("Yes", "No") },
    { l: "Blank, has an inbound deal", n: count("(not set)", "Yes") },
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
      {issues.length > 0 && (
        <ExportButton name="inbound-fix-list" rows={() => issues.map(({ t, i }) => ({
          id: t.id, createdAt: t.createdAt, Trial: t.name, "AL/RS": brandShort(t.brand), "Sales rep": t.salesRep,
          "Field says": i.says, "Should be": i.should, Status: h.stageOf(t),
          "Newest deal": t.origin ? `${h.pipelineLabel.get(t.origin.pipelineId) ?? ""} · ${t.origin.stage}` : "None",
          "Newest deal ID": t.origin?.dealId ?? "", "Newest deal created": t.origin?.createdAt?.slice(0, 10) ?? "",
        }))} />
      )}
      </div>
      <Note>
        &ldquo;Is this an Inbound Account?&rdquo; should be <b>Yes</b> when the trial&apos;s newest deal in Inbound Leads, AL Sales Pipe, RS Inbound or RS Sales Pipe is an inbound lead deal, and <b>No</b> when it&apos;s a sales pipe deal or there is none. Blank counts as wrong.
        Use the date picker to choose which trials to check. Fixing the field in HubSpot clears the row on the next refresh; if the lead deal isn&apos;t linked yet, linking it changes &ldquo;should be&rdquo;.
      </Note>
      {kinds.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "4px 0 8px" }}>
          {kinds.map((k) => <span key={k.l} style={chip("#B91C1C", "#FEE2E2")}>{k.l}: <b>{k.n.toLocaleString()}</b></span>)}
        </div>
      )}
      {issues.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table className="w-full text-left" style={{ font: "500 12.5px var(--font-sans)" }}>
            <thead>
              <tr style={thRow}>
                <th className="pb-2 pr-3">Trial</th>
                <th className="pb-2 px-2">Opened</th>
                <th className="pb-2 px-2">AL/RS</th>
                <th className="pb-2 px-2">Sales rep</th>
                <th className="pb-2 px-2">Field says</th>
                <th className="pb-2 px-2">Should be</th>
                <th className="pb-2 px-2">Inbound lead deal</th>
                <th className="pb-2 pl-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {issues.slice(0, shown).map(({ t, i }) => (
                <tr key={t.id} style={{ borderTop: "1px solid #F1F1F4", verticalAlign: "top" }}>
                  <td className="py-2 pr-3"><DealLink href={h.dealUrl(t.id)} strong>{t.name}</DealLink></td>
                  <td className="py-2 px-2" style={{ whiteSpace: "nowrap" }}>{fmtDate(t.createdAt)}</td>
                  <td className="py-2 px-2">{brandShort(t.brand)}</td>
                  <td className="py-2 px-2">{t.salesRep}</td>
                  <td className="py-2 px-2"><span style={chip("#B91C1C", "#FEE2E2")}>{i.says}</span></td>
                  <td className="py-2 px-2"><span style={chip("#047857", "#D1FAE5")}>{i.should}</span></td>
                  <td className="py-2 px-2" style={{ minWidth: 180 }}>
                    {t.lead
                      ? <><DealLink href={h.dealUrl(t.lead.dealId)}>{h.pipelineLabel.get(t.lead.pipelineId)}</DealLink> <span style={{ color: "#64748b" }}>· {t.lead.stage}</span></>
                      : <span style={{ color: "#64748b" }}>None</span>}
                  </td>
                  <td className="py-2 pl-2" style={{ whiteSpace: "nowrap" }}><StagePill t={t} h={h} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {issues.length > shown && (
            <button onClick={() => setShown(shown + 100)} style={{ ...chip("#0360E6", "#E6EFFD"), marginTop: 10 }}>
              Show more ({(issues.length - shown).toLocaleString()} left)
            </button>
          )}
        </div>
      )}
    </Card>
  );
}
