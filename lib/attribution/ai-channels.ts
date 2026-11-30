// COPIED VERBATIM from analytics/lib/ai-channels.ts — keep in sync with that dashboard.
// Do not edit rules here without changing them there too.

/**
 * AI assistant traffic (ChatGPT, Gemini, Perplexity, …).
 *
 * Shared by the attribution and monthly-report pipelines so the two tabs can't
 * drift on how AI traffic is recognised.
 */

/** The subset of a touch record these helpers need. */
export interface AiTouch {
  data1:  string | null;
  data2:  string | null;
  utmSrc: string | null;
  utmMed: string | null;
}

export const AI_ASSISTANTS: { match: RegExp; label: string }[] = [
  { match: /chatgpt|openai/i,   label: "ChatGPT" },
  { match: /gemini|bard/i,      label: "Gemini" },
  { match: /perplexity/i,       label: "Perplexity" },
  { match: /claude|anthropic/i, label: "Claude" },
  { match: /copilot/i,          label: "Copilot" },
];

const PAID_MEDIUMS = [
  "cpc", "ppc", "paid", "paidsearch", "paid search",
  "paid_search", "paidsocial", "paid_social",
];

/** Which assistant sent this deal, for breaking AI traffic out by surface. */
export function aiAssistant(tp: AiTouch): string {
  const hay = `${tp.data1 ?? ""} ${tp.utmSrc ?? ""} ${tp.data2 ?? ""}`;
  for (const a of AI_ASSISTANTS) if (a.match.test(hay)) return a.label;
  return "Other AI";
}

/**
 * A paid click on an AI surface (e.g. ChatGPT Ads): an assistant named as the
 * source together with a paid medium.
 *
 * Organic AI referrals arrive as a bare referrer domain with no medium, so the
 * paid medium is the only thing separating the two. Callers must still confirm
 * the campaign doesn't belong to Google or Meta — an ad click that passed
 * through ChatGPT can carry utm_source=chatgpt.com while naming a Google
 * campaign, and that lead belongs to whoever actually paid for it.
 */
export function isPaidAI(tp: AiTouch): boolean {
  const src = (tp.utmSrc || "").toLowerCase();
  const med = (tp.utmMed || "").toLowerCase().trim();
  if (!AI_ASSISTANTS.some((a) => a.match.test(src))) return false;
  return PAID_MEDIUMS.includes(med);
}
