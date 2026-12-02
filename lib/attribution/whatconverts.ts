import type { Attribution } from "./classify";
import type { WcLead } from "../whatconverts";

/**
 * Credits a trial that is inbound through a WhatConverts phone call / web form
 * (no origin deal, lib/rules.ts rule 6) to the same buckets the lead-deal
 * rules use, from the lead's source / medium / campaign:
 *
 *   1. Paid medium (cpc, ppc, paid…): Bing Ads, then Paid AI (AI assistant
 *      source), then Google Ads, then Meta Ads; any other paid source is Other.
 *   2. Otherwise an AI assistant source: Organic Search, "AI: <name>".
 *   3. Then by medium / source: Organic Search, Organic Social, Email,
 *      Referral, Offline, Direct; anything else is Other.
 *
 * The campaign (or referring source) is the detail. Unlike the lead-deal
 * rules, Bing Ads and Paid AI apply to both brands.
 */

const AI = /(chatgpt|openai|perplexity|claude|anthropic|gemini|copilot|you\.com|phind)/i;
const AI_NAME: [RegExp, string][] = [
  [/chatgpt|openai/i, "ChatGPT"], [/perplexity/i, "Perplexity"], [/claude|anthropic/i, "Claude"],
  [/gemini/i, "Gemini"], [/copilot/i, "Copilot"],
];
const aiName = (s: string) => AI_NAME.find(([re]) => re.test(s))?.[1] ?? s;

const PAID = /(cpc|ppc|paid|cpm|cpv|display|ads?$|adwords|sem)/i;
const BING = /(bing|microsoft|msn)/i;
const GOOGLE = /google/i;
const META = /(facebook|instagram|meta|^fb|^ig)/i;
const SOCIAL_SRC = /(facebook|instagram|linkedin|twitter|^x\.com|^t\.co|youtube|tiktok|pinterest|reddit|^fb|^ig)/i;

export function classifyWcLead(l: WcLead): Attribution {
  const src = (l.source ?? "").trim(), med = (l.medium ?? "").trim(), camp = (l.campaign ?? "").trim();
  const s = src.toLowerCase(), m = med.toLowerCase();
  const detail = camp && !/^\(?(not set|none)\)?$/i.test(camp) ? camp : null;
  const via = "whatconverts" as const;

  if (PAID.test(m)) {
    if (BING.test(s)) return { bucket: "Bing Ads", channel: "Bing Ads", detail, via };
    if (AI.test(s)) return { bucket: "Paid AI", channel: `${aiName(src)} Ads`, detail, via };
    if (GOOGLE.test(s)) return { bucket: "Paid Search", channel: "Google Ads", detail, via };
    if (META.test(s)) return { bucket: "Paid Social", channel: "Meta Ads", detail, via };
    return { bucket: "Other", channel: `${src || "Unknown"} (paid)`, detail, via };
  }
  if (AI.test(s)) return { bucket: "Organic Search", channel: `AI: ${aiName(src)}`, detail: null, via };
  if (m === "organic") {
    return { bucket: "Organic Search", channel: BING.test(s) ? "Bing Organic" : GOOGLE.test(s) ? "Google Organic" : `${src || "Other"} Organic`, detail: null, via };
  }
  if (/social/.test(m) || SOCIAL_SRC.test(s)) return { bucket: "Organic Social", channel: "Organic Social", detail: src || null, via };
  if (/e-?mail|newsletter/.test(m) || /e-?mail/.test(s)) return { bucket: "Email", channel: "Email", detail, via };
  if (m === "referral") return { bucket: "Referral", channel: "Referral", detail: src || null, via };
  if (/offline|print|radio|tv|direct mail/.test(m) || /offline/.test(s)) return { bucket: "Offline", channel: "Offline", detail: detail ?? (src || null), via };
  if (!s || /^\(?direct\)?$/.test(s) || /^\(?none\)?$/.test(m)) return { bucket: "Direct", channel: "Direct", detail: null, via };
  return { bucket: "Other", channel: `${src}${med ? ` / ${med}` : ""}`, detail, via };
}
