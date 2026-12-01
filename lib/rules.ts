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
 *      Imported deals (HubSpot record source "Import") always count: their
 *      create date is the import day (mostly Oct 31, 2024), not the real one.
 *      If one of those is won (Closed - Won / CLOSED DEAL), lost ones
 *      (Not Interested, BAD LEAD, …; see LOST_STAGE) are skipped.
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

export interface Candidate { id: string; pipelineId: string; stage: string; createdAt: string | null; imported?: boolean }

export interface Origin {
  dealId: string; kind: OriginKind; code: BrandCode; pipelineId: string; stage: string; createdAt: string | null;
  /** Days the deal was created before the trial (never negative). */
  daysBeforeTrial: number | null;
}

/** Whether a deal counts as created before the trial (imported deals always do). */
export function createdBefore(c: Candidate, trialCreatedAt: string): boolean {
  if (!c.createdAt) return false;
  return !!c.imported || new Date(c.createdAt).getTime() <= new Date(trialCreatedAt).getTime();
}

/** The candidate created most recently before the trial; deals created after it are skipped. */
function closestBefore(trialCreatedAt: string, cands: Candidate[]): Origin | null {
  const c = cands
    .filter((x) => createdBefore(x, trialCreatedAt))
    .sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime())[0];
  if (!c) return null;
  const meta = ORIGIN_PIPELINES[c.pipelineId];
  return {
    dealId: c.id, kind: meta.kind, code: meta.code, pipelineId: c.pipelineId, stage: c.stage, createdAt: c.createdAt,
    daysBeforeTrial: c.createdAt ? Math.max(0, (new Date(trialCreatedAt).getTime() - new Date(c.createdAt).getTime()) / 86_400_000) : null,
  };
}

const QUALIFIED_NULL = /qualified null/i;
/** Won stages: Closed - Won (Inbound Leads / RS Inbound), CLOSED DEAL (sales pipes). */
export const WON_STAGE = /^(closed - won|closed deal)$/i;
/** Lost / dead stages in the four pipes. */
export const LOST_STAGE = /^(not interested|nfdm not interested|not interested - no pitch|not for me|ngop|bad lead|spam lead|fake info|features not offered|3rd party vendors.*|do not touch)$/i;


/** Lost deals are skipped when the trial has a won deal created before it. */
export function skipsLost(trialCreatedAt: string, cands: Candidate[]): boolean {
  return cands.some((c) => createdBefore(c, trialCreatedAt) && WON_STAGE.test(c.stage.trim()));
}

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
  const cands = originCandidates(linked);
  const dropLost = skipsLost(trialCreatedAt, cands);
  return closestBefore(trialCreatedAt, dropLost ? cands.filter((c) => !LOST_STAGE.test(c.stage.trim())) : cands);
}

