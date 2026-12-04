"use client";

import Link from "next/link";
import { useCallback, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteVideo, loadMoreVideos, refreshVideo, removeVideoFromCollection } from "@/app/(app)/actions";
import type { FeedFilters } from "@/lib/data";
import type { Collection, FeedVideo, Tag } from "@/types/database";
import { Button, Notice, Spinner } from "@/components/ui";
import { EditVideoDialog } from "@/components/video/edit-video-dialog";
import { VideoCard } from "./video-card";

export function Feed({
  initialVideos,
  initialHasMore,
  filters,
  collections,
  tags,
  totalVideos,
}: {
  initialVideos: FeedVideo[];
  initialHasMore: boolean;
  filters: FeedFilters;
  collections: Collection[];
  tags: Tag[];
  totalVideos: number;
}) {
  const router = useRouter();
  const [videos, setVideos] = useState(initialVideos);
  const [hasMore, setHasMore] = useState(initialHasMore);
  // When the server sends fresh data (after a save, delete, or filter change),
  // take it over the local copy.
  const [seenInitial, setSeenInitial] = useState(initialVideos);
  if (initialVideos !== seenInitial) {
    setSeenInitial(initialVideos);
    setVideos(initialVideos);
    setHasMore(initialHasMore);
  }
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editing, setEditing] = useState<FeedVideo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [loadingMore, startLoadMore] = useTransition();

  const currentCollection = filters.collectionId ? collections.find((c) => c.id === filters.collectionId) : null;
  const hasFilter = !!(filters.collectionId || filters.tagId || filters.q);

  const loadMore = () =>
    startLoadMore(async () => {
      const result = await loadMoreVideos(filters, videos.length);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setVideos((prev) => {
        const seen = new Set(prev.map((v) => v.id));
        return [...prev, ...result.data.videos.filter((v) => !seen.has(v.id))];
      });
      setHasMore(result.data.hasMore);
    });

  const handleDelete = async (video: FeedVideo) => {
    setVideos((prev) => prev.filter((v) => v.id !== video.id));
    if (activeId === video.id) setActiveId(null);
    const result = await deleteVideo(video.id);
    if (!result.ok) {
      setError(result.error);
      router.refresh();
    }
  };

  const handleRemoveFromCollection = async (video: FeedVideo) => {
    if (!filters.collectionId) return;
    setVideos((prev) => prev.filter((v) => v.id !== video.id));
    const result = await removeVideoFromCollection(video.id, filters.collectionId);
    if (!result.ok) {
      setError(result.error);
      router.refresh();
    }
  };

  const handleRefresh = async (video: FeedVideo) => {
    if (refreshingId) return;
    setError(null);
    setNotice(null);
    setRefreshingId(video.id);
    if (activeId === video.id) setActiveId(null);
    const result = await refreshVideo(video.id);
    setRefreshingId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const { found, ...fields } = result.data;
    setVideos((prev) => prev.map((v) => (v.id === video.id ? { ...v, ...fields } : v)));
    const name = fields.title ?? video.title ?? "this video";
    if (found && !video.embeddable) setNotice(`Found a player for "${name}". It plays inline now. Title and thumbnail were refreshed too; use Edit to change them.`);
    else if (found) setNotice(`Refreshed "${name}".`);
    else setNotice("Still no inline player for that link. The card keeps opening it on the site.");
  };

  const closeEditor = useCallback(() => setEditing(null), []);

  if (videos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line px-6 py-16 text-center">
        {totalVideos === 0 ? (
          <>
            <p className="text-base font-medium">Nothing here yet</p>
            <p className="max-w-sm text-sm text-muted">
              Paste a link from YouTube, Vimeo, TikTok or most other video sites and it shows up here.
            </p>
            <Link
              href="/add"
              className="mt-2 inline-flex h-10 items-center rounded-full bg-accent px-4 text-sm font-medium text-accent-fg"
            >
              Add your first video
            </Link>
          </>
        ) : (
          <>
            <p className="text-base font-medium">No videos match</p>
            <p className="text-sm text-muted">Try another collection, tag, or search.</p>
            {hasFilter ? (
              <Link href="/" className="text-sm underline underline-offset-4">
                Show everything
              </Link>
            ) : null}
          </>
        )}
      </div>
    );
  }

  return (
    <>
      {error ? (
        <div className="mb-4">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}
      {notice ? (
        <div className="mb-4">
          <Notice tone="success">{notice}</Notice>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-x-4 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {videos.map((video) => (
          <VideoCard
            key={video.id}
            video={video}
            collections={collections}
            tags={tags}
            active={activeId === video.id}
            onActivate={() => setActiveId(video.id)}
            onDeactivate={() => setActiveId(null)}
            onEdit={() => setEditing(video)}
            onDelete={() => handleDelete(video)}
            onRefresh={() => handleRefresh(video)}
            refreshing={refreshingId === video.id}
            onRemoveFromCollection={currentCollection ? () => handleRemoveFromCollection(video) : undefined}
            currentCollectionName={currentCollection?.name ?? null}
          />
        ))}
      </div>

      {hasMore ? (
        <div className="mt-8 flex justify-center">
          <Button variant="secondary" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? <Spinner /> : null}
            Load more
          </Button>
        </div>
      ) : null}

      {editing ? (
        <EditVideoDialog
          video={editing}
          collections={collections}
          tags={tags}
          onClose={closeEditor}
          onSaved={(updated) => {
            setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}
