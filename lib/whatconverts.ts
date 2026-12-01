/**
 * WhatConverts lookups: find leads for a phone number or email address.
 * Needs WHATCONVERTS_API_TOKEN and WHATCONVERTS_API_SECRET (a profile or
 * master account key). Limits: 10,000 requests a day, 20 at once, and a
 * date range of at most 400 days per request.
 */

const BASE = "https://app.whatconverts.com/api/v1/leads";

export const whatConvertsConfigured = () => !!(process.env.WHATCONVERTS_API_TOKEN && process.env.WHATCONVERTS_API_SECRET);

export interface WcLead {
  id: string; type: string; at: string; source: string; medium: string; campaign: string; profile: string;
}

/** US numbers to E.164 (+1XXXXXXXXXX), which WhatConverts requires; null when it isn't a phone number. */
export function toE164(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith("1")) return `+${d}`;
  return null;
}

/** Every phone number in a free-text field ("Main: 212-555-0100, cell (917) 555 0199"). */
export function phonesIn(text: string | null | undefined): string[] {
  if (!text) return [];
  const found = text.match(/\+?1?[\s.(-]*\d{3}[\s.)-]*\d{3}[\s.-]*\d{4}/g) ?? [];
  return [...new Set(found.map(toE164).filter((p): p is string => !!p))];
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const auth = () => Buffer.from(`${process.env.WHATCONVERTS_API_TOKEN!.trim()}:${process.env.WHATCONVERTS_API_SECRET!.trim()}`).toString("base64");

async function getPage(qs: URLSearchParams): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}?${qs}`, { headers: { Authorization: `Basic ${auth()}` }, cache: "no-store" });
    if ((res.status === 429 || res.status >= 500) && attempt < 4) { await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); continue; }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`WhatConverts: ${json.error_message ?? json.message ?? res.status}`);
    return json;
  }
}

/** A lead plus the caller/contact phones (E.164) and email it can be matched on. */
export interface WcIndexedLead extends WcLead { phones: string[]; email: string; ms: number }

const toLead = (l: any): WcIndexedLead => {
  const at = String(l.date_created ?? "");
  return {
    id: String(l.lead_id), type: String(l.lead_type ?? ""), at,
    source: l.lead_source ?? "", medium: l.lead_medium ?? "", campaign: l.lead_campaign ?? "", profile: l.profile ?? "",
    // Caller / contact numbers only; tracking_number and destination_number are our own lines.
    phones: [...new Set([l.contact_phone_number, l.phone_number, l.caller_number].map((x) => (x ? toE164(String(x)) : null)).filter((x): x is string => !!x))],
    email: String(l.contact_email_address ?? "").trim().toLowerCase(),
    ms: new Date(at.replace(" ", "T")).getTime(),
  };
};

const bulkCache = new Map<string, { at: number; data: Promise<WcIndexedLead[]> }>();

/**
 * Every lead created between two dates, downloaded in bulk (2,500 a page, in
 * windows of at most 395 days). Far fewer requests than one search per phone.
 * Cached for 30 minutes per day range.
 */
export function allLeads(startMs: number, endMs: number): Promise<WcIndexedLead[]> {
  const key = `${iso(startMs)}:${iso(endMs)}`;
  const hit = bulkCache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.data;
  const data = (async () => {
    const windows: [number, number][] = [];
    for (let s = startMs; s <= endMs; s += 395 * 86_400_000) windows.push([s, Math.min(endMs, s + 394 * 86_400_000)]);
    const out: WcIndexedLead[] = [];
    await pool(windows, 3, async ([s, e]) => {
      const qs = (page: number) => new URLSearchParams({ leads_per_page: "2500", start_date: iso(s), end_date: iso(e), page_number: String(page) });
      const first = await getPage(qs(1));
      out.push(...(first.leads ?? []).map(toLead));
      const pages = Number(first.total_pages ?? 1);
      await pool(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2), 4, async (pg) => {
        out.push(...((await getPage(qs(pg))).leads ?? []).map(toLead));
      });
    });
    return [...new Map(out.map((l) => [l.id, l])).values()];
  })();
  bulkCache.set(key, { at: Date.now(), data });
  data.catch(() => bulkCache.delete(key));
  return data;
}

/** Run tasks with at most `n` in flight. */
export async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}
