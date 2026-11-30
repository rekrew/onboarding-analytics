// COPIED VERBATIM from analytics/lib/paid-classify.ts (Answering Legal) — keep in sync with that dashboard.
// Do not edit rules here without changing them there too.

/**
 * Shared attribution classification.
 *
 * Extracted from the attribution route so the attribution, and any other
 * report that needs to know whether a deal came from paid search or paid
 * social, all agree. Pure functions only — no HubSpot or ad-platform calls.
 */

export type Touch = "first" | "last";

export function norm(s?: string | null): string {
  if (!s || s.toLowerCase() === "none") return "";
  return s.toLowerCase().replace(/[_\-]/g, " ").replace(/\s+/g, " ").trim();
}

export function stripTrailingId(s: string): string {
  return s.replace(/\s+\d{5,}$/, "").trim();
}

export function stripLeadingId(s: string): string {
  return s.replace(/^\d{5,}\s+/, "").trim();
}

export function fuzzyMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

export function extractUTMParam(raw: string | null | undefined, param: string): string {
  if (!raw) return "";
  try {
    const url = raw.includes("://") ? raw : `https://${raw}`;
    return new URL(url).searchParams.get(param) || "";
  } catch {
    return "";
  }
}

export function isHubSpotInternalUrl(s: string): boolean {
  if (!s) return false;
  const l = s.toLowerCase();
  return l.includes("hsforms.com") || l.includes("meetings.hubspot.com");
}

/**
 * Normalise a raw HubSpot data_1 value into a clean "domain/path" key for
 * grouping Direct-traffic landing pages.
 */
export function normalizeDirectUrl(raw: string | null | undefined): string {
  if (!raw || raw.toLowerCase() === "none") return "(no url data)";
  try {
    const url  = raw.includes("://") ? raw : `https://${raw}`;
    const u    = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname.replace(/\/$/, "");
    return host + (path && path !== "/" ? path : "");
  } catch {
    return raw.trim();
  }
}

/** A HubSpot form/meeting link is never a real page — never surface it as a Direct URL. */
export function directUrlKey(tp: TP): string {
  const raw = tp.data1 || tp.data2;
  return isHubSpotInternalUrl(raw || "") ? "(no url data)" : normalizeDirectUrl(raw);
}

/**
 * Returns true if the deal is in a Closed Won stage.
 * Checks the custom pipeline stage label (sales_cycle_stages_2__cloned_)
 * and the standard HubSpot dealstage key (closedwon) as a fallback.
 */
export function isClosedWon(p: any): boolean {
  const custom = (p.sales_cycle_stages_2__cloned_ || "").toLowerCase().trim();
  const std    = (p.dealstage || "").toLowerCase().trim();
  return custom.includes("closed won") || custom === "closedwon" || std === "closedwon";
}

// ── Touch-model normalization ─────────────────────────────────────────────────

export interface TP {
  source:  string | null;
  data1:   string | null;
  data2:   string | null;
  utmSrc:  string | null;
  utmMed:  string | null;
  utmCamp: string | null;
  gclid:   string | null;
  fbclid:  string | null;
}

export function touchProps(p: any, touch: Touch): TP {
  if (touch === "last") {
    return {
      source:  p.hs_analytics_latest_source        || p.hs_analytics_source             || null,
      data1:   p.hs_analytics_latest_source_data_1  || p.hs_analytics_source_data_1      || null,
      data2:   p.hs_analytics_latest_source_data_2  || p.hs_analytics_source_data_2      || null,
      utmSrc:  p.utm_source    || p.first_utm_source   || null,
      utmMed:  p.utm_medium    || p.first_utm_medium   || null,
      utmCamp: p.utm_campaign  || p.first_utm_campaign || null,
      gclid:   p.hs_google_click_id   || null,
      fbclid:  p.hs_facebook_click_id || null,
    };
  }
  return {
    source:  p.hs_analytics_source             || p.hs_analytics_latest_source        || null,
    data1:   p.hs_analytics_source_data_1       || p.hs_analytics_latest_source_data_1  || null,
    data2:   p.hs_analytics_source_data_2       || p.hs_analytics_latest_source_data_2  || null,
    utmSrc:  p.first_utm_source  || p.utm_source    || null,
    utmMed:  p.first_utm_medium  || p.utm_medium    || null,
    utmCamp: p.first_utm_campaign || p.utm_campaign || null,
    gclid:   p.hs_google_click_id   || null,
    fbclid:  p.hs_facebook_click_id || null,
  };
}

