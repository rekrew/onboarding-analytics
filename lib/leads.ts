import { hs, sleep } from "./hubspot";
import { getPipelines, ONBOARDING2_PIPELINE } from "./trials";

/**
 * Inbound lead deals (Inbound Leads for AL, RS Inbound for RS): how they were
 * worked, and which Onboarding 2 account they became.
 *
 * Stages are classified by label, not HubSpot's stage metadata, which is wrong
 * in this portal ("Ben Working" is set as closed-won at 100%).
 *
 * Moving a lead to Closed - Won and creating its Onboarding 2 deal happen
 * together (median gap 0 days, Jun–Nov 2026), so Closed - Won means "account
 * opened", not "customer paid".
 */

export const LEAD_PIPELINES: Record<string, { brand: string; label: string }> = {
  "147806236": { brand: "ANSWERING LEGAL", label: "Inbound Leads" },
  "820236397": { brand: "RING SAVVY", label: "RS Inbound" },
};

export type LeadStatus = "new" | "working" | "pool" | "won" | "lost" | "junk";

export function leadStatus(label: string): LeadStatus {
  const l = label.trim().toLowerCase();
  if (/closed\s*-?\s*won/.test(l)) return "won";
  if (/qualified null|bad lead|spam lead|fake info/.test(l)) return "junk";
  if (/not interested|features not offered|3rd party|do not touch/.test(l)) return "lost";
  if (/working$/.test(l)) return "working";
  if (/ffa|free for all|call back/.test(l)) return "pool";
  return "new"; // New Prospect, Attempted Call, Scheduled Appt
}

export interface Lead {
  id: string;
  name: string;
  pipelineId: string;
  brand: string;
  createdAt: string;
  stage: string;
  status: LeadStatus;
  /** When the deal entered its current stage. */
  stageEnteredAt: string | null;
  /** "Number of Sales Activities" (calls, emails, meetings, notes logged on the deal). */
  activities: number;
  contacted: number;
  calls: number;
  /** Most recent call logged on the deal; only filled for open leads when requested. */
  lastCalledAt: string | null;
  /** Most recent call, note or meeting on the deal and the rep who logged it (open leads, when requested). */
  lastTouchAt: string | null;
  lastTouchBy: string | null;
  /** The rep holding the lead: their Working stage, else Deal Owner, else whoever last touched it. */
  holder: string | null;
  holderVia: "stage" | "owner" | "last touch" | null;
  lastActivity: string | null;
  lastContacted: string | null;
  nextActivity: string | null;
  owner: string | null;
  /** First time the deal entered a "<Rep> Working" stage, and that rep. */
  handoffAt: string | null;
  handoffTo: string | null;
  wonAt: string | null;
  /** When it entered its current stage, if that stage ends it (won, lost, junk). */
  closedAt: string | null;
  trial: { id: string; stage: string; createdAt: string; datePaid: string | null } | null;
}

export type LeadDateBy = "created" | "won";

const BASE_PROPS = [
  "dealname", "createdate", "dealstage", "pipeline", "num_notes", "num_contacted_notes",
  "hs_number_of_call_engagements", "notes_last_updated", "notes_last_contacted",
  "notes_next_activity_date", "hubspot_owner_id",
];

// ── Owners ───────────────────────────────────────────────────────────────────

let ownersCache: { at: number; map: Map<string, string> } | null = null;
export async function getOwners(): Promise<Map<string, string>> {
  if (ownersCache && Date.now() - ownersCache.at < 60 * 60_000) return ownersCache.map;
  const map = new Map<string, string>();
  let after: string | undefined;
  do {
    const res = await hs<any>(`/crm/v3/owners?limit=100${after ? `&after=${after}` : ""}`);
    for (const o of res.results ?? []) map.set(String(o.id), [o.firstName, o.lastName].filter(Boolean).join(" ") || o.email);
    after = res.paging?.next?.after;
  } while (after);
  ownersCache = { at: Date.now(), map };
  return map;
}

// ── Leads ────────────────────────────────────────────────────────────────────

