"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TABS } from "@/lib/tabs";

// profiles is shared with the marketing dashboard (same Supabase project), so
// allowed_tabs holds both dashboards' tab ids. Every write here replaces only
// this dashboard's ids and keeps the rest.
const OUR_TABS = new Set(TABS.map((t) => t.id));
const merge = (current: string[] | null, ours: string[]) => [...(current ?? []).filter((id) => !OUR_TABS.has(id)), ...ours];

function fail(message: string): never {
  redirect("/admin/users?error=" + encodeURIComponent(message));
}

export async function updateAccess(userId: string, formData: FormData) {
  const me = await getCurrentUser();
  if (!me?.isAdmin) throw new Error("Only admins can change access");
  // Stops an admin from removing their own admin and leaving nobody able to fix it.
  if (userId === me.id) throw new Error("You can't change your own access");

  const ours = formData.getAll("tabs").map(String).filter((id) => OUR_TABS.has(id));
  const isAdmin = formData.get("is_admin") === "on";

  // RLS enforces the admin check again at the database.
  const supabase = await createClient();
  const { data: row, error: readError } = await supabase.from("profiles").select("allowed_tabs").eq("id", userId).single();
  if (readError) fail(readError.message);
  const { error } = await supabase
    .from("profiles")
    .update({ allowed_tabs: merge(row?.allowed_tabs, ours), is_admin: isAdmin })
    .eq("id", userId);
  if (error) fail(error.message);

  revalidatePath("/admin/users");
}

/** Every signed-up @answeringlegal.com user gets all of this dashboard's tabs. */
export async function grantAllCompanyUsers() {
  const me = await getCurrentUser();
  if (!me?.isAdmin) throw new Error("Only admins can change access");

  const supabase = await createClient();
  const { data: users, error } = await supabase.from("profiles").select("id, email, allowed_tabs").ilike("email", "%@answeringlegal.com");
  if (error) fail(error.message);
  const all = TABS.map((t) => t.id);
  for (const u of users ?? []) {
    if (all.every((id) => (u.allowed_tabs ?? []).includes(id))) continue;
    const { error: e } = await supabase.from("profiles").update({ allowed_tabs: merge(u.allowed_tabs, all) }).eq("id", u.id);
    if (e) fail(`${u.email}: ${e.message}`);
  }
  revalidatePath("/admin/users");
  redirect("/admin/users?done=" + encodeURIComponent(`Gave ${users?.length ?? 0} answeringlegal.com users every onboarding tab.`));
}

// A bare domain ("ringsavvy.com") or a single address ("someone@gmail.com").
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const EMAIL = /^[^\s@]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export async function addAllowlistEntry(formData: FormData) {
  const me = await getCurrentUser();
  if (!me?.isAdmin) throw new Error("Only admins can approve sign-ins");

  const entry = String(formData.get("entry") ?? "").trim().toLowerCase().replace(/^@/, "");
  if (!DOMAIN.test(entry) && !EMAIL.test(entry)) fail("Enter a domain like ringsavvy.com or an email like someone@gmail.com");
  if (entry === "answeringlegal.com" || entry.endsWith("@answeringlegal.com")) fail("answeringlegal.com is always allowed");
  if (entry === "gmail.com") fail("Approving gmail.com would let anyone with a Gmail sign in. Add their full email instead.");

  const supabase = await createClient();
  const { error } = await supabase.from("signup_allowlist").insert({ entry });
  if (error && error.code !== "23505") fail(error.message); // 23505: already listed

  revalidatePath("/admin/users");
  redirect("/admin/users");
}

export async function removeAllowlistEntry(entry: string) {
  const me = await getCurrentUser();
  if (!me?.isAdmin) throw new Error("Only admins can approve sign-ins");

  const supabase = await createClient();
  const { error } = await supabase.from("signup_allowlist").delete().eq("entry", entry);
  if (error) fail(error.message);

  revalidatePath("/admin/users");
}
