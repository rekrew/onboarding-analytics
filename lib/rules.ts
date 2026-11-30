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
 *      created no later than one day after the trial was created.
 *   2. An inbound candidate created within INBOUND_WINDOW_DAYS of the trial
 *      wins. Older ones are earlier leads that went nowhere (many were imported
 *      on 2024-10-31) and don't make a later cold-called trial inbound.
 *   3. Among candidates, junk stages (duplicates, bad/spam/fake) lose to real
 *      ones, then a won stage beats any other, then the most recent wins.
 *   4. No inbound candidate in the window → the outbound candidate, chosen the
 *      same way. Neither → the trial has no origin deal.
 *
 * Measured on Sep–Nov 2026 trials marked inbound: the inbound deal came a median
 * 2 days before the trial, 90% within 46 days, 95% within 123.
 */

export const INBOUND_WINDOW_DAYS = 180;
const GRACE_MS = 86_400_000; // the lead deal is sometimes created just after the trial

export const BRAND_PIPELINES: Record<string, { inbound: string; outbound: string; code: "AL" | "RS" }> = {
  "ANSWERING LEGAL": { inbound: "147806236", outbound: "default", code: "AL" },
  "RING SAVVY": { inbound: "820236397", outbound: "798579499", code: "RS" },
};

const JUNK_STAGES = /qualified null|bad lead|spam lead|fake info|^wood$/i;
const WON_STAGES = /closed\s*-?\s*won|closed deal/i;

export interface Candidate { id: string; pipelineId: string; stage: string; createdAt: string | null }

export type OriginKind = "inbound" | "outbound";
export interface Origin { dealId: string; kind: OriginKind; pipelineId: string; stage: string; createdAt: string | null; daysBeforeTrial: number | null }

function best(cands: Candidate[]): Candidate | undefined {
  const score = (c: Candidate) => (JUNK_STAGES.test(c.stage) ? 0 : 2) + (WON_STAGES.test(c.stage) ? 1 : 0);
  return [...cands].sort((a, b) =>
    score(b) - score(a) || new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime(),
  )[0];
}

export function pickOrigin(brand: string, trialCreatedAt: string, linked: Candidate[]): Origin | null {
  const pipes = BRAND_PIPELINES[brand];
  if (!pipes) return null;
  const trialMs = new Date(trialCreatedAt).getTime();
  const before = (c: Candidate) => c.createdAt != null && new Date(c.createdAt).getTime() <= trialMs + GRACE_MS;
  const days = (c: Candidate) => c.createdAt ? Math.max(0, (trialMs - new Date(c.createdAt).getTime()) / 86_400_000) : null;

  const inbound = linked.filter((c) => c.pipelineId === pipes.inbound && before(c) && (days(c) ?? Infinity) <= INBOUND_WINDOW_DAYS);
  const outbound = linked.filter((c) => c.pipelineId === pipes.outbound && before(c));

  const chosen = best(inbound);
  if (chosen) return { dealId: chosen.id, kind: "inbound", pipelineId: chosen.pipelineId, stage: chosen.stage, createdAt: chosen.createdAt, daysBeforeTrial: days(chosen) };
  const out = best(outbound);
  if (out) return { dealId: out.id, kind: "outbound", pipelineId: out.pipelineId, stage: out.stage, createdAt: out.createdAt, daysBeforeTrial: days(out) };
  return null;
}
