import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/supabase/server";
import { FetchBlockedError, InvalidUrlError, resolveVideoUrl } from "@/lib/metadata/resolve";

export const runtime = "nodejs";
export const maxDuration = 30;

// POST { url } -> ResolvedVideo
// Fetches metadata server-side so browser CORS rules and tracking never get involved.
export async function POST(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  let url = "";
  try {
    const body = (await request.json()) as { url?: unknown };
    url = typeof body.url === "string" ? body.url : "";
  } catch {
    return NextResponse.json({ error: "Send JSON like { \"url\": \"https://...\" }" }, { status: 400 });
  }

  try {
    const resolved = await resolveVideoUrl(url);
    return NextResponse.json(resolved);
  } catch (err) {
    if (err instanceof InvalidUrlError || err instanceof FetchBlockedError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("resolve failed", err);
    return NextResponse.json({ error: "Could not read that link. Try again in a moment." }, { status: 502 });
  }
}