// ── Campaign alias maps ───────────────────────────────────────────────────────

export const GOOGLE_ALIASES: Record<string, string> = {
  "nonbranded legal answering service":          "search nonbrand legalansweringservice us google",
  "nonbranded legal answering service 13692659658": "search nonbrand legalansweringservice us google",
  "nonbranded service":                          "search nonbrand service us google",
  "23413262857":                                 "legal intake new",
  "legal intake 23413262857":                    "legal intake new",
  "call center 23655792951":                     "call center nonbranded",
};

export const META_ALIASES: Record<string, string> = {
  "leads consolidated prospecting pareto 3%lal": "leads consolidated prospecting 3% lal",
  "leads retargeting us pareto":                  "leads retargeting social us pareto",
  "120213788676400683":                           "leads retargeting social us pareto",
  "120217001564460683":                           "leads consolidated prospecting 3% lal",
};

/** Google Ads deals we can name a channel for but not a campaign. */
export const AUTO_TAGGED_KEY = "__auto_tagged_unknown__";

// ── Classification functions (all operate on TP) ──────────────────────────────

export function preClassify(tp: TP): string | null {
  const rawKey = norm(tp.data1 || tp.utmCamp || "");
  if (!rawKey) return null;
  const key = stripLeadingId(stripTrailingId(rawKey));
  if (rawKey === "import" || rawKey === "53237774" || key === "import") return "OFFLINE";
  if (key === "crm ui") return "OFFLINE";
  if (key.includes("unknown keywords") || key.includes("(ssl)")) return "ORGANIC_SEARCH";
  if (key === "spring sale" || key.includes("warm email") || key.includes("email marketing")) return "EMAIL_MARKETING";
  if (
    key.includes("answeringlegal.com") ||
    key.startsWith("share.")           ||
    key.startsWith("www.")             ||
    key.startsWith("http")
  ) {
    // Don't override paid UTM signals with a direct URL in data1
    const med = (tp.utmMed || "").toLowerCase().trim();
    const src = (tp.utmSrc || "").toLowerCase().trim();
    const hasPaidSignal =
      ["cpc","ppc","paid","paidsearch","paid search","paid_social","paidsocial"].includes(med) ||
      src.includes("google") || src.includes("bing") || src.includes("facebook") || src.includes("instagram");
    if (!hasPaidSignal) return "DIRECT_TRAFFIC";
  }
  return null;
}

export const PAID_SEARCH_MEDIUMS  = new Set(["cpc", "ppc", "paid", "paidsearch", "paid search", "paid_search"]);
export const GOOGLE_SOURCES       = new Set(["google", "adwords", "googleads", "google ads", "bing", "microsoft"]);
export const PAID_SOCIAL_MEDIUMS  = new Set(["paidsocial", "paid social", "paid_social", "social ads"]);
export const META_SOURCES         = new Set(["facebook", "instagram", "fb", "ig", "meta"]);
export const GOOGLE_DATA1_SIGNALS = ["google ads", "google adwords", "google / cpc", "googleads", "google cpc", "adwords"];
export const META_DATA1_SIGNALS   = ["facebook", "instagram", "facebook ads", "meta ads", "facebook.com"];

export function isPaidSearch(tp: TP): boolean {
  if (tp.source === "PAID_SEARCH") return true;
  const src = (tp.utmSrc || "").toLowerCase().trim();
  const med = (tp.utmMed || "").toLowerCase().trim();
  const d1  = (tp.data1  || "").toLowerCase();
  if (med === "cpc" || med === "ppc") return true;
  if (PAID_SEARCH_MEDIUMS.has(med) && (GOOGLE_SOURCES.has(src) || src.includes("google") || src.includes("bing"))) return true;
  if (GOOGLE_DATA1_SIGNALS.some(sig => d1.includes(sig))) return true;
  return false;
}

