/**
 * Per-rep lead review: the notes, calls and meetings on a lead deal, and a
 * Claude-written read of why each flagged deal is stalling, for the sales
 * manager to review. Nothing here sends anything to anyone.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { hs, sleep } from "./hubspot";
import { getOwners } from "./leads";

export interface HistoryItem {
  type: "call" | "note" | "meeting";
  at: string;
  by: string | null;
  title: string;
  /** Outcome / direction / length for calls, outcome for meetings. */
  meta: string;
  body: string;
}

const PROPS = {
  calls: ["hs_timestamp", "hubspot_owner_id", "hs_call_title", "hs_call_body", "hs_call_status", "hs_call_direction", "hs_call_duration", "hs_call_disposition"],
  notes: ["hs_timestamp", "hubspot_owner_id", "hs_note_body"],
  meetings: ["hs_timestamp", "hubspot_owner_id", "hs_meeting_title", "hs_meeting_body", "hs_meeting_outcome"],
} as const;
const TYPE = { calls: "call", notes: "note", meetings: "meeting" } as const;

const stripHtml = (s: string) =>
  s.replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

let dispositions: { at: number; map: Map<string, string> } | null = null;
async function getDispositions(): Promise<Map<string, string>> {
  if (dispositions && Date.now() - dispositions.at < 3_600_000) return dispositions.map;
  const map = new Map<string, string>();
  try {
    const res = await hs<any[]>("/calling/v1/dispositions");
    for (const d of res ?? []) map.set(String(d.id), String(d.label));
  } catch { /* outcome labels are optional */ }
  dispositions = { at: Date.now(), map };
  return map;
}

/** Calls, notes and meetings on each deal, newest first. Future-dated items are skipped. */
export async function getDealHistories(dealIds: string[]): Promise<Map<string, HistoryItem[]>> {
  const [owners, disp] = await Promise.all([getOwners(), getDispositions()]);
  const out = new Map<string, HistoryItem[]>(dealIds.map((id) => [id, []]));
  const now = new Date().toISOString();

  for (const object of Object.keys(PROPS) as (keyof typeof PROPS)[]) {
    const links = new Map<string, string[]>(); // engagement → deals
    for (let i = 0; i < dealIds.length; i += 500) {
      const res = await hs<any>(`/crm/v4/associations/deals/${object}/batch/read`, { inputs: dealIds.slice(i, i + 500).map((id) => ({ id })) });
      for (const r of res.results ?? []) for (const t of r.to ?? []) {
        const k = String(t.toObjectId);
        links.set(k, [...(links.get(k) ?? []), String(r.from.id)]);
      }
      await sleep(120);
    }
    const ids = [...links.keys()];
    for (let i = 0; i < ids.length; i += 100) {
      const res = await hs<any>(`/crm/v3/objects/${object}/batch/read`, { inputs: ids.slice(i, i + 100).map((id) => ({ id })), properties: [...PROPS[object]] });
      for (const e of res.results ?? []) {
        const p = e.properties ?? {};
        if (!p.hs_timestamp || p.hs_timestamp > now) continue;
        const by = p.hubspot_owner_id ? owners.get(String(p.hubspot_owner_id)) ?? null : null;
        let title = "", meta = "", body = "";
        if (object === "calls") {
          const mins = p.hs_call_duration ? Math.round(Number(p.hs_call_duration) / 60000) : 0;
          title = p.hs_call_title || "Call";
          meta = [disp.get(p.hs_call_disposition ?? ""), p.hs_call_direction?.toLowerCase(), mins ? `${mins} min` : ""].filter(Boolean).join(" · ");
          body = stripHtml(p.hs_call_body || "");
        } else if (object === "notes") {
          title = "Note";
          body = stripHtml(p.hs_note_body || "");
        } else {
          title = p.hs_meeting_title || "Meeting";
          meta = (p.hs_meeting_outcome || "").toLowerCase().replace(/_/g, " ");
          body = stripHtml(p.hs_meeting_body || "");
        }
        const item: HistoryItem = { type: TYPE[object], at: p.hs_timestamp, by, title, meta, body };
        for (const d of links.get(String(e.id)) ?? []) out.get(d)?.push(item);
      }
      await sleep(120);
    }
  }
  for (const list of out.values()) list.sort((a, b) => b.at.localeCompare(a.at));
  return out;
}

