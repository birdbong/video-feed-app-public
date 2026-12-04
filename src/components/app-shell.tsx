import Link from "next/link";
import type { ReactNode } from "react";
import { LogOut, Plus } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { NavLinks } from "./nav-links";

export function AppShell({ email, children }: { email: string | null; children: ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-screen-2xl items-center gap-2 px-3 sm:gap-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-accent-fg">
              <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4 fill-current">
                <path d="M8 5.5v13l11-6.5z" />
              </svg>
            </span>
            <span className="hidden sm:inline">Video Feed</span>
          </Link>

          <NavLinks />

          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/add"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-sm font-medium text-accent-fg hover:opacity-90"
            >
              <Plus className="h-4 w-4" aria-hidden />
              <span>Add</span>
            </Link>
            <form action={signOut}>
              <button
                type="submit"
                title={email ? `Sign out (${email})` : "Sign out"}
                aria-label="Sign out"
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-sm text-muted hover:bg-chip hover:text-fg sm:px-3"
              >
                <LogOut className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-screen-2xl flex-1 px-4 py-4 sm:px-6 sm:py-6">{children}</main>
    </div>
  );
}
