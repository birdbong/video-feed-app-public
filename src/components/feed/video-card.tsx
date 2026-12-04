"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, MoreVertical, Pencil, Play, RefreshCw, Trash2, X } from "lucide-react";
import { Player } from "./player";
import { cn, formatDuration, providerLabel, timeAgo } from "@/lib/utils";
import { isVerticalProvider } from "@/lib/metadata/providers";
import type { Collection, FeedVideo, Tag } from "@/types/database";

export type VideoCardProps = {
  video: FeedVideo;
  collections: Collection[];
  tags: Tag[];
  active: boolean;
  onActivate: () => void;
  onDeactivate: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRefresh: () => void;
  refreshing?: boolean;
  onRemoveFromCollection?: () => void;
  currentCollectionName?: string | null;
};

export function VideoCard({
  video,
  collections,
  tags,
  active,
  onActivate,
  onDeactivate,
  onEdit,
  onDelete,
  onRefresh,
  refreshing = false,
  onRemoveFromCollection,
  currentCollectionName,
}: VideoCardProps) {
  const [thumbBroken, setThumbBroken] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const vertical = isVerticalProvider(video.provider);
  const duration = formatDuration(video.duration_seconds);
  const label = providerLabel(video.provider, video.url);
  const videoCollections = collections.filter((c) => video.collection_ids.includes(c.id));
  const videoTags = tags.filter((t) => video.tag_ids.includes(t.id));
  const title = video.title || label;

  const thumbnail =
    video.thumbnail_url && !thumbBroken ? (
      // Thumbnails come from any host, so a plain <img> is the right tool here.
      <img
        src={video.thumbnail_url}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setThumbBroken(true)}
        className="h-full w-full object-cover transition group-hover:scale-[1.02]"
      />
    ) : (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-chip text-muted">
        <Play className="h-8 w-8 opacity-40" aria-hidden />
        <span className="text-xs">{label}</span>
      </div>
    );

  return (
    <article
      className={cn(
        "group flex flex-col gap-2.5",
        active && video.embeddable && !vertical && "sm:col-span-2",
      )}
    >
      <div
        className={cn(
          "relative w-full overflow-hidden rounded-xl bg-black/5 dark:bg-white/5",
          active && vertical ? "aspect-[9/16] max-h-[80vh] mx-auto" : "aspect-video",
        )}
      >
        {active && video.embeddable ? (
          <>
            <Player video={video} />
            <button
              type="button"
              onClick={onDeactivate}
              aria-label="Close player"
              className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
            >
              <X className="h-4 w-4" />
            </button>
          </>
        ) : video.embeddable ? (
          <button type="button" onClick={onActivate} className="absolute inset-0 h-full w-full text-left">
            {thumbnail}
            <span className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
              <span className="rounded-full bg-black/60 p-3 text-white">
                <Play className="h-6 w-6 fill-current" aria-hidden />
              </span>
            </span>
            {duration ? (
              <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-xs font-medium text-white">
                {duration}
              </span>
            ) : null}
          </button>
        ) : (
          <a
            href={video.url}
            target="_blank"
            rel="noopener noreferrer"
            className="absolute inset-0 block h-full w-full"
            title="Opens on the original site"
          >
            {thumbnail}
            <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-xs font-medium text-white">
              <ExternalLink className="h-3 w-3" aria-hidden />
              Opens on site
            </span>
          </a>
        )}
        {refreshing ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40" aria-live="polite">
            <RefreshCw className="h-6 w-6 animate-spin text-white" aria-label="Refreshing player" />
          </div>
        ) : null}
      </div>

      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium leading-snug" title={title}>
            {video.embeddable ? (
              <button
                type="button"
                onClick={active ? onDeactivate : onActivate}
                className="line-clamp-2 w-full text-left"
              >
                {title}
              </button>
            ) : (
              <a href={video.url} target="_blank" rel="noopener noreferrer" className="line-clamp-2">
                {title}
              </a>
            )}
          </h3>
          <p className="mt-0.5 truncate text-xs text-muted">
            {video.author_name ? <>{video.author_name} · </> : null}
            {label} · <span suppressHydrationWarning>{timeAgo(video.created_at)}</span>
          </p>
          {videoCollections.length || videoTags.length ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {videoCollections.map((c) => (
                <Link
                  key={c.id}
                  href={`/?collection=${c.id}`}
                  className="rounded-md bg-chip px-1.5 py-0.5 text-[11px] font-medium hover:bg-card-hover"
                >
                  {c.name}
                </Link>
              ))}
              {videoTags.map((t) => (
                <Link
                  key={t.id}
                  href={`/?tag=${t.id}`}
                  className="rounded-md px-1 py-0.5 text-[11px] text-muted hover:text-fg"
                >
                  #{t.name}
                </Link>
              ))}
            </div>
          ) : null}
        </div>

        <div className="relative shrink-0">
          <button
            type="button"
            aria-label="More actions"
            aria-expanded={menuOpen}
            onClick={() => {
              setMenuOpen((v) => !v);
              setConfirmDelete(false);
            }}
            className="rounded-full p-1.5 text-muted hover:bg-chip hover:text-fg"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
          {menuOpen ? (
            <>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMenuOpen(false)}
                className="fixed inset-0 z-10 cursor-default"
              />
              <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl border border-line bg-card py-1 text-sm shadow-xl">
                <MenuItem
                  icon={<Pencil className="h-4 w-4" />}
                  onClick={() => {
                    setMenuOpen(false);
                    onEdit();
                  }}
                >
                  Edit
                </MenuItem>
                <a
                  href={video.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-3 py-2 hover:bg-chip"
                  onClick={() => setMenuOpen(false)}
                >
                  <ExternalLink className="h-4 w-4" />
                  Open original
                </a>
                <MenuItem
                  icon={<RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />}
                  onClick={() => {
                    setMenuOpen(false);
                    onRefresh();
                  }}
                >
                  {refreshing ? "Refreshing player" : video.embeddable ? "Refresh player" : "Look for a player again"}
                </MenuItem>
                {onRemoveFromCollection && currentCollectionName ? (
                  <MenuItem
                    icon={<X className="h-4 w-4" />}
                    onClick={() => {
                      setMenuOpen(false);
                      onRemoveFromCollection();
                    }}
                  >
                    Remove from {currentCollectionName}
                  </MenuItem>
                ) : null}
                {confirmDelete ? (
                  <MenuItem
                    icon={<Trash2 className="h-4 w-4" />}
                    danger
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(false);
                      onDelete();
                    }}
                  >
                    Really delete?
                  </MenuItem>
                ) : (
                  <MenuItem icon={<Trash2 className="h-4 w-4" />} danger onClick={() => setConfirmDelete(true)}>
                    Delete
                  </MenuItem>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function MenuItem({
  icon,
  danger,
  onClick,
  children,
}: {
  icon: React.ReactNode;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-chip", danger && "text-danger")}
    >
      {icon}
      {children}
    </button>
  );
}
