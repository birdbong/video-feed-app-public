import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isEmailAllowed, NEXT_PATH_COOKIE, requestOrigin, safeNextPath } from "@/lib/site";

// Finishes a sign-in. Handles both shapes Supabase can send back:
//   ?code=...                       Google OAuth, and magic links using the default
//                                   {{ .ConfirmationURL }} email template (PKCE flow,
//                                   must be opened in the browser that asked for it)
//   ?token_hash=...&type=email      magic links using the token_hash email template
//                                   (works from any device, see SETUP.md)
export async function handleAuthCallback(request: Request): Promise<NextResponse> {
  const { searchParams } = new URL(request.url);
  const origin = requestOrigin(request);
  const cookieStore = await cookies();
  const next = safeNextPath(searchParams.get("next") ?? cookieStore.get(NEXT_PATH_COOKIE)?.value);
  if (cookieStore.get(NEXT_PATH_COOKIE)) cookieStore.delete(NEXT_PATH_COOKIE);
  const fail = (message: string) =>
    NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(message)}`);

  const providerError = searchParams.get("error_description") ?? searchParams.get("error");
  if (providerError) return fail(providerError);

  const supabase = await createClient();
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  let email: string | null | undefined;
  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return fail(error.message);
    email = data.user?.email;
  } else if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) return fail(error.message);
    email = data.user?.email;
  } else {
    return fail("Sign-in link is invalid or expired. Request a new one.");
  }

  if (!isEmailAllowed(email)) {
    await supabase.auth.signOut();
    return fail("This app is invite-only right now.");
  }

  return NextResponse.redirect(`${origin}${next}`);
}
