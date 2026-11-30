import { redirect } from "next/navigation";
import Dashboard from "@/components/Dashboard";
import { getCurrentUser, visibleTabs } from "@/lib/auth";

export default async function Page() {
  // The proxy already sent signed-out visitors to /login, so reaching here
  // without a user means the auth account has no profiles row. Say so,
  // rather than bouncing back to a login that will succeed and loop.
  const user = await getCurrentUser();
  if (!user) redirect("/login?error=" + encodeURIComponent("Signed in, but your account has no profile. Ask an admin to add you."));

  return <Dashboard tabs={visibleTabs(user)} email={user.email} isAdmin={user.isAdmin} />;
}
