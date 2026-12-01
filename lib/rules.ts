/**
 * Linking and inbound rules — how an Onboarding 2 trial is tied to the deal it
 * came from, and when that makes it an inbound account.
 *
 * A trial's candidate deals are the deals associated with it, plus the deals of
 * its associated contacts and companies (companies with more than 10 deals are
 * skipped as catch-all records).
 *
 *   1. Only associated deals in these four pipelines count, whatever the
 *      trial's AL/RS (no pipeline is preferred over another):
 *        Inbound Leads, AL Sales Pipe, RS Inbound, RS Sales Pipe
 *   2. A deal in a "Qualified Null" stage is ignored when the trial has more
 *      than one deal in that same pipeline (the other one is the real lead).
 *   3. Only deals created before the trial (the Onboarding 2 deal) count.
 *   4. The origin deal is the one of those created closest to the trial, i.e.
 *      the most recent one created before it.
 *   5. Inbound account: the origin deal is in Inbound Leads or RS Inbound
 *      (Trial.inbound). An older inbound deal doesn't count when a sales pipe
 *      deal was created after it. The marketing channel comes from that
 *      inbound origin deal (Trial.lead).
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
  /** Days the deal was created before the trial (never negative). */
  daysBeforeTrial: number | null;
}

/** The candidate created most recently before the trial; deals created after it are skipped. */
function closestBefore(trialCreatedAt: string, cands: Candidate[]): Origin | null {
  const trialMs = new Date(trialCreatedAt).getTime();
  const c = cands
    .filter((x) => x.createdAt && new Date(x.createdAt).getTime() <= trialMs)
    .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime())[0];
  if (!c) return null;
  const meta = ORIGIN_PIPELINES[c.pipelineId];
  return {
    dealId: c.id, kind: meta.kind, code: meta.code, pipelineId: c.pipelineId, stage: c.stage, createdAt: c.createdAt,
    daysBeforeTrial: c.createdAt ? (new Date(trialCreatedAt).getTime() - new Date(c.createdAt).getTime()) / 86_400_000 : null,
  };
}

const QUALIFIED_NULL = /qualified null/i;

/** Candidates in the four origin pipelines, minus Qualified Null deals that share their pipeline with another deal. */
export function originCandidates(linked: Candidate[]): Candidate[] {
  const inPipes = linked.filter((c) => c.pipelineId in ORIGIN_PIPELINES);
  const perPipe = new Map<string, number>();
  for (const c of inPipes) perPipe.set(c.pipelineId, (perPipe.get(c.pipelineId) ?? 0) + 1);
  return inPipes.filter((c) => !(QUALIFIED_NULL.test(c.stage) && perPipe.get(c.pipelineId)! > 1));
}

/** Shown instead of "None" when a trial has no origin deal: "Streak" for trials imported from Streak. */
export function noOriginLabel(t: { streakImport?: boolean }, none = "None"): string {
  return t.streakImport ? "Streak" : none;
}

/** Created before the trial and closest to it, among the qualifying deals in the four origin pipelines. */
export function pickOrigin(trialCreatedAt: string, linked: Candidate[]): Origin | null {
  return closestBefore(trialCreatedAt, originCandidates(linked));
}

