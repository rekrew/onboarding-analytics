import zlib from "zlib";
import { BING_CAMPAIGNS } from "./attribution/al-classify";

/**
 * Campaign spend for the Trial Attribution tab, per brand, from the same ad
 * accounts the AL (`analytics`) and RS (`rs-analytics`) dashboards read:
 *
 *   - Google Ads: cost by campaign from each brand's GA4 property (Paid Search,
 *     Bing sessions excluded), as `analytics/lib/google-ads.ts` does.
 *   - Meta Ads: campaign insights from each brand's ad account, plus the
 *     account's campaign directory so a bare campaign ID can be named.
 *   - Bing Ads (AL only): Microsoft Ads campaign performance report, as
 *     `analytics/lib/microsoft-ads.ts` does.
 *   - ChatGPT Ads (AL only): not connected, so estimated from its monthly
 *     budget, as `analytics/lib/ad-budgets.ts` does.
 *
 * Called over REST so this app needs no Google SDKs. A platform that can't be
 * read returns no campaigns and an `error`; spend is never guessed.
 *
 * Env: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN (shared),
 * AL_GA4_PROPERTY_ID, RS_GA4_PROPERTY_ID, AL_META_ACCESS_TOKEN,
 * AL_META_AD_ACCOUNT_ID, RS_META_ACCESS_TOKEN, RS_META_AD_ACCOUNT_ID, and the
 * MSADS_* set from `analytics`.
 */

export type SpendBrand = "AL" | "RS";
export type Platform = "google" | "meta" | "bing" | "chatgpt";

export interface CampaignSpend { name: string; spend: number }

export interface PlatformSpend {
  campaigns: CampaignSpend[];
  /** Meta only: campaign ID → name for every campaign on the account. */
  idToName?: Record<string, string>;
  /** True when the spend is an estimate from a budget, not the platform's own figure. */
  estimated?: boolean;
  error: string | null;
}

export type BrandSpend = Partial<Record<Platform, PlatformSpend>>;
export interface AdSpendResponse { startDate: string; endDate: string; brands: Record<SpendBrand, BrandSpend> }

