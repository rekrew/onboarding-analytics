import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TABS } from "@/lib/tabs";
import { addAllowlistEntry, grantAllCompanyUsers, removeAllowlistEntry, updateAccess } from "./actions";

const btn = { background: "var(--al-navy)", color: "#fff", border: 0, borderRadius: 6, padding: "7px 12px", font: "600 13px var(--font-sans)", cursor: "pointer" } as const;

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  const me = await getCurrentUser();
  if (!me?.isAdmin) redirect("/");
  const { error, done } = await searchParams;

  const supabase = await createClient();
  const [{ data: users }, { data: allowlist }] = await Promise.all([
    supabase.from("profiles").select("id, email, full_name, is_admin, allowed_tabs, created_at").order("created_at"),
    supabase.from("signup_allowlist").select("entry").order("entry"),
  ]);
  const ours = new Set(TABS.map((t) => t.id));
  const company = (users ?? []).filter((u) => u.email?.toLowerCase().endsWith("@answeringlegal.com"));
  const companyWithout = company.filter((u) => !u.is_admin && !TABS.every((t) => (u.allowed_tabs ?? []).includes(t.id))).length;

  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "40px 16px", font: "400 14px/1.5 var(--font-sans)", color: "#0f172a" }}>
      <Link href="/" style={{ color: "#64748b", textDecoration: "none", font: "500 13px var(--font-sans)" }}>← Dashboard</Link>
      <h1 style={{ font: "700 22px/1.2 var(--font-sans)", margin: "12px 0 4px" }}>Users</h1>
      <p style={{ color: "#64748b", margin: "0 0 24px" }}>
        People appear here after their first Google sign-in, with no tabs. Tick the onboarding tabs each person
        should see. Users, admins and approved sign-ins are shared with the marketing dashboard; saving here only
        changes this dashboard&apos;s tabs, but <b>Admin</b> applies to both.
      </p>

      {error && <p style={{ color: "#dc2626", fontSize: 13, margin: "0 0 16px" }}>{error}</p>}
      {done && <p style={{ color: "#047857", fontSize: 13, margin: "0 0 16px" }}>{done}</p>}

      <section style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "14px 16px", marginBottom: 20, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <div style={{ flex: "1 1 400px" }}>
          <h2 style={{ font: "700 15px/1.3 var(--font-sans)", margin: "0 0 4px" }}>Everyone at answeringlegal.com</h2>
          <p style={{ color: "#64748b", fontSize: 13, margin: 0 }}>
            {company.length} answeringlegal.com users have signed in; {companyWithout} don&apos;t have every onboarding tab yet.
            This gives all of them every tab here (their marketing-dashboard tabs aren&apos;t touched). People who sign in
            later start with none, so run it again or tick their tabs below.
          </p>
        </div>
        <form action={grantAllCompanyUsers}>
          <button type="submit" style={btn} disabled={!companyWithout}>Give all of them access</button>
        </form>
      </section>

      <section style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "14px 16px", marginBottom: 28 }}>
        <h2 style={{ font: "700 15px/1.3 var(--font-sans)", margin: "0 0 4px" }}>Approved sign-ins</h2>
        <p style={{ color: "#64748b", fontSize: 13, margin: "0 0 12px" }}>
          Who can create an account with Google. <strong>answeringlegal.com</strong> is always allowed. Add a
          whole domain (ringsavvy.com) or one person&apos;s email (someone@gmail.com). Removing an entry stops
          new sign-ups only; to cut off someone who already has an account, untick their tabs.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          {(allowlist ?? []).map(({ entry }) => (
            <form key={entry} action={removeAllowlistEntry.bind(null, entry)} style={{ display: "flex", alignItems: "center", gap: 6, background: "#f1f5f9", borderRadius: 999, padding: "4px 6px 4px 12px", fontSize: 13 }}>
              {entry}
              <button type="submit" aria-label={`Remove ${entry}`} title="Remove" style={{ background: "none", border: 0, cursor: "pointer", color: "#64748b", fontSize: 15, lineHeight: 1, padding: "0 4px" }}>×</button>
            </form>
          ))}
          {!allowlist?.length && <span style={{ color: "#94a3b8", fontSize: 13 }}>Nothing added yet.</span>}
        </div>
        <form action={addAllowlistEntry} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <input name="entry" placeholder="ringsavvy.com or someone@gmail.com" required
            style={{ flex: "1 1 260px", padding: "7px 10px", borderRadius: 6, border: "1px solid #cbd5e1", font: "inherit" }} />
          <button type="submit" style={btn}>Approve</button>
        </form>
      </section>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {(users ?? []).map((u) => (
          <form key={u.id} action={updateAccess.bind(null, u.id)}
            style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>{u.full_name ?? u.email}</div>
                <div style={{ color: "#64748b", fontSize: 12.5 }}>
                  {u.email}
                  {!u.is_admin && !(u.allowed_tabs ?? []).some((id: string) => ours.has(id)) && <span style={{ color: "#B45309" }}> · no onboarding tabs</span>}
                </div>
              </div>
              {u.id === me.id ? (
                <span style={{ color: "#64748b", fontSize: 13 }}>Admin (you)</span>
              ) : (
                <>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600 }} title="Admin on both dashboards">
                    <input type="checkbox" name="is_admin" defaultChecked={u.is_admin} /> Admin
                  </label>
                  <button type="submit" style={btn}>Save</button>
                </>
              )}
            </div>
            {u.id !== me.id && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: "6px 16px" }}>
                {TABS.map((t) => (
                  <label key={t.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                    <input type="checkbox" name="tabs" value={t.id} defaultChecked={(u.allowed_tabs ?? []).includes(t.id)} />
                    {t.label}
                  </label>
                ))}
              </div>
            )}
          </form>
        ))}
      </div>
    </main>
  );
}
