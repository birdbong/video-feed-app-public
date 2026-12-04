import { handleAuthCallback } from "@/lib/supabase/auth-callback";

// Google OAuth and default-template magic links land here.
export async function GET(request: Request) {
  return handleAuthCallback(request);
}
