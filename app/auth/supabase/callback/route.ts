import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Google sign-in lands here. (/auth/callback is the Google Ads OAuth flow.)
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}/`);
  }

  // When the handle_new_user trigger rejects an account that isn't on the
  // approved list, Supabase hides the trigger's message behind a generic
  // "Database error saving new user".
  const raw = searchParams.get("error_description") ?? "Sign-in failed";
  const reason = /database error saving new user|not approved/i.test(raw)
    ? "That account isn't approved to sign in. Ask an admin to add it."
    : raw;
  const loginUrl = new URL("/login", origin);
  loginUrl.searchParams.set("error", reason);
  return NextResponse.redirect(loginUrl);
}
