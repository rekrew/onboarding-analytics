import { createClient } from "@/lib/supabase/server";
import { TABS } from "@/lib/tabs";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string | null;
  isAdmin: boolean;
  allowedTabs: string[];
};

// Reads the signed-in user and their tab access. The proxy only checks that
// someone is signed in; per-tab access is decided here.
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("email, full_name, is_admin, allowed_tabs")
    .eq("id", user.id)
    .single();
  if (!profile) return null;

  return {
    id: user.id,
    email: profile.email,
    fullName: profile.full_name,
    isAdmin: profile.is_admin,
    allowedTabs: profile.allowed_tabs,
  };
}

export function canSeeTab(user: CurrentUser, tabId: string) {
  return user.isAdmin || user.allowedTabs.includes(tabId);
}

// For API routes and server actions behind a tab: hiding the tab in the menu
// doesn't stop anyone signed in from calling its endpoint directly.
export async function userWithTab(tabId: string): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  return user && canSeeTab(user, tabId) ? user : null;
}

export function visibleTabs(user: CurrentUser) {
  return TABS.filter((t) => canSeeTab(user, t.id));
}
