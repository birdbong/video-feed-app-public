import { handleAuthCallback } from "@/lib/supabase/auth-callback";

// Magic links using the token_hash email template land here.
export async function GET(request: Request) {
  return handleAuthCallback(request);
}
