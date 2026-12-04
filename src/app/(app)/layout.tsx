import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { getAuthUser } from "@/lib/supabase/server";

// Everything under (app) needs a signed-in user. The proxy already redirects
// signed-out visitors; this is the belt to its braces.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await getAuthUser();
  if (!user) redirect("/login");
  return <AppShell email={user.email}>{children}</AppShell>;
}
