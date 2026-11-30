"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

function LoginInner() {
  const params = useSearchParams();
  const [error, setError] = useState(params.get("error") ?? "");
  const [loading, setLoading] = useState(false);

  async function signIn() {
    setLoading(true);
    setError("");
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/supabase/callback`,
        // Who may sign in is decided by the database trigger (the approved
        // list on /admin/users), not here.
        queryParams: { prompt: "select_account" },
      },
    });
    if (error) {
      setError(error.message);
      setLoading(false);
    }
  }

  return (
    <div style={{
      minHeight: "100vh",
      background: "var(--al-navy)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    }}>
      <div style={{
        background: "#fff",
        borderRadius: 16,
        padding: "48px 40px",
        width: "100%",
        maxWidth: 380,
        boxShadow: "0 24px 64px rgba(0,0,0,0.18)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 24,
      }}>
        <img src="/al-emblem.png" alt="Answering Legal" style={{ width: 56, height: 56, borderRadius: "50%" }} />

        <div style={{ textAlign: "center" }}>
          <div style={{ font: "700 20px/1.2 var(--font-sans)", color: "#0f172a", letterSpacing: "-0.01em" }}>
            Onboarding Dashboard
          </div>
          <div style={{ font: "400 13px/1.5 var(--font-sans)", color: "#64748b", marginTop: 6 }}>
            Sign in with your Google account
          </div>
        </div>

        <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
          {error && (
            <div style={{ font: "500 13px var(--font-sans)", color: "#ef4444", textAlign: "center" }}>{error}</div>
          )}

          <button
            onClick={signIn}
            disabled={loading}
            style={{
              background: "var(--al-navy)",
              color: "#fff",
              border: 0,
              borderRadius: 8,
              padding: "12px",
              font: "600 14px var(--font-sans)",
              cursor: loading ? "not-allowed" : "pointer",
              opacity: loading ? 0.6 : 1,
              transition: "opacity 120ms",
            }}
          >
            {loading ? "Redirecting…" : "Sign in with Google"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}