// Values pasted into a host's settings often keep the .env file's quotes or a trailing newline.
const env = (k: string) => (process.env[k] || "").trim().replace(/^(["'])([\s\S]*)\1$/, "$2").trim();
const fail = (error: string): PlatformSpend => ({ campaigns: [], error });

function sorted(m: Map<string, number>): CampaignSpend[] {
  return [...m.entries()].map(([name, spend]) => ({ name, spend })).sort((a, b) => b.spend - a.spend);
}

/** Today in YYYY-MM-DD; a range is never charged past it. */
const today = () => new Date().toISOString().split("T")[0];

async function googleAccessToken(clientId: string, clientSecret: string, refreshToken: string): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  const json = await res.json();
  if (!res.ok || !json.access_token) throw new Error(`Google sign-in: ${json.error_description || json.error || res.status}`);
  return json.access_token;
}

// ── Google Ads (via GA4) ─────────────────────────────────────────────────────

async function googleSpend(brand: SpendBrand, startDate: string, endDate: string): Promise<PlatformSpend> {
  const prop = env(`${brand}_GA4_PROPERTY_ID`);
  if (!prop || !env("GOOGLE_REFRESH_TOKEN")) return fail(`Google Ads isn't connected (${brand}_GA4_PROPERTY_ID / GOOGLE_REFRESH_TOKEN)`);
  try {
    const token = await googleAccessToken(env("GOOGLE_CLIENT_ID"), env("GOOGLE_CLIENT_SECRET"), env("GOOGLE_REFRESH_TOKEN"));
    const property = prop.startsWith("properties/") ? prop : `properties/${prop}`;
    const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/${property}:runReport`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: "sessionCampaignName" }],
        // Paid Search only; GA4 also files Bing sessions there with no cost.
        dimensionFilter: {
          andGroup: {
            expressions: [
              { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { value: "Paid Search", matchType: "EXACT" } } },
              { notExpression: { filter: { fieldName: "sessionSource", stringFilter: { value: "bing", matchType: "CONTAINS", caseSensitive: false } } } },
            ],
          },
        },
        metrics: [{ name: "advertiserAdCost" }],
        limit: 2000,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`GA4: ${json?.error?.message ?? res.status}`);
    const m = new Map<string, number>();
    for (const row of json.rows ?? []) {
      const name = row.dimensionValues?.[0]?.value ?? "";
      if (!name || name === "(not set)") continue;
      m.set(name, (m.get(name) ?? 0) + (parseFloat(row.metricValues?.[0]?.value ?? "0") || 0));
    }
    return { campaigns: sorted(m), error: null };
  } catch (e: any) {
    console.error(`${brand} Google Ads spend:`, e);
    return fail(e?.message ?? String(e));
  }
}

// ── Meta Ads ─────────────────────────────────────────────────────────────────

const META = "https://graph.facebook.com/v19.0";

async function metaPages(url: string, maxPages: number): Promise<any[]> {
  const out: any[] = [];
  let next: string | null = url;
  for (let page = 0; next && page < maxPages; page++) {
    const res: any = await fetch(next).then((r) => r.json());
    if (res.error) throw new Error(`Meta API: ${res.error.message}`);
    out.push(...(res.data ?? []));
    next = res.paging?.next ?? null;
  }
  return out;
}

async function metaSpend(brand: SpendBrand, startDate: string, endDate: string): Promise<PlatformSpend> {
  const token = env(`${brand}_META_ACCESS_TOKEN`), account = env(`${brand}_META_AD_ACCOUNT_ID`);
  if (!token || !account) return fail(`Meta Ads isn't connected (${brand}_META_ACCESS_TOKEN / ${brand}_META_AD_ACCOUNT_ID)`);
  try {
    const insights = new URL(`${META}/${account}/insights`);
    insights.searchParams.set("access_token", token);
    insights.searchParams.set("level", "campaign");
    insights.searchParams.set("fields", "campaign_id,campaign_name,spend");
    insights.searchParams.set("time_range", JSON.stringify({ since: startDate, until: endDate }));
    insights.searchParams.set("limit", "500");

    const directory = new URL(`${META}/${account}/campaigns`);
    directory.searchParams.set("access_token", token);
    directory.searchParams.set("fields", "id,name");
    directory.searchParams.set("limit", "500");
    directory.searchParams.set("filtering", JSON.stringify([{
      field: "effective_status", operator: "IN",
      value: ["ACTIVE", "PAUSED", "DELETED", "ARCHIVED", "IN_PROCESS", "WITH_ISSUES"],
    }]));

    const [rows, dir] = await Promise.all([
      metaPages(insights.toString(), 10),
      // The directory only names bare campaign IDs; spend doesn't depend on it.
      metaPages(directory.toString(), 20).catch((e) => { console.error(`${brand} Meta campaign directory:`, e); return []; }),
    ]);
    const m = new Map<string, number>();
    const idToName: Record<string, string> = {};
    for (const c of dir) idToName[String(c.id)] = c.name;
    for (const r of rows) {
      m.set(r.campaign_name, (m.get(r.campaign_name) ?? 0) + (parseFloat(r.spend ?? "0") || 0));
      if (r.campaign_id) idToName[String(r.campaign_id)] = r.campaign_name;
    }
    return { campaigns: sorted(m), idToName, error: null };
  } catch (e: any) {
    console.error(`${brand} Meta Ads spend:`, e);
    return fail(e?.message ?? String(e));
  }
}

// ── Microsoft Ads (AL only) ──────────────────────────────────────────────────

const MS_REPORTING = "https://reporting.api.bingads.microsoft.com/Reporting/v13/GenerateReport";

/** The first file of a zip archive (Microsoft Ads reports hold exactly one). */
function unzipFirst(zip: Buffer): Buffer {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("Microsoft Ads: report is not a zip");
  const cd = zip.readUInt32LE(eocd + 16);
  const method = zip.readUInt16LE(cd + 10);
  const size = zip.readUInt32LE(cd + 20);
  const local = zip.readUInt32LE(cd + 42);
  const dataAt = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const data = zip.subarray(dataAt, dataAt + size);
  return method === 8 ? zlib.inflateRawSync(data) : data;
}

function parseCsv(text: string): string[][] {
  return text.replace(/^﻿/, "").split(/\r?\n/).filter(Boolean).map((line) => {
    const out: string[] = [];
    let cur = "", quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  });
}

const dateParts = (d: string) => { const [Year, Month, Day] = d.split("-").map(Number); return { Year, Month, Day }; };

async function bingSpend(startDate: string, endDate: string): Promise<PlatformSpend> {
  if (!env("MSADS_REFRESH_TOKEN") || !env("MSADS_DEVELOPER_TOKEN") || !env("MSADS_CUSTOMER_ID") || !env("MSADS_ACCOUNT_ID")) {
    return fail("Microsoft Ads isn't connected (MSADS_* env)");
  }
  const end = endDate < today() ? endDate : today();
  if (startDate > end) return { campaigns: [], error: null };
  try {
    // Microsoft Ads takes a Google sign-in for this account (IdentityProvider: Google).
    const token = await googleAccessToken(env("MSADS_GOOGLE_CLIENT_ID"), env("MSADS_GOOGLE_CLIENT_SECRET"), env("MSADS_REFRESH_TOKEN"));
    const headers = {
      Authorization: `Bearer ${token}`, IdentityProvider: "Google",
      DeveloperToken: env("MSADS_DEVELOPER_TOKEN"), CustomerId: env("MSADS_CUSTOMER_ID"), CustomerAccountId: env("MSADS_ACCOUNT_ID"),
      "Content-Type": "application/json",
    };
    const call = async (op: "Submit" | "Poll", body: unknown) => {
      const res = await fetch(`${MS_REPORTING}/${op}`, { method: "POST", headers, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) throw new Error(`Microsoft Ads ${op}: ${json?.Errors?.[0]?.Message ?? res.status}`);
      return json;
    };
    const { ReportRequestId } = await call("Submit", {
      ReportRequest: {
        Type: "CampaignPerformanceReportRequest", Format: "Csv", FormatVersion: "2.0",
        ExcludeReportHeader: true, ExcludeReportFooter: true, ExcludeColumnHeaders: false, ReturnOnlyCompleteData: false,
        Aggregation: "Summary",
        Columns: ["CampaignId", "CampaignName", "Spend"],
        Scope: { AccountIds: [Number(env("MSADS_ACCOUNT_ID"))] },
        Time: { CustomDateRangeStart: dateParts(startDate), CustomDateRangeEnd: dateParts(end), ReportTimeZone: "EasternTimeUSCanada" },
      },
    });
    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise((r) => setTimeout(r, 2000));
      const status = (await call("Poll", { ReportRequestId })).ReportRequestStatus;
      if (status?.Status === "Pending") continue;
      if (status?.Status !== "Success") throw new Error(`Microsoft Ads report ${status?.Status ?? "failed"}`);
      if (!status.ReportDownloadUrl) return { campaigns: [], error: null };
      const zip = Buffer.from(await (await fetch(status.ReportDownloadUrl)).arrayBuffer());
      const [header, ...rows] = parseCsv(unzipFirst(zip).toString("utf-8"));
      // The first header cell can keep a byte-order mark, which would hide CampaignId.
      const col = (n: string) => header.findIndex((h) => h.replace(/^﻿+/, "").trim() === n);
      const m = new Map<string, number>();
      for (const r of rows) {
        const id = r[col("CampaignId")];
        // Campaigns kept their Google names; the dashboard names end with the campaign id.
        const name = Object.values(BING_CAMPAIGNS).find((n) => n.endsWith("_" + id)) ?? r[col("CampaignName")];
        m.set(name, (m.get(name) ?? 0) + (parseFloat(r[col("Spend")]?.replace(/,/g, "")) || 0));
      }
      return { campaigns: sorted(m), error: null };
    }
    throw new Error("Microsoft Ads report timed out");
  } catch (e: any) {
    console.error("Bing Ads spend:", e);
    return fail(e?.message ?? String(e));
  }
}

// ── ChatGPT Ads (AL only, estimated) ─────────────────────────────────────────

/** Mirrors analytics/lib/ad-budgets.ts: keep these in sync. */
const CHATGPT_MONTHLY_BUDGET = 3000;
const CHATGPT_START_DATE = "2026-09-01";
const CHATGPT_END_DATE = "2026-11-23";

function chatGptSpend(startDate: string, endDate: string): PlatformSpend {
  const from = startDate < CHATGPT_START_DATE ? CHATGPT_START_DATE : startDate;
  let to = endDate > CHATGPT_END_DATE ? CHATGPT_END_DATE : endDate;
  if (to > today()) to = today();
  let spend = 0;
  for (const d = new Date(from + "T00:00:00Z"); d <= new Date(to + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
    spend += CHATGPT_MONTHLY_BUDGET / new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  }
  // One budget for the whole channel, not per campaign.
  return { campaigns: spend > 0 ? [{ name: "(all ChatGPT campaigns)", spend }] : [], estimated: true, error: null };
}

// ── Entry point ──────────────────────────────────────────────────────────────

const cache = new Map<string, { at: number; value: Promise<AdSpendResponse> }>();
const CACHE_MS = 10 * 60 * 1000;

async function load(startDate: string, endDate: string): Promise<AdSpendResponse> {
  const [alGoogle, alMeta, alBing, rsGoogle, rsMeta] = await Promise.all([
    googleSpend("AL", startDate, endDate), metaSpend("AL", startDate, endDate), bingSpend(startDate, endDate),
    googleSpend("RS", startDate, endDate), metaSpend("RS", startDate, endDate),
  ]);
  return {
    startDate, endDate,
    brands: {
      AL: { google: alGoogle, meta: alMeta, bing: alBing, chatgpt: chatGptSpend(startDate, endDate) },
      RS: { google: rsGoogle, meta: rsMeta },
    },
  };
}

/** Spend per brand / platform / campaign over a date range (YYYY-MM-DD, inclusive). Cached 10 minutes. */
export function getAdSpend(startDate: string, endDate: string, fresh = false): Promise<AdSpendResponse> {
  const key = startDate + "|" + endDate;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = load(startDate, endDate);
  cache.set(key, { at: Date.now(), value });
  // Don't keep a failure cached.
  value.then((v) => {
    if (Object.values(v.brands).some((b) => Object.values(b).some((p) => p?.error))) cache.delete(key);
  }, () => cache.delete(key));
  return value;
}