export function isPaidSocial(tp: TP): boolean {
  if (tp.source === "PAID_SOCIAL") return true;
  const src = (tp.utmSrc || "").toLowerCase().trim();
  const med = (tp.utmMed || "").toLowerCase().trim();
  const d1  = (tp.data1  || "").toLowerCase();
  if (META_SOURCES.has(src) || src.includes("facebook") || src.includes("instagram")) return true;
  if (PAID_SOCIAL_MEDIUMS.has(med)) return true;
  if (META_DATA1_SIGNALS.some(sig => d1.includes(sig))) return true;
  return false;
}

export function googleCampaignKey(tp: TP): string {
  const candidates = [tp.utmCamp, tp.data1, tp.data2];
  for (const f of candidates) {
    if (!f) continue;
    if (isHubSpotInternalUrl(f)) continue;
    if (f.includes("?") || f.includes("utm_campaign")) {
      const utmC = extractUTMParam(f, "utm_campaign");
      if (utmC) return norm(utmC);
    }
    const n = norm(f);
    if (n) return stripTrailingId(n);
  }
  return "";
}

export function metaCampaignKey(tp: TP): string {
  const candidates = [tp.utmCamp, tp.data2, tp.data1];
  for (const f of candidates) {
    if (!f) continue;
    if (isHubSpotInternalUrl(f)) continue;
    const n = norm(f);
    if (n) return n;
  }
  return "";
}

export function resolveGoogle(
  rawKey: string,
  campaignMap: Map<string, string>,
  idMap?: Map<string, string>,
): string | null {
  if (!rawKey) return null;
  const alias = GOOGLE_ALIASES[rawKey];
  if (alias && campaignMap.has(alias)) return alias;
  if (campaignMap.has(rawKey)) return rawKey;
  if (/^\d+$/.test(rawKey)) {
    // A bare campaign ID. GA4 reports campaigns by name only, so recover the
    // name from the "<name>_<id>" form HubSpot wrote on other deals rather than
    // fuzzy-matching digits against names.
    const name = idMap?.get(rawKey);
    if (name) {
      if (campaignMap.has(name)) return name;
      for (const k of campaignMap.keys()) { if (fuzzyMatch(name, k)) return k; }
    }
    return null;
  }
  for (const k of campaignMap.keys()) { if (fuzzyMatch(rawKey, k)) return k; }
  return null;
}

export function resolveMeta(
  rawKey: string,
  campaignMap: Map<string, string>,
  idMap?: Map<string, string>,
): string | null {
  if (!rawKey) return null;
  // A bare numeric key is a Meta campaign ID, not a name. Insights only covers
  // campaigns that spent inside the reporting window, so an older ID can never
  // match by name — resolve it against the account's full campaign directory.
  if (idMap && /^\d{6,}$/.test(rawKey)) {
    const name = idMap.get(rawKey);
    if (name) return norm(name);
  }
  const alias = META_ALIASES[rawKey];
  if (alias && campaignMap.has(alias)) return alias;
  if (campaignMap.has(rawKey)) return rawKey;
  if (/^\d+$/.test(rawKey)) return null; // never fuzzy-match a bare ID against names
  for (const k of campaignMap.keys()) { if (fuzzyMatch(rawKey, k)) return k; }
  return null;
}

export function referrerDomain(tp: TP): string {
  const raw = tp.data1 || tp.utmSrc || "";
  if (!raw || raw.toLowerCase() === "none") return "Unknown Referrer";
  try {
    const url  = raw.includes("://") ? raw : `https://${raw}`;
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host || raw;
  } catch {
    return raw;
  }
}

/**
 * Google campaign ID → campaign name, learned from the deals themselves.
 * HubSpot writes "virtual_receptionist_23413262860" on some deals and the bare
 * "23413262860" on others; GA4 reports campaigns by name only, so this is the
 * only link between the two.
 */
