import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Collection, Database, FeedVideo, Tag } from "@/types/database";

export type Db = SupabaseClient<Database>;

export type FeedFilters = {
  collectionId: string | null;
  tagId: string | null;
  q: string | null;
};

export const FEED_PAGE_SIZE = 48;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

// Reads ?collection=&tag=&q= from a page's searchParams.
export function filtersFromSearchParams(params: Record<string, string | string[] | undefined>): FeedFilters {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  const collection = one(params.collection);
  const tag = one(params.tag);
  const q = one(params.q)?.trim() || null;
  return {
    collectionId: isUuid(collection) ? collection : null,
    tagId: isUuid(tag) ? tag : null,
    q: q ? q.slice(0, 100) : null,
  };
}

export async function getCollections(db: Db): Promise<Collection[]> {
  const { data, error } = await db.from("collections").select("*").order("name", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function getTags(db: Db): Promise<Tag[]> {
  const { data, error } = await db.from("tags").select("*").order("name", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

// How many videos each collection / tag holds. Small lists, counted in memory.
export async function getCounts(db: Db): Promise<{ collections: Record<string, number>; tags: Record<string, number> }> {
  const [cv, vt] = await Promise.all([
    db.from("collection_videos").select("collection_id"),
    db.from("video_tags").select("tag_id"),
  ]);
  if (cv.error) throw cv.error;
  if (vt.error) throw vt.error;
  const collections: Record<string, number> = {};
  const tags: Record<string, number> = {};
  for (const row of cv.data ?? []) collections[row.collection_id] = (collections[row.collection_id] ?? 0) + 1;
  for (const row of vt.data ?? []) tags[row.tag_id] = (tags[row.tag_id] ?? 0) + 1;
  return { collections, tags };
}

// Escape the characters that mean something to ILIKE.
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

export async function getFeedPage(
  db: Db,
  filters: FeedFilters,
  offset = 0,
  limit = FEED_PAGE_SIZE,
): Promise<{ videos: FeedVideo[]; hasMore: boolean }> {
  let query = db
    .from("video_feed")
    .select("*")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit); // one extra row tells us whether there is another page

  if (filters.collectionId) query = query.contains("collection_ids", [filters.collectionId]);
  if (filters.tagId) query = query.contains("tag_ids", [filters.tagId]);
  if (filters.q) query = query.ilike("title", likePattern(filters.q));

  const { data, error } = await query;
  if (error) throw error;
  const rows = data ?? [];
  return { videos: rows.slice(0, limit), hasMore: rows.length > limit };
}

export async function getVideoCount(db: Db): Promise<number> {
  const { count, error } = await db.from("videos").select("id", { count: "exact", head: true });
  if (error) throw error;
  return count ?? 0;
}
