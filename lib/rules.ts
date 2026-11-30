/**
 * Linking and inbound rules — how an Onboarding 2 trial is tied to the deal it
 * came from, and when that makes it an inbound account. Everything tunable is
 * at the top of this file.
 *
 * Trials are linked to other deals by HubSpot deal-to-deal associations; this
 * picks the one that started the trial:
 *
 *   1. Candidates are associated deals in the trial's own brand's pipelines:
 *        inbound:  Inbound Leads (AL) / RS Inbound (RS)
 *        outbound: AL Sales Pipe (AL) / RS Sales Pipe (RS)
 *      whenever they were created — before or after the trial.
 *   2. Any inbound candidate makes the trial an inbound account. No date limit,
 *      and junk stages count too. This is the inbound definition used across
 *      the whole dashboard (Trial.inbound).
 *   3. Among candidates, junk stages (duplicates, bad/spam/fake) lose to real
 *      ones, then a won stage beats any other, then the one created closest to
 *      the trial wins.
 *   4. No qualifying inbound candidate → the outbound candidate, chosen the
 *      same way. Neither → the trial has no origin deal.
 *
 * Measured on Sep–Nov 2026 trials marked inbound: the inbound deal came a median
 * 2 days before the trial, 90% within 46 days, 95% within 123.
 */

export const BRAND_PIPELINES: Record<string, { inbound: string; outbound: string; code: "AL" | "RS" }> = {
  "ANSWERING LEGAL": { inbound: "147806236", outbound: "default", code: "AL" },
  "RING SAVVY": { inbound: "820236397", outbound: "798579499", code: "RS" },
};

const JUNK_STAGES = /qualified null|bad lead|spam lead|fake info|^wood$/i;
const WON_STAGES = /closed\s*-?\s*won|closed deal/i;

export interface Candidate { id: string; pipelineId: string; stage: string; createdAt: string | null }

export type OriginKind = "inbound" | "outbound";
export interface Origin {
  dealId: string; kind: OriginKind; pipelineId: string; stage: string; createdAt: string | null;
  /** Days the deal was created before the trial; negative when created after it. */
  daysBeforeTrial: number | null;
}

export function pickOrigin(brand: string, trialCreatedAt: string, linked: Candidate[]): Origin | null {
  const pipes = BRAND_PIPELINES[brand];
  if (!pipes) return null;
  const trialMs = new Date(trialCreatedAt).getTime();
  const days = (c: Candidate) => (c.createdAt ? (trialMs - new Date(c.createdAt).getTime()) / 86_400_000 : null);

  const best = (cands: Candidate[]) => {
    const score = (c: Candidate) => (JUNK_STAGES.test(c.stage) ? 0 : 2) + (WON_STAGES.test(c.stage) ? 1 : 0);
    const distance = (c: Candidate) => Math.abs(days(c) ?? Infinity);
    return [...cands].sort((a, b) => score(b) - score(a) || distance(a) - distance(b))[0];
  };
  const origin = (c: Candidate, kind: OriginKind): Origin =>
    ({ dealId: c.id, kind, pipelineId: c.pipelineId, stage: c.stage, createdAt: c.createdAt, daysBeforeTrial: days(c) });

  // Any linked inbound lead deal makes it an inbound account.
  const inbound = linked.filter((c) => c.pipelineId === pipes.inbound);
  const outbound = linked.filter((c) => c.pipelineId === pipes.outbound);

  const chosen = best(inbound);
  if (chosen) return origin(chosen, "inbound");
  const out = best(outbound);
  return out ? origin(out, "outbound") : null;
}
