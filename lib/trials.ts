import { hs, sleep, getPortalInfo, type PortalInfo } from "./hubspot";
import { pickOrigin, wcInboundLead, ORIGIN_PIPELINES, WC_LOOKBACK_DAYS, type Origin, type WcMatch } from "./rules";
import { FORM_EMAIL, FORM_PHONES } from "./export";
import { whatConvertsConfigured, phonesIn, allLeads, type WcIndexedLead } from "./whatconverts";
import { classifyLeadDeal, needsHistory, ATTRIBUTION_PROPERTIES, type Attribution } from "./attribution/classify";
import { fetchDealHistories } from "./attribution/history";
import { classifyWcLead } from "./attribution/whatconverts";

/**
 * Trials = deals in the Onboarding 2 pipeline, dated by when the deal was
 * created. For each one we report where it came from (several source fields,
 * picked in the UI), its current Onboarding 2 stage, and the deals it is
 * associated with in other pipelines.
 *
 * Linked deals come from deal-to-deal associations. Every Onboarding 2 deal has
 * some (a DID, an Account Deactivation deal, App Pipe…), so those are kept but
 * the headline question — "did this trial come through a sales/lead deal?" —
 * only counts the pipelines in SALES_PIPELINES.
 */

export const ONBOARDING2_PIPELINE = "137772405";

/** Lead and sales pipelines: an association to one of these is a "sales deal". */
export const SALES_PIPELINES: Record<string, string> = {
  "147806236": "Inbound Leads",
  "820236397": "RS Inbound",
  default: "AL Sales Pipe",
  "798579499": "RS Sales Pipe",
  "915720866": "AI Receptionist Sales",
  "864797100": "TelCom Sales Pipe",
};
const ONBOARDING_PIPELINES = new Set([ONBOARDING2_PIPELINE, "933309264" /* AIRI Onboarding */]);

export type LinkKind = "sales" | "onboarding" | "ops";

export interface LinkedDeal {
  id: string;
  name: string;
  pipelineId: string;
  stage: string;
  kind: LinkKind;
  createdAt: string | null;
  /** Came in through a HubSpot import, so its create date is the import day, not when the lead came in. */
  imported: boolean;
  /** How it is tied to the trial: associated with the deal itself, or a deal of the trial's contact or company. */
  via: LinkVia;
}

export type LinkVia = "deal" | "contact" | "company";

export interface Trial {
  id: string;
  name: string;
  createdAt: string;
  stageId: string;
  /** "ANSWERING LEGAL", "RING SAVVY", … straight from AL/RS. */
  brand: string;
  /** Inbound account per lib/rules.ts: the origin deal, else a WhatConverts call / web form, else the sales rep's field. Used across the dashboard. */
  inbound: "Yes" | "No";
  /** What decided `inbound`: the origin deal, a WhatConverts lead, or the rep's field (nothing to dispute it). */
  inboundBy: "deal" | "whatconverts" | "field";
  /** The HubSpot field "Is this an Inbound Account?" collapsed to Yes / No / (not set); shown only for comparison. */
  inboundField: "Yes" | "No" | "(not set)";
  salesRep: string;
  trialStarts: string | null;
  trialEnds: string | null;
  datePaid: string | null;
  linked: LinkedDeal[];
  /** The deal the trial came from, per lib/rules.ts. */
  origin: Origin | null;
  /** The origin deal when it is an inbound lead deal (Inbound Leads / RS Inbound); otherwise null. */
  lead: Origin | null;
  /** The Onboarding 2 deal came from a HubSpot import of a Streak export (record source detail names the Streak file). */
  streakImport: boolean;
  /** Marketing channel of the inbound lead deal (its brand's dashboard rules), or of the WhatConverts lead when that made it inbound. */
  attribution: Attribution | null;
  /** No origin deal, but a WhatConverts phone call / web form from the trial's phones or email (rule 6). */
  wc: WcMatch | null;
  /** Which fields mark the trial "Returning Customer": How Did You Hear About Us?, Data Source. Empty when neither does. */
  returningBy: string[];
  /** Account history before this trial, from the deals of the trial, its contact and its company. */
  earlier: EarlierAccount;
}

/**
 * Signs the trial's customer had an account before: onboarding deals (Onboarding 2,
 * AIRI Onboarding), Current Customers or Account Deactivation deals created more
 * than EARLIER_GAP_DAYS before the trial (so the trial's own paperwork doesn't count).
 */
export interface EarlierAccount {
  onboarding: number;
  /** One of those onboarding deals is in the Paid stage. */
  paid: boolean;
  /** A Current Customers or Account Deactivation deal. */
  customerRecord: boolean;
  /** The most recent earlier onboarding deal. */
  latest: { id: string; stage: string; createdAt: string } | null;
}

