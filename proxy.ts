import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC_PATHS = ["/login", "/auth/supabase/callback"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Refreshes the Supabase session cookie on every request and requires a
  // signed-in user. Which tabs they see is decided in lib/auth.ts.
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );
  const { data: { user } } = await supabase.auth.getUser();

  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    return response;
  }

  if (!user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = "";
    return NextResponse.redirect(loginUrl);
  }

  // Debug endpoints dump raw CRM schema and account-level records. They are
  // development probes, so keep them unreachable unless explicitly enabled —
  // checked here rather than per-route so a new debug route can't miss it.
  if (pathname.startsWith("/api/debug-") && process.env.ENABLE_DEBUG_ROUTES !== "true") {
    return new NextResponse("Not Found", { status: 404 });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\.png|.*\.jpg|.*\.svg|.*\.ico).*)"],
};