async function searchAll(filters: any[], properties: string[]) {
  const all: any[] = [];
  let after: string | undefined;
  do {
    const res = await hs<any>("/crm/v3/objects/deals/search", {
      filterGroups: [{ filters }], properties, limit: 200,
      sorts: [{ propertyName: "createdate", direction: "DESCENDING" }],
      ...(after ? { after } : {}),
    });
    all.push(...res.results);
    after = res.paging?.next?.after;
    if (all.length >= 9_800) break; // search API cap; ranges this long aren't offered
    if (after) await sleep(220);
  } while (after);
  return all;
}

const cache = new Map<string, { at: number; data: Promise<Lead[]> }>();

export interface LeadOptions { withTrials?: boolean; withLastCall?: boolean }

export function getLeads(startMs: number, endMs: number, dateBy: LeadDateBy, opts: LeadOptions = {}, fresh = false) {
  const key = `${dateBy}:${!!opts.withTrials}:${!!opts.withLastCall}:${startMs}-${endMs}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < 10 * 60_000) return hit.data;
  const data = loadLeads(startMs, endMs, dateBy, opts);
  cache.set(key, { at: Date.now(), data });
  data.catch(() => cache.delete(key));
  return data;
}

async function loadLeads(startMs: number, endMs: number, dateBy: LeadDateBy, opts: LeadOptions): Promise<Lead[]> {
  const [pipelines, owners] = await Promise.all([getPipelines(), getOwners()]);
  const raw: any[] = [];

  for (const pid of Object.keys(LEAD_PIPELINES)) {
    const stages = pipelines.get(pid)?.order ?? [];
    const entered = stages.map((s) => `hs_v2_date_entered_${s.id}`);
    const wonStage = stages.find((s) => leadStatus(s.label) === "won");
    const dateProp = dateBy === "won" && wonStage ? `hs_v2_date_entered_${wonStage.id}` : "createdate";
    const deals = await searchAll([
      { propertyName: "pipeline", operator: "EQ", value: pid },
      { propertyName: dateProp, operator: "GTE", value: String(startMs) },
      { propertyName: dateProp, operator: "LTE", value: String(endMs) },
    ], [...BASE_PROPS, ...entered]);
    raw.push(...deals.map((d) => ({ d, stages })));
  }

  const leads: Lead[] = raw.map(({ d, stages }) => {
    const p = d.properties;
    const enteredAt = (id: string) => p[`hs_v2_date_entered_${id}`] || null;
    const stage = stages.find((s: any) => s.id === p.dealstage)?.label ?? p.dealstage ?? "";
    const status = leadStatus(stage);
    const working = stages
      .filter((s: any) => leadStatus(s.label) === "working" && enteredAt(s.id))
      .sort((a: any, b: any) => enteredAt(a.id)!.localeCompare(enteredAt(b.id)!))[0];
    const won = stages.find((s: any) => leadStatus(s.label) === "won");
    return {
      id: String(d.id),
      name: p.dealname ?? "(no name)",
      pipelineId: p.pipeline,
      brand: LEAD_PIPELINES[p.pipeline]?.brand ?? "",
      createdAt: p.createdate,
      stage,
      status,
      stageEnteredAt: enteredAt(p.dealstage),
      activities: Number(p.num_notes) || 0,
      contacted: Number(p.num_contacted_notes) || 0,
      calls: Number(p.hs_number_of_call_engagements) || 0,
      lastCalledAt: null,
      lastTouchAt: null,
      lastTouchBy: null,
      holder: null,
      holderVia: null,
      lastActivity: p.notes_last_updated || null,
      lastContacted: p.notes_last_contacted || null,
      nextActivity: p.notes_next_activity_date || null,
      owner: p.hubspot_owner_id ? owners.get(String(p.hubspot_owner_id)) ?? null : null,
      handoffAt: working ? enteredAt(working.id) : null,
      handoffTo: working ? working.label.replace(/\s*working$/i, "").trim() : null,
      wonAt: won ? enteredAt(won.id) : null,
      closedAt: ["won", "lost", "junk"].includes(status) ? enteredAt(p.dealstage) : null,
      trial: null,
    };
  });

  if (opts.withTrials) await attachTrials(leads, pipelines);
  if (opts.withLastCall) {
    const open = leads.filter((l) => OPEN_STATUSES.has(l.status));
    await attachTouches(open, owners);
    assignHolders(open);
  }
  return leads;
}

const OPEN_STATUSES = new Set<LeadStatus>(["new", "working", "pool"]);

/** Rep name from a "<Rep> Working" stage, e.g. "Fran Working" → "Fran". */
export const repFromStage = (stage: string) => (/working$/i.test(stage.trim()) ? stage.replace(/\s*working$/i, "").trim() : null);

/**
 * Last call, and last call / note / meeting with who logged it. HubSpot keeps
 * counts on the deal but not these, so this reads the deal's associated
 * engagements. Only run for open leads, to keep the load small.
 */
async function attachTouches(leads: Lead[], owners: Map<string, string>) {
  const ids = leads.filter((l) => l.activities > 0 || l.calls > 0).map((l) => l.id);
  const byDeal = new Map<string, { object: string; id: string }[]>();
  for (const object of ["calls", "notes", "meetings"]) {
    for (let i = 0; i < ids.length; i += 500) {
      const res = await hs<any>(`/crm/v4/associations/deals/${object}/batch/read`, { inputs: ids.slice(i, i + 500).map((id) => ({ id })) });
      for (const r of res.results ?? []) {
        const list = byDeal.get(String(r.from.id)) ?? [];
        for (const t of r.to ?? []) list.push({ object, id: String(t.toObjectId) });
        byDeal.set(String(r.from.id), list);
      }
      await sleep(120);
    }
  }
  const info = new Map<string, { at: string; owner: string | null }>();
  for (const object of ["calls", "notes", "meetings"]) {
    const eIds = [...new Set([...byDeal.values()].flat().filter((e) => e.object === object).map((e) => e.id))];
    for (let i = 0; i < eIds.length; i += 100) {
      const res = await hs<any>(`/crm/v3/objects/${object}/batch/read`, {
        inputs: eIds.slice(i, i + 100).map((id) => ({ id })),
        properties: ["hs_timestamp", "hubspot_owner_id"],
      });
      for (const e of res.results ?? []) {
        const p = e.properties ?? {};
        if (p.hs_timestamp) info.set(`${object}:${e.id}`, { at: p.hs_timestamp, owner: p.hubspot_owner_id ? owners.get(String(p.hubspot_owner_id)) ?? null : null });
      }
      await sleep(120);
    }
  }
  const now = new Date().toISOString();
  for (const l of leads) {
    const touches = (byDeal.get(l.id) ?? [])
      .map((e) => ({ object: e.object, ...info.get(`${e.object}:${e.id}`)! }))
      .filter((t) => t.at && t.at <= now)
      .sort((a, b) => b.at.localeCompare(a.at));
    l.lastCalledAt = touches.find((t) => t.object === "calls")?.at ?? null;
    const last = touches.find((t) => t.owner) ?? touches[0];
    l.lastTouchAt = last?.at ?? null;
    l.lastTouchBy = last?.owner ?? null;
  }
}

/**
 * Who holds each lead. Reps are known by first name in stage names ("Fran
 * Working") and by full name as HubSpot users, so a user whose first name
 * matches a Working-stage rep is shown by that short name.
 */
function assignHolders(leads: Lead[]) {
  const short = new Set(leads.map((l) => repFromStage(l.stage)).filter((r): r is string => !!r));
  // Stage names can shorten the first name ("Fran" for Francis); HubSpot users
  // can be in capitals ("FRANCIS ESTIVO").
  const title = (n: string) => n.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  const toRep = (full: string) => {
    const first = full.split(/\s+/)[0].toLowerCase();
    return [...short].find((r) => first === r.toLowerCase())
      ?? [...short].find((r) => r.length >= 3 && first.startsWith(r.toLowerCase()))
      ?? title(full);
  };
  for (const l of leads) {
    const stageRep = repFromStage(l.stage);
    if (stageRep) { l.holder = stageRep; l.holderVia = "stage"; }
    else if (l.owner) { l.holder = toRep(l.owner); l.holderVia = "owner"; }
    else if (l.lastTouchBy) { l.holder = toRep(l.lastTouchBy); l.holderVia = "last touch"; }
  }
}

/** The Onboarding 2 deal each lead became: the associated one created closest to Closed - Won. */
async function attachTrials(leads: Lead[], pipelines: Awaited<ReturnType<typeof getPipelines>>) {
  const ids = leads.map((l) => l.id);
  const assoc = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += 500) {
    const res = await hs<any>("/crm/v4/associations/deals/deals/batch/read", { inputs: ids.slice(i, i + 500).map((id) => ({ id })) });
    for (const r of res.results ?? []) assoc.set(String(r.from.id), (r.to ?? []).map((t: any) => String(t.toObjectId)));
    await sleep(120);
  }
  const linkIds = [...new Set([...assoc.values()].flat())];
  const linked = new Map<string, Record<string, string | null>>();
  for (let i = 0; i < linkIds.length; i += 100) {
    const res = await hs<any>("/crm/v3/objects/deals/batch/read", {
      inputs: linkIds.slice(i, i + 100).map((id) => ({ id })),
      properties: ["pipeline", "dealstage", "createdate", "date_paid"],
    });
    for (const d of res.results ?? []) linked.set(String(d.id), d.properties);
    await sleep(120);
  }
  const ob2 = pipelines.get(ONBOARDING2_PIPELINE);
  for (const l of leads) {
    const anchor = new Date(l.wonAt ?? l.createdAt).getTime();
    const best = (assoc.get(l.id) ?? [])
      .map((id) => ({ id, p: linked.get(id) }))
      .filter((x) => x.p?.pipeline === ONBOARDING2_PIPELINE)
      .sort((a, b) => Math.abs(new Date(a.p!.createdate!).getTime() - anchor) - Math.abs(new Date(b.p!.createdate!).getTime() - anchor))[0];
    if (best) {
      l.trial = {
        id: best.id,
        stage: ob2?.stages.get(best.p!.dealstage ?? "") ?? best.p!.dealstage ?? "",
        createdAt: best.p!.createdate!,
        datePaid: best.p!.date_paid || null,
      };
    }
  }
}

// ── Activity feed ────────────────────────────────────────────────────────────

export interface FeedItem {
  id: string;
  type: "call" | "meeting" | "note" | "task";
  at: string;
  owner: string | null;
  title: string;
  detail: string;
  dealId: string;
  dealName: string;
  dealStage: string;
  brand: string;
}

const FEED_TYPES = {
  call: { object: "calls", props: ["hs_timestamp", "hubspot_owner_id", "hs_call_title", "hs_call_direction", "hs_call_duration", "hs_call_status"] },
  meeting: { object: "meetings", props: ["hs_timestamp", "hubspot_owner_id", "hs_meeting_title", "hs_meeting_outcome"] },
  note: { object: "notes", props: ["hs_timestamp", "hubspot_owner_id", "hs_note_body"] },
  task: { object: "tasks", props: ["hs_timestamp", "hubspot_owner_id", "hs_task_subject", "hs_task_status"] },
} as const;

const stripHtml = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

const feedCache = new Map<number, { at: number; data: Promise<FeedItem[]> }>();
export function getFeed(days: number, fresh = false) {
  const hit = feedCache.get(days);
  if (!fresh && hit && Date.now() - hit.at < 5 * 60_000) return hit.data;
  const data = loadFeed(days);
  feedCache.set(days, { at: Date.now(), data });
  data.catch(() => feedCache.delete(days));
  return data;
}

/**
 * Calls, meetings, notes and tasks logged on lead deals in the last `days`.
 * Emails aren't included: the HubSpot private app lacks the sales-email read
 * scope (the search returns 403).
 */
async function loadFeed(days: number): Promise<FeedItem[]> {
  const since = String(Date.now() - days * 86_400_000);
  const [owners, pipelines] = await Promise.all([getOwners(), getPipelines()]);
  const items: (Omit<FeedItem, "dealId" | "dealName" | "dealStage" | "brand"> & { object: string })[] = [];

  for (const [type, cfg] of Object.entries(FEED_TYPES) as [FeedItem["type"], (typeof FEED_TYPES)[keyof typeof FEED_TYPES]][]) {
    let after: string | undefined;
    let n = 0;
    do {
      const res = await hs<any>(`/crm/v3/objects/${cfg.object}/search`, {
        filterGroups: [{ filters: [{ propertyName: "hs_timestamp", operator: "GTE", value: since }] }],
        properties: [...cfg.props], limit: 200,
        sorts: [{ propertyName: "hs_timestamp", direction: "DESCENDING" }],
        ...(after ? { after } : {}),
      });
      for (const r of res.results ?? []) {
        const p = r.properties;
        const owner = p.hubspot_owner_id ? owners.get(String(p.hubspot_owner_id)) ?? null : null;
        let title = "", detail = "";
        if (type === "call") {
          title = p.hs_call_title || "Call";
          const mins = p.hs_call_duration ? Math.round(Number(p.hs_call_duration) / 60000) : 0;
          detail = [p.hs_call_direction?.toLowerCase(), p.hs_call_status?.toLowerCase(), mins ? `${mins} min` : ""].filter(Boolean).join(" · ");
        } else if (type === "meeting") {
          title = p.hs_meeting_title || "Meeting";
          detail = (p.hs_meeting_outcome || "").toLowerCase().replace(/_/g, " ");
        } else if (type === "note") {
          title = "Note";
          detail = stripHtml(p.hs_note_body || "").slice(0, 180);
        } else {
          title = p.hs_task_subject || "Task";
          detail = (p.hs_task_status || "").toLowerCase().replace(/_/g, " ");
        }
        items.push({ id: String(r.id), type, at: p.hs_timestamp, owner, title, detail, object: cfg.object });
      }
      n += res.results?.length ?? 0;
      after = res.paging?.next?.after;
      if (n >= 9_800) break;
      if (after) await sleep(220);
    } while (after);
  }

  // Engagement → deal, keeping only lead-pipeline deals.
  const dealOf = new Map<string, string[]>();
  for (const object of new Set(items.map((i) => i.object))) {
    const ids = items.filter((i) => i.object === object).map((i) => i.id);
    for (let i = 0; i < ids.length; i += 500) {
      const res = await hs<any>(`/crm/v4/associations/${object}/deals/batch/read`, { inputs: ids.slice(i, i + 500).map((id) => ({ id })) });
      for (const r of res.results ?? []) dealOf.set(`${object}:${r.from.id}`, (r.to ?? []).map((t: any) => String(t.toObjectId)));
      await sleep(120);
    }
  }
  const dealIds = [...new Set([...dealOf.values()].flat())];
  const deals = new Map<string, Record<string, string | null>>();
  for (let i = 0; i < dealIds.length; i += 100) {
    const res = await hs<any>("/crm/v3/objects/deals/batch/read", {
      inputs: dealIds.slice(i, i + 100).map((id) => ({ id })),
      properties: ["dealname", "pipeline", "dealstage"],
    });
    for (const d of res.results ?? []) deals.set(String(d.id), d.properties);
    await sleep(120);
  }

  const out: FeedItem[] = [];
  const now = new Date().toISOString();
  for (const it of items) {
    // A task's timestamp is its due date; only show what has already happened.
    if (it.at > now) continue;
    for (const did of dealOf.get(`${it.object}:${it.id}`) ?? []) {
      const d = deals.get(did);
      if (!d?.pipeline || !LEAD_PIPELINES[d.pipeline]) continue;
      const { object: _o, ...rest } = it;
      out.push({
        ...rest,
        dealId: did,
        dealName: d.dealname ?? "",
        dealStage: pipelines.get(d.pipeline)?.stages.get(d.dealstage ?? "") ?? "",
        brand: LEAD_PIPELINES[d.pipeline].brand,
      });
      break; // one row per activity
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