/** Pipelines whose deals show the customer had an account. */
const CUSTOMER_PIPELINES = new Set(["700842296" /* Current Customers */, "655286562" /* Account Deactivation */]);
const EARLIER_GAP_DAYS = 7;
const RETURNING = "Returning Customer";

export interface TrialsResponse {
  portal: PortalInfo;
  stages: { id: string; label: string }[];
  pipelines: { id: string; label: string; kind: LinkKind }[];
  trials: Trial[];
  generatedAt: string;
}

const TRIAL_PROPS = [
  "dealname", "createdate", "dealstage", "al_rs", "is_this_an_inbound_account_",
  "sales_rep", "trial_starts", "trial_ends", "date_paid",
  "hs_object_source_label", "hs_object_source_detail_1",
  "how_did_you_hear_about_us_", "data_source",
  FORM_EMAIL, ...Object.keys(FORM_PHONES),
];

/** Which date the range applies to: when the trial was created, or when it paid. */
export type DateBy = "created" | "paid";


const NONE = "(not set)";

/** A company with more deals than this is a catch-all record, not one firm, so its deals aren't used. */
const MAX_COMPANY_DEALS = 10;

// ── Pipelines ────────────────────────────────────────────────────────────────

export interface StageMeta { id: string; label: string }
export interface PipelineMeta { label: string; stages: Map<string, string>; order: StageMeta[] }
let pipelinesCache: { at: number; map: Map<string, PipelineMeta> } | null = null;

export async function getPipelines() {
  if (pipelinesCache && Date.now() - pipelinesCache.at < 60 * 60_000) return pipelinesCache.map;
  const res = await hs<{ results: any[] }>("/crm/v3/pipelines/deals");
  const map = new Map<string, PipelineMeta>();
  for (const p of res.results) {
    const order: StageMeta[] = [...p.stages]
      .sort((a: any, b: any) => a.displayOrder - b.displayOrder)
      // Stage metadata (isClosed / probability) is unreliable in this portal
      // — e.g. "Ben Working" is marked closed-won — so callers classify by label.
      .map((s: any) => ({ id: s.id, label: s.label.trim() }));
    map.set(p.id, { label: p.label.trim(), stages: new Map(order.map((s) => [s.id, s.label])), order });
  }
  pipelinesCache = { at: Date.now(), map };
  return map;
}

function kindOf(pipelineId: string): LinkKind {
  if (pipelineId in SALES_PIPELINES) return "sales";
  if (ONBOARDING_PIPELINES.has(pipelineId)) return "onboarding";
  return "ops";
}

// ── Onboarding 2 deals ───────────────────────────────────────────────────────

/**
 * The search API stops at 10,000 results per query, so a range that holds more
 * than that is split in half until each half fits.
 */
async function searchTrials(startMs: number, endMs: number, dateBy: DateBy): Promise<any[]> {
  const field = dateBy === "paid" ? "date_paid" : "createdate";
  const body = (after?: string) => ({
    filterGroups: [{
      filters: [
        { propertyName: "pipeline", operator: "EQ", value: ONBOARDING2_PIPELINE },
        { propertyName: field, operator: "GTE", value: String(startMs) },
        { propertyName: field, operator: "LTE", value: String(endMs) },
      ],
    }],
    properties: TRIAL_PROPS,
    sorts: [{ propertyName: "createdate", direction: "DESCENDING" }],
    limit: 200,
    ...(after ? { after } : {}),
  });

  const first = await hs<any>("/crm/v3/objects/deals/search", body());
  if (first.total > 9_900 && endMs - startMs > 86_400_000) {
    const mid = Math.floor((startMs + endMs) / 2);
    const a = await searchTrials(startMs, mid, dateBy);
    const b = await searchTrials(mid + 1, endMs, dateBy);
    return [...b, ...a];
  }

  const all = [...first.results];
  let after: string | undefined = first.paging?.next?.after;
  while (after) {
    await sleep(220);
    const res = await hs<any>("/crm/v3/objects/deals/search", body(after));
    all.push(...res.results);
    after = res.paging?.next?.after;
  }
  return all;
}

// ── Associations ─────────────────────────────────────────────────────────────

async function getAssociatedDealIds(dealIds: string[]): Promise<Map<string, string[]>> {
  return batchAssoc("deals", "deals", dealIds);
}

/** IDs of `to` records associated with each `from` record. */
async function batchAssoc(from: string, to: string, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const res = await hs<any>(`/crm/v4/associations/${from}/${to}/batch/read`, {
      inputs: chunk.map((id) => ({ id })),
    });
    for (const r of res.results ?? []) {
      out.set(String(r.from.id), (r.to ?? []).map((t: any) => String(t.toObjectId)));
    }
    await sleep(120);
  }
  return out;
}

