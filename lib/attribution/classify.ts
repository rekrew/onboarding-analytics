import * as AL from "./al-classify";
import * as RS from "./rs-classify";
import { aiAssistant, isPaidAI } from "./ai-channels";
import { applyRecovery, isAutoTaggedPpc, isHubSpotInternalUrl, recoverPaidCampaign, recoverTouch, type PropHistory } from "./history";

/**
 * Credits a lead deal (Inbound Leads for AL, RS Inbound for RS) to a marketing
 * channel, using the same order of rules as each dashboard's Monthly Report:
 *
 *   1. Recover touches HubSpot overwrote with a form/meeting URL or Auto-tagged PPC.
 *   2. (AL only) Bing Ads, if any field on either touch names Bing and no gclid.
 *   3. (AL only) Paid AI, if an AI assistant is the UTM source with a paid medium.
 *   4. Paid channels on first OR last touch: Google Ads, then Meta Ads.
 *   5. Otherwise the last touch (first touch if the last is a form/meeting URL):
 *      Inbound Form / Meeting, then the pre-classification rules (Offline,
 *      Organic, Email, Direct), then Referral, then HubSpot's own source.
 *
 * Differences from the dashboards: they also check a deal's campaign against
 * the live Google/Meta campaign lists ("Google deal whose campaign is really a
 * Meta campaign", "Paid AI unless the campaign is a known Google/Meta one").
 * This app doesn't load the ad accounts, so those two cross-checks are skipped
 * and campaign names are shown as HubSpot recorded them.
 */

export type Brand = "AL" | "RS";

export interface Attribution {
  /** Lead bucket, e.g. "Paid Search", "Organic Search", "Direct". */
  bucket: string;
  /** Channel within the bucket, e.g. "Google Ads", "Bing Organic", "ChatGPT". */
  channel: string;
  /** Campaign, referring domain or landing page, when there is one. */
  detail: string | null;
  /** Where it came from: the inbound lead deal (default) or a WhatConverts lead (lib/attribution/whatconverts.ts). */
  via?: "deal" | "whatconverts";
}

export const ATTRIBUTION_PROPERTIES = [
  "hs_analytics_latest_source", "hs_analytics_latest_source_data_1", "hs_analytics_latest_source_data_2",
  "hs_analytics_source", "hs_analytics_source_data_1", "hs_analytics_source_data_2",
  "utm_source", "utm_medium", "utm_campaign",
  "first_utm_source", "first_utm_medium", "first_utm_campaign",
  "hs_google_click_id", "hs_facebook_click_id",
];

/** True when the deal's live first or last touch was overwritten and history should be read. */
export function needsHistory(p: Record<string, any>): boolean {
  const d1s = [
    p.hs_analytics_source_data_1 || p.hs_analytics_latest_source_data_1,
    p.hs_analytics_latest_source_data_1 || p.hs_analytics_source_data_1,
  ];
  return d1s.some((d) => isHubSpotInternalUrl(d) || isAutoTaggedPpc(d));
}

const NON_PAID: Record<string, { bucket: string; channel: string }> = {
  ORGANIC_SEARCH:  { bucket: "Organic Search", channel: "Google Organic" },
  SOCIAL_MEDIA:    { bucket: "Organic Social", channel: "Organic Social" },
  DIRECT_TRAFFIC:  { bucket: "Direct", channel: "Direct" },
  EMAIL_MARKETING: { bucket: "Email", channel: "Email" },
  OFFLINE:         { bucket: "Offline", channel: "Offline" },
  OTHER_CAMPAIGNS: { bucket: "Other", channel: "Other Campaigns" },
};

function nonPaid(src: string, tp: AL.TP, lib: typeof AL | typeof RS, brand: Brand): Attribution {
  if (src === "AI_REFERRALS") return { bucket: "Organic Search", channel: `AI: ${aiAssistant(tp)}`, detail: null };
  if (src === "ORGANIC_SEARCH" && brand === "AL" && AL.isBingOrganic(tp)) return { bucket: "Organic Search", channel: "Bing Organic", detail: null };
  if (src === "DIRECT_TRAFFIC") return { bucket: "Direct", channel: "Direct", detail: lib.normalizeDirectUrl(tp.data1 || tp.data2) };
  const m = NON_PAID[src];
  return m ? { ...m, detail: null } : { bucket: "Other", channel: src || "Unclassified", detail: null };
}

function googleAds(tp: AL.TP, lib: typeof AL | typeof RS): Attribution {
  const key = lib.googleCampaignKey(tp);
  const unknown = !key || isAutoTaggedPpc(key);
  return { bucket: "Paid Search", channel: "Google Ads", detail: unknown ? "Campaign unknown (auto-tagged)" : key };
}
function metaAds(tp: AL.TP, lib: typeof AL | typeof RS): Attribution {
  return { bucket: "Paid Social", channel: "Meta Ads", detail: lib.metaCampaignKey(tp) || null };
}

export function classifyLeadDeal(brand: Brand, p: Record<string, any>, hist?: PropHistory): Attribution {
  return brand === "AL" ? classifyAL(p, hist) : classifyRS(p, hist);
}

