import { hs, sleep } from "../hubspot";

/**
 * Source recovery, ported from analytics/lib/hubspot-history.ts and
 * rs-analytics/lib/hubspot-history.ts (applyRecovery). Logic unchanged; only
 * the HubSpot client is swapped for this app's fetch helper.
 *
 * HubSpot overwrites a deal's analytics source when someone opens an embedded
 * form or a meeting link (and writes "Auto-tagged PPC" when it saw a gclid but
 * no campaign). The real values survive in property history.
 */

export type Touch = "first" | "last";
export interface Version { value: string; timestamp: number }
export type PropHistory = Record<string, Version[]>;
export interface RecoveredTouch { source: string | null; data1: string | null; data2: string | null; at: string }

const LAST_PROPS  = ["hs_analytics_latest_source", "hs_analytics_latest_source_data_1", "hs_analytics_latest_source_data_2"] as const;
const FIRST_PROPS = ["hs_analytics_source", "hs_analytics_source_data_1", "hs_analytics_source_data_2"] as const;
export const HISTORY_PROPS: string[] = [...LAST_PROPS, ...FIRST_PROPS];

/**
 * A HubSpot form or meeting-booking URL. Uses the Ring Savvy dashboard's
 * broader pattern (also regional meetings-<hub>.hubspot.com and
 * app.hubspot.com/meetings), which is a superset of Answering Legal's.
 */
export function isHubSpotInternalUrl(s?: string | null): boolean {
  if (!s) return false;
  return /hsforms\.com|meetings(-[a-z0-9]+)?\.hubspot\.com|hubspot\.com\/meetings/i.test(s);
}

export function isAutoTaggedPpc(s?: string | null): boolean {
  if (!s) return false;
  return s.toLowerCase().replace(/[_\-]/g, " ").replace(/\s+/g, " ").trim() === "auto tagged ppc";
}

export function needsRecovery(data1?: string | null): boolean {
  return isHubSpotInternalUrl(data1) || isAutoTaggedPpc(data1);
}

function isUsableData1(value: string): boolean {
  const v = (value ?? "").trim();
  if (!v || v.toLowerCase() === "none") return false;
  return !isHubSpotInternalUrl(v) && !isAutoTaggedPpc(v);
}

function valueAsOf(versions: Version[] | undefined, ts: number, toleranceMs = 10_000): string | null {
  if (!versions?.length) return null;
  let nearest: Version | null = null;
  let nearestDelta = Infinity;
  for (const v of versions) {
    const delta = Math.abs(v.timestamp - ts);
    if (delta <= toleranceMs && delta < nearestDelta) { nearest = v; nearestDelta = delta; }
  }
  if (nearest) return nearest.value || null;
  let prior: Version | null = null;
  for (const v of versions) if (v.timestamp <= ts) prior = v;
  return (prior ?? versions[0]).value || null;
}

function pickFrom(hist: PropHistory, props: readonly [string, string, string], prefer: "newest" | "oldest"): RecoveredTouch | null {
  const [srcProp, d1Prop, d2Prop] = props;
  const usable = (hist[d1Prop] ?? []).filter((v) => isUsableData1(v.value));
  if (!usable.length) return null;
  const chosen = prefer === "newest" ? usable[usable.length - 1] : usable[0];
  return {
    source: valueAsOf(hist[srcProp], chosen.timestamp),
    data1: chosen.value,
    data2: valueAsOf(hist[d2Prop], chosen.timestamp),
    at: new Date(chosen.timestamp).toISOString(),
  };
}

export function recoverTouch(hist: PropHistory, touch: Touch): RecoveredTouch | null {
  const prefer = touch === "last" ? "newest" : "oldest";
  const primary = touch === "last" ? LAST_PROPS : FIRST_PROPS;
  const secondary = touch === "last" ? FIRST_PROPS : LAST_PROPS;
  return pickFrom(hist, primary, prefer) ?? pickFrom(hist, secondary, prefer);
}

function looksLikeUrl(s: string): boolean {
  const l = s.toLowerCase();
  return l.includes("://") || /\.(com|net|org|io|co)\b/.test(l) || l.startsWith("www.");
}

/** Only the Google Ads campaign name, and only from versions recorded while the source was PAID_SEARCH. */
export function recoverPaidCampaign(hist: PropHistory, touch: Touch): { campaign: string; at: string } | null {
  const candidates: Version[] = [];
  for (const props of [FIRST_PROPS, LAST_PROPS]) {
    const [srcProp, d1Prop] = props;
    for (const v of hist[d1Prop] ?? []) {
      if (!isUsableData1(v.value) || looksLikeUrl(v.value)) continue;
      if (v.value.toLowerCase().includes("unknown keywords")) continue;
      if (valueAsOf(hist[srcProp], v.timestamp) !== "PAID_SEARCH") continue;
      candidates.push(v);
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.timestamp - b.timestamp);
  const chosen = touch === "last" ? candidates[candidates.length - 1] : candidates[0];
  return { campaign: chosen.value, at: new Date(chosen.timestamp).toISOString() };
}

/**
 * Replace a clobbered touch in place (rs-analytics applyRecovery). A form URL
 * is peeled back first; what's underneath may be Auto-tagged PPC, which then
 * gets its campaign recovered.
 */
export function applyRecovery(
  tp: { source: string | null; data1: string | null; data2: string | null },
  hist: PropHistory | undefined,
  touch: Touch,
): { formOnly: boolean; autoTagged: boolean } {
  const out = { formOnly: false, autoTagged: false };
  if (isHubSpotInternalUrl(tp.data1)) {
    const rec = hist ? recoverTouch(hist, touch) : null;
    if (!rec) { out.formOnly = true; return out; }
    tp.source = rec.source ?? tp.source;
    tp.data1 = rec.data1;
    tp.data2 = rec.data2 ?? tp.data2;
  }
  if (isAutoTaggedPpc(tp.data1)) {
    out.autoTagged = true;
    const rec = hist ? recoverPaidCampaign(hist, touch) : null;
    if (rec) tp.data1 = rec.campaign;
  }
  return out;
}

/** Property history for deals, 50 per call (HubSpot's cap with propertiesWithHistory). */
export async function fetchDealHistories(ids: string[]): Promise<Map<string, PropHistory>> {
  const out = new Map<string, PropHistory>();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    try {
      const res = await hs<any>("/crm/v3/objects/deals/batch/read", {
        inputs: chunk.map((id) => ({ id })),
        properties: ["dealname"],
        propertiesWithHistory: HISTORY_PROPS,
      });
      for (const deal of res.results ?? []) {
        const hist: PropHistory = {};
        for (const [prop, versions] of Object.entries((deal.propertiesWithHistory ?? {}) as Record<string, any[]>)) {
          hist[prop] = (versions ?? [])
            .map((v) => ({ value: v.value ?? "", timestamp: new Date(v.timestamp).getTime() }))
            .sort((a, b) => a.timestamp - b.timestamp);
        }
        out.set(String(deal.id), hist);
      }
    } catch (e) {
      console.error(`Deal history batch ${i / 50} failed; those deals use live values:`, e);
    }
    await sleep(200);
  }
  return out;
}
