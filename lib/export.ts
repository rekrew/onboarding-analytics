/**
 * Trial export: the rows the page shows, plus the account form's email and
 * phone numbers (from the Onboarding 2 deal) and any WhatConverts leads for
 * those phone numbers or that email.
 */
import { hs, sleep, getPortalInfo } from "./hubspot";
import { whatConvertsConfigured, phonesIn, allLeads, type WcLead } from "./whatconverts";

/** Account-form fields on the Onboarding 2 deal. */
export const FORM_EMAIL = "email";
export const FORM_PHONES: Record<string, string> = {
  main_business_phone: "Main business phone",
  phone_number: "Phone number",
  sms_capable_phone: "SMS capable phone",
  phone___s__forwarding_to_service: "Phone(s) forwarding to service",
  phone_number_to_collect_credit_card: "Phone to collect credit card",
};

/** WhatConverts is searched for the newest this-many trials (bounds the bulk download). */
export const WC_MAX_TRIALS = 5000;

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

  // WhatConverts: leads matching the form's phones or email, dated to the trial.
  let note = "";
  const doWc = withWc && whatConvertsConfigured();
  if (withWc && !whatConvertsConfigured()) note = "WhatConverts not searched: WHATCONVERTS_API_TOKEN / WHATCONVERTS_API_SECRET are not set.";
  else if (doWc && rows.length > WC_MAX_TRIALS) note = `WhatConverts searched for the newest ${WC_MAX_TRIALS} trials only.`;
  const wcRows = doWc ? [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, WC_MAX_TRIALS) : [];
  // One bulk download covering every trial's window (395 days before it to 7 days after), matched here.
  const DAY = 86_400_000;
  const hitsByTrial = new Map<string, { lead: WcLead; on: string }[]>();
  if (wcRows.length) {
    const times = wcRows.map((r) => new Date(r.createdAt).getTime());
    try {
      const leads = await allLeads(Math.min(...times) - 395 * DAY, Math.min(Date.now(), Math.max(...times) + 7 * DAY));
      const byPhone = new Map<string, typeof leads>(), byEmail = new Map<string, typeof leads>();
      for (const l of leads) {
        for (const ph of l.phones) byPhone.set(ph, [...(byPhone.get(ph) ?? []), l]);
        if (l.email.includes("@")) byEmail.set(l.email, [...(byEmail.get(l.email) ?? []), l]);
      }
      for (const r of wcRows) {
        const p = props.get(r.id) ?? {};
        const t = new Date(r.createdAt).getTime();
        const inWindow = (l: { ms: number }) => l.ms >= t - 395 * DAY && l.ms <= t + 7 * DAY;
        const hits: { lead: WcLead; on: string }[] = [];
        const phones = new Set(Object.keys(FORM_PHONES).flatMap((f) => phonesIn(p[f])));
        for (const ph of phones) for (const l of byPhone.get(ph) ?? []) if (inWindow(l)) hits.push({ lead: l, on: ph });
        const email = (p[FORM_EMAIL] ?? "").trim().toLowerCase();
        if (email.includes("@")) for (const l of byEmail.get(email) ?? []) if (inWindow(l)) hits.push({ lead: l, on: email });
        hitsByTrial.set(r.id, hits);
      }
    } catch (e: any) {
      note = [note, `WhatConverts search failed: ${e.message}`].filter(Boolean).join(" ");
    }
  }

  // HubSpot record links: the trial's, and one after every "… deal ID" column the page sent.
  const portal = await getPortalInfo();
  const dealLink = (id: string | undefined) => (id && /^\d+$/.test(id.trim()) && portal.portalId ? `https://${portal.uiDomain}/contacts/${portal.portalId}/record/0-3/${id.trim()}` : "");
  const isDealIdCol = (c: string) => /deal id$/i.test(c.trim());
  const linkCol = (c: string) => c.trim().replace(/id$/i, "link");

  const extra = ["Deal ID", "Deal link", "Form email", ...Object.values(FORM_PHONES), ...(doWc ? ["WhatConverts leads", "WC matched on", "WC first lead", "WC lead type", "WC source / medium", "WC campaign", "WC lead IDs"] : [])];
  const base = Object.keys(rows[0] ?? {}).filter((c) => c !== "id" && c !== "createdAt");
  const baseHead = base.flatMap((c) => (isDealIdCol(c) ? [c, linkCol(c)] : [c]));
  const lines = [["Trial created", ...baseHead, ...extra].map(csvCell).join(",")];
  for (const r of rows) {
    const p = props.get(r.id) ?? {};
    const baseCells = base.flatMap((c) => (isDealIdCol(c) ? [r[c], dealLink(r[c])] : [r[c]]));
    const cells: unknown[] = [r.createdAt.slice(0, 10), ...baseCells, r.id, dealLink(r.id), p[FORM_EMAIL] ?? "", ...Object.keys(FORM_PHONES).map((f) => phonesIn(p[f]).join(" ") || (p[f] ?? ""))];
    if (doWc) {
      const hits = hitsByTrial.get(r.id) ?? [];
      const uniq = [...new Map(hits.map((h) => [h.lead.id, h])).values()].sort((a, b) => a.lead.at.localeCompare(b.lead.at));
      const first = uniq[0];
      cells.push(
        hitsByTrial.has(r.id) ? uniq.length : "not searched",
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
