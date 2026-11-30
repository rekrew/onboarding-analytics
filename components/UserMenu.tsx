// Sidebar footer: who's signed in and sign-out. Users are managed in the
// marketing dashboard's /admin/users (same Supabase project).
export default function UserMenu({ email }: { email: string }) {
  return (
    <div style={{ padding: "12px 20px 0", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ font: "600 11.5px/1.3 var(--font-sans)", color: "#fff", overflow: "hidden", textOverflow: "ellipsis" }}>
        {email}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, font: "600 10px var(--font-sans)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
        <form action="/auth/signout" method="post" style={{ marginLeft: "auto" }}>
          <button type="submit" style={{ background: "none", border: 0, padding: 0, color: "#B8C0D6", font: "inherit", letterSpacing: "inherit", textTransform: "inherit", cursor: "pointer" }}>
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
