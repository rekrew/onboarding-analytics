import * as AL from "./al-classify";
import * as RS from "./rs-classify";
import type { AdSpendResponse, Platform, SpendBrand } from "../ad-spend";

/**
 * Ties a trial's attributed campaign (Attribution.detail) to a campaign the ad
 * platform reported spend for, with each brand's own matching rules (aliases,
 * fuzzy names, Meta campaign IDs), as the dashboards' Monthly Reports do.
 * Client-safe: no server imports.
 */

/** The ad platform a paid channel's spend comes from. */
export const PLATFORM_OF_CHANNEL: Record<string, Platform> = {
  "Google Ads": "google", "Meta Ads": "meta", "Bing Ads": "bing", "ChatGPT Ads": "chatgpt",
};
/** Where a platform's campaigns sit in the Trial Attribution table. */
export const CHANNEL_OF_PLATFORM: Record<Platform, { bucket: string; channel: string }> = {
  google:  { bucket: "Paid Search", channel: "Google Ads" },
  meta:    { bucket: "Paid Social", channel: "Meta Ads" },
  bing:    { bucket: "Bing Ads", channel: "Bing Ads" },
  chatgpt: { bucket: "Paid AI", channel: "ChatGPT Ads" },
};

export const spendBrandOf = (brand: string): SpendBrand | null =>
  brand === "ANSWERING LEGAL" ? "AL" : brand === "RING SAVVY" ? "RS" : null;

export interface SpendMatcher {
  /** The reported campaign name this detail is, or null when it matches none. */
  match(brand: SpendBrand, platform: Platform, detail: string | null): string | null;
  spendOf(brand: SpendBrand, platform: Platform, campaign: string): number;
}

export function makeSpendMatcher(data: AdSpendResponse | null): SpendMatcher {
  // brand|platform → norm(name) → name, and name → spend
  const byNorm = new Map<string, Map<string, string>>();
  const spend = new Map<string, number>();
  const metaIds = new Map<SpendBrand, Map<string, string>>();
  for (const b of ["AL", "RS"] as SpendBrand[]) {
    for (const [p, ps] of Object.entries(data?.brands[b] ?? {})) {
      const m = new Map<string, string>();
      for (const c of ps?.campaigns ?? []) {
        m.set(AL.norm(c.name), c.name);
        spend.set(`${b}|${p}|${c.name}`, c.spend);
      }
      byNorm.set(`${b}|${p}`, m);
      if (p === "meta") metaIds.set(b, new Map(Object.entries(ps?.idToName ?? {})));
    }
  }

  return {
    spendOf: (b, p, c) => spend.get(`${b}|${p}|${c}`) ?? 0,
    match(b, p, detail) {
      const map = byNorm.get(`${b}|${p}`);
      if (!map || !detail || p === "chatgpt") return null; // ChatGPT has one budget for the channel
      const lib = b === "AL" ? AL : RS;
      let key: string | null = null;
      if (p === "google") {
        if (/^campaign unknown/i.test(detail)) return null;
        key = lib.resolveGoogle(lib.stripTrailingId(lib.norm(detail)), map);
      } else if (p === "meta") {
        key = lib.resolveMeta(lib.norm(detail), map, metaIds.get(b));
      } else if (p === "bing") {
        // Deal details are already the dashboard's Bing names; WhatConverts ones are folded the same way.
        const folded = AL.bingCampaignKey({ utmCamp: detail, data1: null } as unknown as AL.TP) || detail;
        key = AL.norm(folded);
      }
      return key ? map.get(key) ?? null : null;
    },
  };
}