// ── Manager summary ───────────────────────────────────────────────────────────

export interface ReviewDeal {
  id: string; name: string; stage: string; createdAt: string; stageEnteredAt: string | null;
  calls: number; lastTouchAt: string | null;
}

const Summary = z.object({
  overview: z.string().describe("2-4 sentences for the sales manager on this rep's held leads: patterns in why deals stall, and anything urgent."),
  deals: z.array(z.object({
    dealId: z.string(),
    why: z.string().describe("One or two sentences: why this deal is stuck or being lost, based only on the notes and calls."),
    action: z.enum(["follow up", "send something", "give up"]),
    next: z.string().describe("The concrete next step: who to call and what to say, what to send, or why to close it out."),
  })),
});
export type RepSummary = z.infer<typeof Summary> & { rep: string; generatedAt: string };

const SYSTEM = `You review stalled inbound sales leads for Answering Legal (a legal answering service, "AL") and Ring Savvy (a small-business answering service, "RS") so the sales manager can decide what to do with each one.

Reps should only be holding leads in "Scheduled Appt". A lead sitting in a rep's "<Rep> Working" stage is flagged for review. For each deal you get its stage, how long it has been there, how many calls were logged, and its call, note and meeting history, newest first.

For each deal, say why it is stuck or being lost, grounded only in what the history shows (no answer after N calls, prospect said they're happy with their current service, pricing objection, wrong number, asked for a callback that never happened, no notes at all, etc.). If the history is empty or says nothing useful, say that plainly rather than guessing. Then pick one action:
- "follow up": there is a real reason to keep trying; say when and with what angle.
- "send something": an email or material would move it (pricing, a trial link, a case study); say what.
- "give up": enough attempts with no engagement, or a clear no; say why it should be closed out.

Be direct and brief; the manager reads many of these. Return every deal you were given, keyed by its dealId.`;

const daysAgo = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : null);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);

function describe(d: ReviewDeal, history: HistoryItem[]): string {
  const lines = [
    `<deal dealId="${d.id}">`,
    `Name: ${d.name}`,
    `Stage: ${d.stage} (for ${daysAgo(d.stageEnteredAt) ?? "?"} days); lead came in ${daysAgo(d.createdAt)} days ago`,
    `Calls logged: ${d.calls}; last touched ${d.lastTouchAt ? `${daysAgo(d.lastTouchAt)} days ago` : "never"}`,
    history.length ? "History (newest first):" : "History: nothing logged",
    ...history.slice(0, 25).map((h) =>
      `- ${h.at.slice(0, 10)} ${h.type}${h.by ? ` by ${h.by}` : ""}: ${h.title}${h.meta ? ` (${h.meta})` : ""}${h.body ? ` — ${clip(h.body, 800)}` : ""}`),
    "</deal>",
  ];
  return lines.join("\n");
}

const summaryCache = new Map<string, { at: number; data: Promise<RepSummary> }>();

/** One Claude call per rep. Cached for an hour per rep + set of deals. */
export function summarizeRep(rep: string, deals: ReviewDeal[], fresh = false): Promise<RepSummary> {
  const key = rep + "|" + deals.map((d) => d.id).sort().join(",");
  const hit = summaryCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < 3_600_000) return hit.data;
  const data = loadSummary(rep, deals);
  summaryCache.set(key, { at: Date.now(), data });
  data.catch(() => summaryCache.delete(key));
  return data;
}

async function loadSummary(rep: string, deals: ReviewDeal[]): Promise<RepSummary> {
  const histories = await getDealHistories(deals.map((d) => d.id));
  // Trim: a key copied from a Windows .env file can carry a trailing \r.
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY?.trim() });
  const response = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(Summary) },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    messages: [{
      role: "user",
      content: `Rep: ${rep}\nToday: ${new Date().toISOString().slice(0, 10)}\n\n${deals.map((d) => describe(d, histories.get(d.id) ?? [])).join("\n\n")}`,
    }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to summarize these deals.");
  if (!response.parsed_output) throw new Error(`Summary came back incomplete (${response.stop_reason}).`);
  return { ...response.parsed_output, rep, generatedAt: new Date().toISOString() };
}
