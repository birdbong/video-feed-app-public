"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getSiteOrigin, isEmailAllowed, NEXT_PATH_COOKIE, safeNextPath } from "@/lib/site";

// Remember where to go after sign-in without putting it in the redirect URL
// (Supabase only accepts redirect URLs that match its allow list exactly).
async function rememberNextPath(next: string) {
  const store = await cookies();
  store.set(NEXT_PATH_COOKIE, next, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 15,
  });
}

export type MagicLinkState = {
  status: "idle" | "sent" | "error";
  message?: string;
  email?: string;
};

export async function sendMagicLink(
  _prev: MagicLinkState,
  formData: FormData,
): Promise<MagicLinkState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const next = safeNextPath(String(formData.get("next") ?? "/"));

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { status: "error", message: "Enter a valid email address.", email };
  }
  if (!isEmailAllowed(email)) {
    return { status: "error", message: "This app is invite-only right now.", email };
  }

  const supabase = await createClient();
  const origin = await getSiteOrigin();
  await rememberNextPath(next);
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${origin}/auth/callback`,
    },
  });

  if (error) {
    return { status: "error", message: error.message, email };
  }
  return { status: "sent", email };
}

// Sign in with the 6-digit code from the email instead of clicking the link.
// Useful when a mail client pre-opens links and burns the one-time token.
export async function verifyEmailCode(
  _prev: MagicLinkState,
  formData: FormData,
): Promise<MagicLinkState> {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const code = String(formData.get("code") ?? "").replace(/\D/g, "");
  const next = safeNextPath(String(formData.get("next") ?? "/"));

  if (!email || code.length < 6) {
    return { status: "sent", email, message: "Enter the 6-digit code from the email." };
  }
  if (!isEmailAllowed(email)) {
    return { status: "error", message: "This app is invite-only right now.", email };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
  if (error) {
    return { status: "sent", email, message: error.message };
  }
  redirect(next);
}

export async function signInWithGoogle(formData: FormData) {
  const next = safeNextPath(String(formData.get("next") ?? "/"));
  const supabase = await createClient();
  const origin = await getSiteOrigin();
  await rememberNextPath(next);

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback`,
      queryParams: { access_type: "offline", prompt: "select_account" },
    },
  });

  if (error || !data.url) {
    redirect(`/login?error=${encodeURIComponent(error?.message ?? "Google sign-in failed")}`);
  }
  redirect(data.url);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
