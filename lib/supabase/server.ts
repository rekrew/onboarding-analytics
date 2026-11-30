import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// One client per request: the library only attaches its no-cache headers on
// a client's first cookie write, so reusing one would leak sessions via CDN.
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          // Server Components can't set cookies; the proxy refreshes the
          // session on every request, so skipping the write here is safe.
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {}
        },
      },
    },
  );
}
