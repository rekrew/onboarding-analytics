// Every dashboard tab. Ids share the profiles.allowed_tabs column with the
// marketing dashboard (same Supabase project), so keep them distinct from its
// ids and don't rename one: that revokes it for everyone who had it.
export type Tab = { id: string; label: string; icon?: string; badge?: string };

export const TABS: Tab[] = [
  { id: "onboarding-trials", label: "Onboarding Trials" },
  { id: "trial-attribution", label: "Trial Attribution" },
  { id: "salesmen",          label: "Salesmen Performance" },
  { id: "sales-timeline",    label: "Sales Timeline" },
  { id: "closed-vs-opened",  label: "Closed vs Opened" },
  { id: "returning-customers", label: "Returning Customers" },
  { id: "sales-activity",    label: "Sales Activity" },
  { id: "linking-rules",     label: "Linking Rules" },
];