export function buildGoogleIdMap(deals: any[]): Map<string, string> {
  const idToName = new Map<string, string>();
  for (const deal of deals) {
    const pr = deal.properties;
    for (const raw of [pr.utm_campaign, pr.first_utm_campaign,
                       pr.hs_analytics_source_data_1, pr.hs_analytics_latest_source_data_1]) {
      const m = norm(raw).match(/^(.+?)\s+(\d{6,})$/);
      if (m) idToName.set(m[2], m[1]);
    }
  }
  return idToName;
}

// ── Bing (Microsoft Ads) ──────────────────────────────────────────────────────

/** "bing" as its own word, so "plumbing_prospecting_linear" doesn't match. */
const BING_RE = /(^|[^a-z])bing([^a-z]|$)/i;

export function mentionsBing(s?: string | null): boolean {
  return !!s && BING_RE.test(s);
}

/**
 * True when any field the classifier reads names Bing. HubSpot also writes
 * "BING" into data_2 of an organic search touch to name the search engine —
 * that is an unpaid visit, so data_2 only counts on a non-organic touch.
 */
export function isBingAds(tp: TP): boolean {
  if ([tp.utmSrc, tp.utmMed, tp.utmCamp, tp.data1].some(mentionsBing)) return true;
  return tp.source !== "ORGANIC_SEARCH" && mentionsBing(tp.data2);
}

/** An organic search visit that HubSpot says came from Bing. */
export function isBingOrganic(tp: TP): boolean {
  return tp.source === "ORGANIC_SEARCH" && mentionsBing(tp.data2);
}

/**
 * The Microsoft Ads campaigns, under their current names. Deals still carry
 * older names for the same campaigns ("Bing_nonbrand_service"), and the
 * campaigns imported from Google kept their Google names in Microsoft Ads
 * ("Search_NonBrand_Service_US_Google" with utm_source=bing), so names are
 * folded by brand / product rather than matched exactly.
 */
export const BING_CAMPAIGNS = {
  branded:             "bing_branded_687866361",
  legalAnsweringSvc:   "bing_nonbranded_legal_answering_service_687866362",
  service:             "bing_nonbranded_service_687866363",
} as const;

function bingCampaignFor(key: string): string | null {
  const n = stripTrailingId(norm(key));
  if (!n || n === "bing" || /^\d+$/.test(n)) return null;
  if (isBrandedCampaign(n)) return BING_CAMPAIGNS.branded;
  const squashed = n.replace(/\s+/g, "");
  if (squashed.includes("legalansweringservice")) return BING_CAMPAIGNS.legalAnsweringSvc;
  if (squashed.includes("service")) return BING_CAMPAIGNS.service;
  return null;
}

/**
 * The Bing campaign a deal belongs to. The UTM campaign is the one Microsoft
 * Ads stamped on the click, so it is tried before HubSpot's data_1. Returns
 * the folded campaign name, the raw (normalized) campaign string when it
 * names a campaign we don't recognise, or "" when there is no campaign at all.
 */
export function bingCampaignKey(tp: TP): string {
  let fallback = "";
  for (const f of [tp.utmCamp, tp.data1]) {
    if (!f || isHubSpotInternalUrl(f)) continue;
    let raw = f;
    if (f.includes("?") || f.includes("utm_campaign")) raw = extractUTMParam(f, "utm_campaign");
    else if (f.includes("://") || /^www\./i.test(f) || /\.[a-z]{2,}(\/|$)/i.test(f)) continue; // a page URL, not a campaign
    const folded = bingCampaignFor(raw);
    if (folded) return folded;
    const n = stripTrailingId(norm(raw));
    if (!fallback && n && n !== "bing") fallback = n;
  }
  return fallback;
}

/**
 * Brand-defence campaigns, e.g. "Branded_Search_Google", "bing_branded_687866361".
 * The non-brand check has to come first: "Search_NonBrand_Service_US_Google"
 * contains "brand" as a substring of "NonBrand".
 */
export function isBrandedCampaign(name: string): boolean {
  const n = (name || "").toLowerCase();
  if (/non[\s_-]?brand/.test(n)) return false;
  return /brand/.test(n);
}

