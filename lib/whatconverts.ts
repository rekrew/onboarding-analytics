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

/** Leads for one phone (E.164) or email, in the 400 days up to `endMs`. */
export async function findLeads(by: { phone: string } | { email: string }, endMs: number): Promise<WcLead[]> {
  const qs = new URLSearchParams({
    leads_per_page: "100",
    start_date: iso(endMs - 395 * 86_400_000),
    end_date: iso(endMs),
    ...("phone" in by ? { phone_number: by.phone } : { email_address: by.email }),
  });
  const auth = Buffer.from(`${process.env.WHATCONVERTS_API_TOKEN!.trim()}:${process.env.WHATCONVERTS_API_SECRET!.trim()}`).toString("base64");
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${BASE}?${qs}`, { headers: { Authorization: `Basic ${auth}` }, cache: "no-store" });
    if (res.status === 429 && attempt < 4) { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); continue; }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`WhatConverts: ${json.error_message ?? json.message ?? res.status}`);
    return (json.leads ?? []).map((l: any) => ({
      id: String(l.lead_id), type: String(l.lead_type ?? ""), at: String(l.date_created ?? ""),
      source: l.lead_source ?? "", medium: l.lead_medium ?? "", campaign: l.lead_campaign ?? "", profile: l.profile ?? "",
    }));
  }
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
