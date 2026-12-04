import type { Metadata } from "next";
import { LoginForm } from "./login-form";
import { safeNextPath } from "@/lib/site";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage(props: PageProps<"/login">) {
  const params = await props.searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : "/");
  const error = typeof params.error === "string" ? params.error : null;
  const googleEnabled = process.env.NEXT_PUBLIC_GOOGLE_LOGIN !== "off";

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">Video Feed</h1>
          <p className="mt-1 text-sm text-muted">Sign in to see your collections.</p>
        </div>
        <LoginForm next={next} initialError={error} googleEnabled={googleEnabled} />
      </div>
    </main>
  );
}
