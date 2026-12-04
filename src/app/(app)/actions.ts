"use server";

import { revalidatePath } from "next/cache";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import { type Db, type FeedFilters, getFeedPage, isUuid } from "@/lib/data";
import type { EmbedKind } from "@/lib/metadata/providers";
import { resolveVideoUrl } from "@/lib/metadata/resolve";
import type { Database, FeedVideo } from "@/types/database";

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

async function requireUser() {
  const user = await getAuthUser();
  if (!user) throw new Error("Not signed in");
  return user;
}

function cleanName(raw: unknown, max: number): string {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanOptionalText(raw: unknown, max: number): string | null {
  const v = cleanName(raw, max);
  return v ? v : null;
}

function cleanOptionalUrl(raw: unknown): string | null {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function uniqueNames(names: unknown, max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of Array.isArray(names) ? names : []) {
    const name = cleanName(raw, max);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

function refresh() {
  revalidatePath("/", "layout");
}

// Finds or creates tags by name, returning their ids.
async function ensureTags(db: Db, userId: string, names: string[]): Promise<string[]> {
  if (names.length === 0) return [];
  const { data: existing, error } = await db.from("tags").select("id, name");
  if (error) throw error;
  const byName = new Map((existing ?? []).map((t) => [t.name.toLowerCase(), t.id]));
  const ids: string[] = [];
  for (const name of names) {
    const found = byName.get(name.toLowerCase());
    if (found) {
      ids.push(found);
      continue;
    }
    const { data: inserted, error: insertError } = await db
      .from("tags")
      .insert({ name, user_id: userId })
      .select("id")
      .single();
    if (insertError) {
      // Lost a race with another insert of the same name: read it back.
      const { data: again } = await db.from("tags").select("id").ilike("name", name).maybeSingle();
      if (!again) throw insertError;
      ids.push(again.id);
    } else {
      ids.push(inserted.id);
    }
  }
  return ids;
}

// Finds or creates collections by name, returning their ids.
async function ensureCollections(db: Db, userId: string, names: string[]): Promise<string[]> {
  if (names.length === 0) return [];
  const { data: existing, error } = await db.from("collections").select("id, name");
  if (error) throw error;
  const byName = new Map((existing ?? []).map((c) => [c.name.toLowerCase(), c.id]));
  const ids: string[] = [];
  for (const name of names) {
    const found = byName.get(name.toLowerCase());
    if (found) {
      ids.push(found);
      continue;
    }
    const { data: inserted, error: insertError } = await db
      .from("collections")
      .insert({ name, user_id: userId })
      .select("id")
      .single();
    if (insertError) {
      const { data: again } = await db.from("collections").select("id").ilike("name", name).maybeSingle();
      if (!again) throw insertError;
      ids.push(again.id);
    } else {
      ids.push(inserted.id);
    }
  }
  return ids;
}

// Makes the video's collection memberships match `collectionIds` exactly.
async function syncCollections(db: Db, userId: string, videoId: string, collectionIds: string[]) {
  const { data: current, error } = await db.from("collection_videos").select("collection_id").eq("video_id", videoId);
  if (error) throw error;
  const have = new Set((current ?? []).map((r) => r.collection_id));
  const want = new Set(collectionIds);
  const toRemove = [...have].filter((id) => !want.has(id));
  const toAdd = [...want].filter((id) => !have.has(id));
  if (toRemove.length) {
    const { error: e } = await db.from("collection_videos").delete().eq("video_id", videoId).in("collection_id", toRemove);
    if (e) throw e;
  }
  for (const collectionId of toAdd) {
    // One at a time so the position trigger sees the previous row.
    const { error: e } = await db
      .from("collection_videos")
      .insert({ collection_id: collectionId, video_id: videoId, user_id: userId });
    if (e && e.code !== "23505") throw e;
  }
}

async function syncTags(db: Db, userId: string, videoId: string, tagIds: string[]) {
  const { data: current, error } = await db.from("video_tags").select("tag_id").eq("video_id", videoId);
  if (error) throw error;
  const have = new Set((current ?? []).map((r) => r.tag_id));
  const want = new Set(tagIds);
  const toRemove = [...have].filter((id) => !want.has(id));
  const toAdd = [...want].filter((id) => !have.has(id));
  if (toRemove.length) {
    const { error: e } = await db.from("video_tags").delete().eq("video_id", videoId).in("tag_id", toRemove);
    if (e) throw e;
  }
  if (toAdd.length) {
    const { error: e } = await db
      .from("video_tags")
      .insert(toAdd.map((tagId) => ({ tag_id: tagId, video_id: videoId, user_id: userId })));
    if (e && e.code !== "23505") throw e;
  }
}

function message(err: unknown): string {
  if (err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string") {
    return (err as { message: string }).message;
  }
  return "Something went wrong.";
}

// ---------------------------------------------------------------------------
// Videos
// ---------------------------------------------------------------------------

export type SaveVideoInput = {
  url: string;
  canonical_url: string;
  provider: string;
  provider_video_id: string | null;
  title: string | null;
  thumbnail_url: string | null;
  author_name: string | null;
  author_url: string | null;
  duration_seconds: number | null;
  embed_url: string | null;
  embed_html: string | null;
  embed_kind: EmbedKind | null;
  embeddable: boolean;
  site_name: string | null;
  description: string | null;
  notes?: string | null;
  collectionIds: string[];
  newCollectionNames: string[];
  tagNames: string[];
};

export async function saveVideo(
  input: SaveVideoInput,
): Promise<ActionResult<{ videoId: string; existed: boolean }>> {
  try {
    const user = await requireUser();
    const db = await createClient();

    const url = cleanOptionalUrl(input.url);
    const canonical = cleanOptionalUrl(input.canonical_url) ?? url;
    if (!url || !canonical) return { ok: false, error: "That link is not valid." };

    const collectionIds = (Array.isArray(input.collectionIds) ? input.collectionIds : []).filter(isUuid);
    const newIds = await ensureCollections(db, user.id, uniqueNames(input.newCollectionNames, 80));
    const allCollectionIds = [...new Set([...collectionIds, ...newIds])];
    const tagIds = await ensureTags(db, user.id, uniqueNames(input.tagNames, 40));

    // Already saved? Then add it to the chosen collections and tags instead of failing.
    const { data: existing } = await db.from("videos").select("id").eq("canonical_url", canonical).maybeSingle();

    let videoId: string;
    let existed = false;
    if (existing) {
      videoId = existing.id;
      existed = true;
      const { data: currentC } = await db.from("collection_videos").select("collection_id").eq("video_id", videoId);
      const { data: currentT } = await db.from("video_tags").select("tag_id").eq("video_id", videoId);
      await syncCollections(db, user.id, videoId, [
        ...new Set([...(currentC ?? []).map((r) => r.collection_id), ...allCollectionIds]),
      ]);
      await syncTags(db, user.id, videoId, [...new Set([...(currentT ?? []).map((r) => r.tag_id), ...tagIds])]);
    } else {
      const embedKind: EmbedKind | null =
        input.embed_kind === "iframe" || input.embed_kind === "video" || input.embed_kind === "html"
          ? input.embed_kind
          : null;
      const { data: inserted, error } = await db
        .from("videos")
        .insert({
          user_id: user.id,
          url,
          canonical_url: canonical,
          provider: cleanName(input.provider, 40) || "other",
          provider_video_id: cleanOptionalText(input.provider_video_id, 200),
          title: cleanOptionalText(input.title, 300),
          thumbnail_url: cleanOptionalUrl(input.thumbnail_url),
          author_name: cleanOptionalText(input.author_name, 200),
          author_url: cleanOptionalUrl(input.author_url),
          duration_seconds:
            typeof input.duration_seconds === "number" && input.duration_seconds >= 0
              ? Math.round(input.duration_seconds)
              : null,
          embed_url: cleanOptionalUrl(input.embed_url),
          embed_html: typeof input.embed_html === "string" && input.embed_html.trim() ? input.embed_html.slice(0, 20_000) : null,
          embed_kind: embedKind,
          embeddable: !!input.embeddable && (!!input.embed_url || !!input.embed_html),
          site_name: cleanOptionalText(input.site_name, 200),
          description: cleanOptionalText(input.description, 2000),
          notes: cleanOptionalText(input.notes, 2000),
        })
        .select("id")
        .single();
      if (error) throw error;
      videoId = inserted.id;
      await syncCollections(db, user.id, videoId, allCollectionIds);
      await syncTags(db, user.id, videoId, tagIds);
    }

    refresh();
    return { ok: true, data: { videoId, existed } };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

export type UpdateVideoInput = {
  title: string | null;
  thumbnail_url: string | null;
  notes: string | null;
  collectionIds: string[];
  newCollectionNames: string[];
  tagNames: string[];
};

export async function updateVideo(videoId: string, input: UpdateVideoInput): Promise<ActionResult> {
  try {
    if (!isUuid(videoId)) return { ok: false, error: "Unknown video." };
    const user = await requireUser();
    const db = await createClient();

    const { error } = await db
      .from("videos")
      .update({
        title: cleanOptionalText(input.title, 300),
        thumbnail_url: cleanOptionalUrl(input.thumbnail_url),
        notes: cleanOptionalText(input.notes, 2000),
      })
      .eq("id", videoId);
    if (error) throw error;

    const collectionIds = (Array.isArray(input.collectionIds) ? input.collectionIds : []).filter(isUuid);
    const newIds = await ensureCollections(db, user.id, uniqueNames(input.newCollectionNames, 80));
    await syncCollections(db, user.id, videoId, [...new Set([...collectionIds, ...newIds])]);
    const tagIds = await ensureTags(db, user.id, uniqueNames(input.tagNames, 40));
    await syncTags(db, user.id, videoId, tagIds);

    refresh();
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

export type RefreshedVideo = Pick<
  FeedVideo,
  | "provider"
  | "provider_video_id"
  | "title"
  | "thumbnail_url"
  | "author_name"
  | "author_url"
  | "duration_seconds"
  | "embed_url"
  | "embed_html"
  | "embed_kind"
  | "embeddable"
  | "site_name"
  | "description"
> & { found: boolean };

// Runs the link resolver again for a saved video and stores what it finds now.
// Useful after the resolver learns a new trick, or when a site changed. Fields
// the resolver could not find this time keep their current value, so a refresh
// never blanks a card; a hand-edited title can be put back with Edit.
export async function refreshVideo(videoId: string): Promise<ActionResult<RefreshedVideo>> {
  try {
    if (!isUuid(videoId)) return { ok: false, error: "Unknown video." };
    await requireUser();
    const db = await createClient();

    const { data: current, error: readError } = await db
      .from("videos")
      .select(
        "url, canonical_url, provider, title, thumbnail_url, author_name, author_url, duration_seconds, site_name, description, embed_url, embed_kind, embeddable",
      )
      .eq("id", videoId)
      .maybeSingle();
    if (readError) throw readError;
    if (!current) return { ok: false, error: "Unknown video." };

    const resolved = await resolveVideoUrl(current.url);

    // A card the user chose to show as a whole page keeps that unless a real player turned up.
    const keepPageEmbed = !resolved.embeddable && current.embeddable && current.embed_url === current.url;

    // The resolver falls back to the host name for a title and site name; those
    // are not worth overwriting a real value with.
    const host = (() => {
      try {
        return new URL(current.canonical_url).hostname.replace(/^www\./, "");
      } catch {
        return "";
      }
    })();
    const better = (next: string | null, prev: string | null) => (next && next !== host ? next : prev);

    const patch: Database["public"]["Tables"]["videos"]["Update"] = {
      // Same link, but a newly added provider may now recognise it (Aparat).
      provider: cleanName(resolved.provider, 40) || current.provider,
      provider_video_id: cleanOptionalText(resolved.provider_video_id, 200) ?? undefined,
      title: better(cleanOptionalText(resolved.title, 300), current.title),
      thumbnail_url: cleanOptionalUrl(resolved.thumbnail_url) ?? current.thumbnail_url,
      author_name: cleanOptionalText(resolved.author_name, 200) ?? current.author_name,
      author_url: cleanOptionalUrl(resolved.author_url) ?? current.author_url,
      duration_seconds:
        typeof resolved.duration_seconds === "number" ? Math.round(resolved.duration_seconds) : current.duration_seconds,
      site_name: better(cleanOptionalText(resolved.site_name, 200), current.site_name),
      description: cleanOptionalText(resolved.description, 2000) ?? current.description,
      ...(keepPageEmbed
        ? {}
        : {
            embed_url: cleanOptionalUrl(resolved.embed_url),
            embed_html: resolved.embed_html ? resolved.embed_html.slice(0, 20_000) : null,
            embed_kind: resolved.embed_kind,
            embeddable: resolved.embeddable && (!!resolved.embed_url || !!resolved.embed_html),
          }),
    };

    const { data: updated, error } = await db
      .from("videos")
      .update(patch)
      .eq("id", videoId)
      .select(
        "provider, provider_video_id, title, thumbnail_url, author_name, author_url, duration_seconds, embed_url, embed_html, embed_kind, embeddable, site_name, description",
      )
      .single();
    if (error) throw error;

    refresh();
    return { ok: true, data: { ...updated, found: resolved.embeddable } };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

export async function deleteVideo(videoId: string): Promise<ActionResult> {
  try {
    if (!isUuid(videoId)) return { ok: false, error: "Unknown video." };
    await requireUser();
    const db = await createClient();
    const { error } = await db.from("videos").delete().eq("id", videoId);
    if (error) throw error;
    refresh();
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

export async function removeVideoFromCollection(videoId: string, collectionId: string): Promise<ActionResult> {
  try {
    if (!isUuid(videoId) || !isUuid(collectionId)) return { ok: false, error: "Unknown video or collection." };
    await requireUser();
    const db = await createClient();
    const { error } = await db
      .from("collection_videos")
      .delete()
      .eq("video_id", videoId)
      .eq("collection_id", collectionId);
    if (error) throw error;
    refresh();
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

export async function loadMoreVideos(
  filters: FeedFilters,
  offset: number,
): Promise<ActionResult<{ videos: FeedVideo[]; hasMore: boolean }>> {
  try {
    await requireUser();
    const db = await createClient();
    const safeFilters: FeedFilters = {
      collectionId: isUuid(filters?.collectionId) ? filters.collectionId : null,
      tagId: isUuid(filters?.tagId) ? filters.tagId : null,
      q: typeof filters?.q === "string" && filters.q.trim() ? filters.q.trim().slice(0, 100) : null,
    };
    const page = await getFeedPage(db, safeFilters, Math.max(0, Math.floor(Number(offset) || 0)));
    return { ok: true, data: page };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export async function createCollection(formData: FormData): Promise<void> {
  const name = cleanName(formData.get("name"), 80);
  if (!name) return;
  const user = await requireUser();
  const db = await createClient();
  const { error } = await db.from("collections").insert({ name, user_id: user.id });
  if (error && error.code !== "23505") throw error;
  refresh();
}

export async function renameCollection(collectionId: string, name: string): Promise<ActionResult> {
  try {
    if (!isUuid(collectionId)) return { ok: false, error: "Unknown collection." };
    const clean = cleanName(name, 80);
    if (!clean) return { ok: false, error: "Give the collection a name." };
    await requireUser();
    const db = await createClient();
    const { error } = await db.from("collections").update({ name: clean }).eq("id", collectionId);
    if (error) return { ok: false, error: error.code === "23505" ? "You already have a collection with that name." : error.message };
    refresh();
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

export async function deleteCollection(collectionId: string): Promise<ActionResult> {
  try {
    if (!isUuid(collectionId)) return { ok: false, error: "Unknown collection." };
    await requireUser();
    const db = await createClient();
    const { error } = await db.from("collections").delete().eq("id", collectionId);
    if (error) throw error;
    refresh();
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export async function createTag(formData: FormData): Promise<void> {
  const name = cleanName(formData.get("name"), 40);
  if (!name) return;
  const user = await requireUser();
  const db = await createClient();
  const { error } = await db.from("tags").insert({ name, user_id: user.id });
  if (error && error.code !== "23505") throw error;
  refresh();
}

export async function renameTag(tagId: string, name: string): Promise<ActionResult> {
  try {
    if (!isUuid(tagId)) return { ok: false, error: "Unknown tag." };
    const clean = cleanName(name, 40);
    if (!clean) return { ok: false, error: "Give the tag a name." };
    await requireUser();
    const db = await createClient();
    const { error } = await db.from("tags").update({ name: clean }).eq("id", tagId);
    if (error) return { ok: false, error: error.code === "23505" ? "You already have a tag with that name." : error.message };
    refresh();
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}

export async function deleteTag(tagId: string): Promise<ActionResult> {
  try {
    if (!isUuid(tagId)) return { ok: false, error: "Unknown tag." };
    await requireUser();
    const db = await createClient();
    const { error } = await db.from("tags").delete().eq("id", tagId);
    if (error) throw error;
    refresh();
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, error: message(err) };
  }
}