async function readDeals(ids: string[], properties = ["dealname", "pipeline", "dealstage", "createdate"]) {
  const out = new Map<string, Record<string, string | null>>();
  for (let i = 0; i < ids.length; i += 100) {
    const res = await hs<any>("/crm/v3/objects/deals/batch/read", {
      inputs: ids.slice(i, i + 100).map((id) => ({ id })),
      properties,
    });
    for (const d of res.results ?? []) out.set(String(d.id), d.properties);
    await sleep(120);
  }
  return out;
}

// ── Public ───────────────────────────────────────────────────────────────────

const cache = new Map<string, { at: number; data: Promise<TrialsResponse> }>();
const CACHE_MS = 10 * 60_000;

/** Cached per range for 10 minutes; `fresh` skips the cache. */
export function getTrials(startMs: number, endMs: number, dateBy: DateBy = "created", fresh = false): Promise<TrialsResponse> {
  const key = `${dateBy}:${startMs}-${endMs}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const data = loadTrials(startMs, endMs, dateBy);
  cache.set(key, { at: Date.now(), data });
  data.catch(() => cache.delete(key));
  return data;
}

/**
 * WhatConverts phone calls / web forms for trials with no origin deal, matched
 * on the account form's phones and email (lib/rules.ts rule 6). One bulk
 * download covers them all. If WhatConverts isn't set up or fails, no trial
 * is matched (so the rep's field stands) and the error is logged.
 */
async function matchWhatConverts(trials: Trial[], props: Map<string, Record<string, string | null>>): Promise<Map<string, WcMatch>> {
  const out = new Map<string, WcMatch>();
  if (!trials.length || !whatConvertsConfigured()) return out;
  const times = trials.map((t) => new Date(t.createdAt).getTime());
  let leads: WcIndexedLead[];
  try {
    leads = await allLeads(Math.min(...times) - WC_LOOKBACK_DAYS * 86_400_000, Math.min(Date.now(), Math.max(...times)));
  } catch (e) {
    console.error("WhatConverts lookup for trials failed:", e);
    return out;
  }
  const byPhone = new Map<string, WcIndexedLead[]>(), byEmail = new Map<string, WcIndexedLead[]>();
  for (const l of leads) {
    for (const ph of l.phones) byPhone.set(ph, [...(byPhone.get(ph) ?? []), l]);
    if (l.email.includes("@")) byEmail.set(l.email, [...(byEmail.get(l.email) ?? []), l]);
  }
  for (const t of trials) {
    const p = props.get(t.id) ?? {};
    const phones = [...new Set(Object.keys(FORM_PHONES).flatMap((f) => phonesIn(p[f])))];
    const m = wcInboundLead(t.createdAt, phones, p[FORM_EMAIL] ?? "", byPhone, byEmail);
    if (m) out.set(t.id, m);
  }
  return out;
}

async function loadTrials(startMs: number, endMs: number, dateBy: DateBy): Promise<TrialsResponse> {
  const [pipelines, portal, deals] = await Promise.all([
    getPipelines(), getPortalInfo(), searchTrials(startMs, endMs, dateBy),
  ]);

  const trialIds = deals.map((d) => String(d.id));
  const [assoc, contactsOf, companiesOf] = await Promise.all([
    getAssociatedDealIds(trialIds), batchAssoc("deals", "contacts", trialIds), batchAssoc("deals", "companies", trialIds),
  ]);
  // Deals of the trial's contacts and companies also qualify as origin deals.
  const [contactDeals, companyDeals] = await Promise.all([
    batchAssoc("contacts", "deals", [...new Set([...contactsOf.values()].flat())]),
    batchAssoc("companies", "deals", [...new Set([...companiesOf.values()].flat())]),
  ]);
  const indirect = new Map<string, Map<string, LinkVia>>();
  for (const id of trialIds) {
    const m = new Map<string, LinkVia>();
    for (const c of contactsOf.get(id) ?? []) for (const did of contactDeals.get(c) ?? []) m.set(did, "contact");
    for (const c of companiesOf.get(id) ?? []) {
      const cds = companyDeals.get(c) ?? [];
      if (cds.length > MAX_COMPANY_DEALS) continue; // catch-all records ("na", Better Business Bureau) tie unrelated firms together
      for (const did of cds) if (!m.has(did)) m.set(did, "company");
    }
    m.delete(id);
    for (const did of assoc.get(id) ?? []) m.delete(did);
    indirect.set(id, m);
  }
  const linkedIds = [...new Set([...assoc.values(), ...[...indirect.values()].map((m) => [...m.keys()])].flat())];
  const linkedDeals = await readDeals(linkedIds, ["dealname", "pipeline", "dealstage", "createdate", "hs_object_source_label"]);

  const trials: Trial[] = deals.map((d) => {
    const p = d.properties;
    const linked: LinkedDeal[] = [];
    const ties: [string, LinkVia][] = [
      ...(assoc.get(String(d.id)) ?? []).map((id): [string, LinkVia] => [id, "deal"]),
      ...indirect.get(String(d.id))!.entries(),
    ];
    const earlier: EarlierAccount = { onboarding: 0, paid: false, customerRecord: false, latest: null };
    const cutoff = new Date(p.createdate).getTime() - EARLIER_GAP_DAYS * 86_400_000;
    for (const [lid, via] of ties) {
      const l = linkedDeals.get(lid);
      if (!l || !l.pipeline) continue;
      if (l.createdate && new Date(l.createdate).getTime() < cutoff) {
        if (ONBOARDING_PIPELINES.has(l.pipeline)) {
          const stage = pipelines.get(l.pipeline)?.stages.get(l.dealstage ?? "") ?? l.dealstage ?? "";
          earlier.onboarding++;
          if (stage === "Paid") earlier.paid = true;
          if (!earlier.latest || l.createdate > earlier.latest.createdAt) earlier.latest = { id: lid, stage, createdAt: l.createdate };
        } else if (CUSTOMER_PIPELINES.has(l.pipeline)) earlier.customerRecord = true;
      }
      // Contact / company deals only matter as origin candidates.
      if (via !== "deal" && !(l.pipeline in ORIGIN_PIPELINES)) continue;
      const pl = pipelines.get(l.pipeline);
      linked.push({
        id: lid,
        name: l.dealname ?? "",
        pipelineId: l.pipeline,
        stage: pl?.stages.get(l.dealstage ?? "") ?? l.dealstage ?? "",
        kind: kindOf(l.pipeline),
        createdAt: l.createdate ?? null,
        imported: l.hs_object_source_label === "IMPORT",
        via,
      });
    }
    return {
      id: String(d.id),
      name: p.dealname ?? "(no name)",
      createdAt: p.createdate,
      stageId: p.dealstage ?? "",
      brand: p.al_rs || NONE,
      inbound: "No",
      inboundBy: "deal",
      inboundField: (p.is_this_an_inbound_account_ ? (p.is_this_an_inbound_account_ === "No" ? "No" : "Yes") : NONE) as Trial["inboundField"],
      salesRep: p.sales_rep || NONE,
      trialStarts: p.trial_starts || null,
      trialEnds: p.trial_ends || null,
      datePaid: p.date_paid || null,
      linked,
      origin: pickOrigin(p.createdate, linked),
      lead: null,
      streakImport: p.hs_object_source_label === "IMPORT" && /streak/i.test(p.hs_object_source_detail_1 ?? ""),
      attribution: null,
      wc: null,
      returningBy: [
        ...(p.how_did_you_hear_about_us_ === RETURNING ? ["How Did You Hear"] : []),
        ...(p.data_source === RETURNING ? ["Data Source"] : []),
      ],
      earlier,
    };
  });
  for (const t of trials) {
    t.lead = t.origin?.kind === "inbound" ? t.origin : null;
    t.inbound = t.lead ? "Yes" : "No";
  }

  // No origin deal: a WhatConverts call / web form makes it inbound (rule 6);
  // otherwise nothing disputes the rep, so their field stands (rule 7).
  const noOrigin = trials.filter((t) => !t.origin);
  const wcMatches = await matchWhatConverts(noOrigin, new Map(deals.map((d) => [String(d.id), d.properties])));
  for (const t of noOrigin) {
    t.wc = wcMatches.get(t.id) ?? null;
    if (t.wc) { t.inbound = "Yes"; t.inboundBy = "whatconverts"; t.attribution = classifyWcLead(t.wc.lead); }
    else { t.inbound = t.inboundField === "Yes" ? "Yes" : "No"; t.inboundBy = "field"; }
  }

  // Credit each inbound lead deal to a channel with its pipeline's brand rules.
  const inboundOrigins = trials.filter((t) => t.lead);
  const originIds = [...new Set(inboundOrigins.map((t) => t.lead!.dealId))];
  const originProps = await readDeals(originIds, ATTRIBUTION_PROPERTIES);
  const histories = await fetchDealHistories(originIds.filter((id) => needsHistory(originProps.get(id) ?? {})));
  for (const t of inboundOrigins) {
    const props = originProps.get(t.lead!.dealId);
    if (!props) continue;
    t.attribution = classifyLeadDeal(t.lead!.code, props, histories.get(t.lead!.dealId));
  }

  const ob2 = pipelines.get(ONBOARDING2_PIPELINE);
  return {
    portal,
    stages: ob2?.order ?? [],
    pipelines: [...pipelines.entries()].map(([id, p]) => ({ id, label: p.label, kind: kindOf(id) })),
    trials,
    generatedAt: new Date().toISOString(),
  };
}
