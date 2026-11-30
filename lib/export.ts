/**
 * Trial export: the rows the page shows, plus the account form's email and
 * phone numbers (from the Onboarding 2 deal) and any WhatConverts leads for
 * those phone numbers or that email.
 */
import { hs, sleep } from "./hubspot";
import { whatConvertsConfigured, phonesIn, findLeads, pool, type WcLead } from "./whatconverts";

/** Account-form fields on the Onboarding 2 deal. */
export const FORM_EMAIL = "email";
export const FORM_PHONES: Record<string, string> = {
  main_business_phone: "Main business phone",
  phone_number: "Phone number",
  sms_capable_phone: "SMS capable phone",
  phone___s__forwarding_to_service: "Phone(s) forwarding to service",
  phone_number_to_collect_credit_card: "Phone to collect credit card",
};

/** Whole-export cap on WhatConverts lookups (its limit is 10,000 a day). */
export const WC_MAX_TRIALS = 1000;

export interface ExportRow { id: string; createdAt: string; [col: string]: string }

const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Guard against spreadsheet formula injection, then quote.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export async function buildExport(rows: ExportRow[], withWc: boolean): Promise<{ csv: string; note: string }> {
  // Account form fields.
  const props = new Map<string, Record<string, string | null>>();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 100) {
    const res = await hs<any>("/crm/v3/objects/deals/batch/read", {
      inputs: ids.slice(i, i + 100).map((id) => ({ id })),
      properties: [FORM_EMAIL, ...Object.keys(FORM_PHONES)],
    });
    for (const d of res.results ?? []) props.set(String(d.id), d.properties ?? {});
    await sleep(120);
  }

  // WhatConverts: one lookup per distinct phone and email, dated to the trial.
  const wc = new Map<string, WcLead[]>();
  let note = "";
  const doWc = withWc && whatConvertsConfigured();
  if (withWc && !whatConvertsConfigured()) note = "WhatConverts not searched: WHATCONVERTS_API_TOKEN / WHATCONVERTS_API_SECRET are not set.";
  else if (doWc && rows.length > WC_MAX_TRIALS) note = `WhatConverts searched for the newest ${WC_MAX_TRIALS} trials only (daily API limit).`;
  const wcRows = doWc ? [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, WC_MAX_TRIALS) : [];
  const lookups = new Map<string, { by: { phone: string } | { email: string }; endMs: number }>();
  for (const r of wcRows) {
    const p = props.get(r.id) ?? {};
    const endMs = new Date(r.createdAt).getTime() + 7 * 86_400_000;
    for (const f of Object.keys(FORM_PHONES)) for (const ph of phonesIn(p[f])) lookups.set(`p:${ph}:${r.id}`, { by: { phone: ph }, endMs });
    const email = (p[FORM_EMAIL] ?? "").trim().toLowerCase();
    if (email.includes("@")) lookups.set(`e:${email}:${r.id}`, { by: { email }, endMs });
  }
  const keys = [...lookups.keys()];
  const errors: string[] = [];
  await pool(keys, 8, async (k) => {
    try { wc.set(k, await findLeads(lookups.get(k)!.by, lookups.get(k)!.endMs)); }
    catch (e: any) { if (errors.length < 3) errors.push(e.message); }
  });
  if (errors.length) note = [note, `Some WhatConverts lookups failed: ${errors[0]}`].filter(Boolean).join(" ");

  const extra = ["Deal ID", "Form email", ...Object.values(FORM_PHONES), ...(doWc ? ["WhatConverts leads", "WC matched on", "WC first lead", "WC lead type", "WC source / medium", "WC campaign", "WC lead IDs"] : [])];
  const base = Object.keys(rows[0] ?? {}).filter((c) => c !== "id" && c !== "createdAt");
  const lines = [["Trial created", ...base, ...extra].map(csvCell).join(",")];
  for (const r of rows) {
    const p = props.get(r.id) ?? {};
    const cells: unknown[] = [r.createdAt.slice(0, 10), ...base.map((c) => r[c]), r.id, p[FORM_EMAIL] ?? "", ...Object.keys(FORM_PHONES).map((f) => phonesIn(p[f]).join(" ") || (p[f] ?? ""))];
    if (doWc) {
      const hits: { lead: WcLead; on: string }[] = [];
      for (const [k, leads] of wc) {
        if (!k.endsWith(`:${r.id}`)) continue;
        const on = k.split(":")[1];
        for (const lead of leads) hits.push({ lead, on });
      }
      const uniq = [...new Map(hits.map((h) => [h.lead.id, h])).values()].sort((a, b) => a.lead.at.localeCompare(b.lead.at));
      const first = uniq[0];
      cells.push(
        wcRows.some((x) => x.id === r.id) ? uniq.length : "not searched",
        [...new Set(uniq.map((h) => h.on))].join(" "),
        first?.lead.at.slice(0, 10) ?? "", first?.lead.type ?? "",
        first ? [first.lead.source, first.lead.medium].filter(Boolean).join(" / ") : "", first?.lead.campaign ?? "",
        uniq.map((h) => h.lead.id).join(" "),
      );
    }
    lines.push(cells.map(csvCell).join(","));
  }
  return { csv: lines.join("\r\n"), note };
}
