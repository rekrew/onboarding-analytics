/**
 * Thin HubSpot REST helper. Uses the same private-app token as the marketing
 * dashboards (HUBSPOT_ACCESS_TOKEN).
 */

const BASE = "https://api.hubapi.com";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function hs<T = any>(path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${process.env.HUBSPOT_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    // HubSpot rate-limits searches to a few per second; back off and retry.
    if (res.status === 429 && attempt < 6) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`HubSpot ${path}: ${json.message ?? res.status}`);
    return json as T;
  }
}

export { sleep };

// ── Portal identity ───────────────────────────────────────────────────────────

export interface PortalInfo {
  /** Numeric hub id — the `/contacts/<portalId>/` segment of every CRM record URL. */
  portalId: number | null;
  /** app.hubspot.com, or the regional equivalent for non-NA1 portals. */
  uiDomain: string;
}

let portalInfoPromise: Promise<PortalInfo> | null = null;

/** Looked up once per process so the UI can link deals back into HubSpot. */
export function getPortalInfo(): Promise<PortalInfo> {
  portalInfoPromise ??= (async () => {
    try {
      const json = await hs("/account-info/v3/details");
      return { portalId: json.portalId ?? null, uiDomain: json.uiDomain || "app.hubspot.com" };
    } catch (e) {
      console.error("HubSpot account-info lookup failed:", e);
      portalInfoPromise = null; // let a later request retry
      return { portalId: null, uiDomain: "app.hubspot.com" };
    }
  })();
  return portalInfoPromise;
}
