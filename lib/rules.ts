/**
 * Linking and inbound rules — how an Onboarding 2 trial is tied to the deal it
 * came from, and when that makes it an inbound account.
 *
 * Trials are linked to other deals by HubSpot deal-to-deal associations.
 *
 *   1. Only associated deals in these four pipelines count, whatever the
 *      trial's AL/RS (no pipeline is preferred over another):
 *        Inbound Leads, AL Sales Pipe, RS Inbound, RS Sales Pipe
 *   2. The origin deal is the one of those with the most recent create date.
 *   3. Inbound account: the trial has any associated deal in Inbound Leads or
 *      RS Inbound, whatever its date or stage (Trial.inbound). Its marketing
 *      channel comes from the most recently created of those inbound deals
 *      (Trial.lead).
 */

export type BrandCode = "AL" | "RS";
export type OriginKind = "inbound" | "outbound";

/** The pipelines an origin deal may come from. */
export const ORIGIN_PIPELINES: Record<string, { kind: OriginKind; code: BrandCode }> = {
  "147806236": { kind: "inbound", code: "AL" },  // Inbound Leads
  default: { kind: "outbound", code: "AL" },     // AL Sales Pipe
  "820236397": { kind: "inbound", code: "RS" },  // RS Inbound
  "798579499": { kind: "outbound", code: "RS" }, // RS Sales Pipe
};
export const INBOUND_PIPELINE_IDS = Object.keys(ORIGIN_PIPELINES).filter((id) => ORIGIN_PIPELINES[id].kind === "inbound");

/** Brands whose trials are checked against "Is this an Inbound Account?". */
export const CHECKED_BRANDS: Record<string, BrandCode> = { "ANSWERING LEGAL": "AL", "RING SAVVY": "RS" };

export interface Candidate { id: string; pipelineId: string; stage: string; createdAt: string | null }

export interface Origin {
  dealId: string; kind: OriginKind; code: BrandCode; pipelineId: string; stage: string; createdAt: string | null;
  /** Days the deal was created before the trial; negative when created after it. */
  daysBeforeTrial: number | null;
}

function newest(trialCreatedAt: string, cands: Candidate[]): Origin | null {
  const c = [...cands].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))[0];
  if (!c) return null;
  const meta = ORIGIN_PIPELINES[c.pipelineId];
  return {
    dealId: c.id, kind: meta.kind, code: meta.code, pipelineId: c.pipelineId, stage: c.stage, createdAt: c.createdAt,
    daysBeforeTrial: c.createdAt ? (new Date(trialCreatedAt).getTime() - new Date(c.createdAt).getTime()) / 86_400_000 : null,
  };
}

/** The most recently created associated deal in any of the four origin pipelines. */
export function pickOrigin(trialCreatedAt: string, linked: Candidate[]): Origin | null {
  return newest(trialCreatedAt, linked.filter((c) => c.pipelineId in ORIGIN_PIPELINES));
}

/** The most recently created associated inbound lead deal (Inbound Leads or RS Inbound). */
export function pickLead(trialCreatedAt: string, linked: Candidate[]): Origin | null {
  return newest(trialCreatedAt, linked.filter((c) => INBOUND_PIPELINE_IDS.includes(c.pipelineId)));
}