// ── Answering Legal (analytics/app/api/monthly-report) ───────────────────────

function classifyAL(p: Record<string, any>, hist?: PropHistory): Attribution {
  const firstTp = AL.touchProps(p, "first");
  const lastTp = AL.touchProps(p, "last");

  if (hist) {
    for (const [tp, touch] of [[firstTp, "first"], [lastTp, "last"]] as const) {
      if (isAutoTaggedPpc(tp.data1)) {
        const rec = recoverPaidCampaign(hist, touch);
        if (rec) tp.data1 = rec.campaign;
      } else if (isHubSpotInternalUrl(tp.data1)) {
        const rec = recoverTouch(hist, touch);
        if (rec) { tp.source = rec.source ?? tp.source; tp.data1 = rec.data1; tp.data2 = rec.data2 ?? tp.data2; }
      }
    }
  }

  if (!firstTp.gclid && !lastTp.gclid && (AL.isBingAds(lastTp) || AL.isBingAds(firstTp))) {
    const tp = AL.isBingAds(lastTp) ? lastTp : firstTp;
    return { bucket: "Bing Ads", channel: "Bing Ads", detail: AL.bingCampaignKey(tp) || null };
  }

  const aiTp = isPaidAI(lastTp) ? lastTp : isPaidAI(firstTp) ? firstTp : null;
  if (aiTp && !aiTp.gclid && !aiTp.fbclid) {
    return { bucket: "Paid AI", channel: `${aiAssistant(aiTp)} Ads`, detail: AL.norm(aiTp.utmCamp) || null };
  }

  const isGoogle = firstTp.gclid || lastTp.gclid || AL.isPaidSearch(firstTp) || AL.isPaidSearch(lastTp);
  const isMeta = firstTp.fbclid || lastTp.fbclid || AL.isPaidSocial(firstTp) || AL.isPaidSocial(lastTp);
  if (isGoogle) return googleAds((lastTp.gclid || AL.isPaidSearch(lastTp)) ? lastTp : firstTp, AL);
  if (isMeta) return metaAds((lastTp.fbclid || AL.isPaidSocial(lastTp)) ? lastTp : firstTp, AL);

  const isFormTouch = (tp: AL.TP) => [tp.data1, tp.data2, tp.utmCamp].some((f) => isHubSpotInternalUrl(f));
  const tp = isFormTouch(lastTp) ? firstTp : lastTp;
  if (isHubSpotInternalUrl(tp.data1)) {
    return { bucket: "Inbound Form / Meeting", channel: "Inbound Form / Meeting", detail: AL.normalizeDirectUrl(tp.data1) };
  }

  const forced = AL.preClassify(tp);
  if (forced) return nonPaid(forced, tp, AL, "AL");
  if (tp.source === "REFERRALS" || (tp.utmMed || "").toLowerCase() === "referral") {
    return { bucket: "Referral", channel: "Referral", detail: AL.referrerDomain(tp) };
  }
  return nonPaid(tp.source || "OTHER_CAMPAIGNS", tp, AL, "AL");
}

// ── Ring Savvy (rs-analytics/app/api/monthly-report) ─────────────────────────

function classifyRS(p: Record<string, any>, hist?: PropHistory): Attribution {
  const firstTp = RS.touchProps(p, "first");
  const lastTp = RS.touchProps(p, "last");

  if (RS.isHubSpotInternalUrl(firstTp.data1) || isAutoTaggedPpc(firstTp.data1)) applyRecovery(firstTp, hist, "first");
  const lastFormOnly =
    (RS.isHubSpotInternalUrl(lastTp.data1) || isAutoTaggedPpc(lastTp.data1)) && applyRecovery(lastTp, hist, "last").formOnly;

  const isGoogle = firstTp.gclid || lastTp.gclid || RS.isPaidSearch(firstTp) || RS.isPaidSearch(lastTp);
  const isMeta = firstTp.fbclid || lastTp.fbclid || RS.isPaidSocial(firstTp) || RS.isPaidSocial(lastTp);
  if (isGoogle) return googleAds((lastTp.gclid || RS.isPaidSearch(lastTp)) ? lastTp : firstTp, RS);
  if (isMeta) return metaAds((lastTp.fbclid || RS.isPaidSocial(lastTp)) ? lastTp : firstTp, RS);

  const tp = lastTp;
  if (lastFormOnly) {
    return { bucket: "Inbound Form / Meeting", channel: "Inbound Form / Meeting", detail: RS.normalizeDirectUrl(tp.data1) };
  }
  const forced = RS.preClassify(tp);
  if (forced) return nonPaid(forced, tp, RS, "RS");
  if (tp.source === "REFERRALS" || (tp.utmMed || "").toLowerCase() === "referral") {
    return { bucket: "Referral", channel: "Referral", detail: RS.referrerDomain(tp) };
  }
  return nonPaid(tp.source || "OTHER_CAMPAIGNS", tp, RS, "RS");
}
