"use client";

import { useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import type { Collection, Tag } from "@/types/database";
import type { FeedFilters } from "@/lib/data";
import { Chip, Select } from "@/components/ui";

export function FeedToolbar({
  filters,
  collections,
  tags,
  counts,
}: {
  filters: FeedFilters;
  collections: Collection[];
  tags: Tag[];
  counts: { collections: Record<string, number>; tags: Record<string, number> };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(filters.q ?? "");
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the box in sync when the URL changes from elsewhere (back button, chip
  // links), without clobbering what is being typed right now.
  const [lastSentQ, setLastSentQ] = useState<string | null>(filters.q);
  const [seenQ, setSeenQ] = useState(filters.q);
  if (filters.q !== seenQ) {
    setSeenQ(filters.q);
    if (filters.q !== lastSentQ) {
      setLastSentQ(filters.q);
      setQ(filters.q ?? "");
    }
  }

  const navigate = (next: Partial<FeedFilters>) => {
    const merged: FeedFilters = { ...filters, ...next };
    setLastSentQ(merged.q);
    const params = new URLSearchParams();
    if (merged.collectionId) params.set("collection", merged.collectionId);
    if (merged.tagId) params.set("tag", merged.tagId);
    if (merged.q) params.set("q", merged.q);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const onSearchChange = (value: string) => {
    setQ(value);
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => navigate({ q: value.trim() || null }), 300);
  };

  const hasFilter = !!(filters.collectionId || filters.tagId || filters.q);

  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[12rem] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            value={q}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search titles"
            aria-label="Search titles"
            className="h-10 w-full rounded-full border border-line bg-card pl-9 pr-3 text-sm outline-none placeholder:text-muted focus:border-fg/40"
          />
        </label>

        <Select
          value={filters.tagId ?? ""}
          onChange={(e) => navigate({ tagId: e.target.value || null })}
          aria-label="Filter by tag"
          className="h-10 rounded-full"
        >
          <option value="">All tags</option>
          {tags.map((t) => (
            <option key={t.id} value={t.id}>
              #{t.name} ({counts.tags[t.id] ?? 0})
            </option>
          ))}
        </Select>

        {hasFilter ? (
          <button
            type="button"
            onClick={() => {
              if (debounce.current) clearTimeout(debounce.current);
              setQ("");
              setLastSentQ(null);
              router.replace(pathname, { scroll: false });
            }}
            className="inline-flex h-10 items-center gap-1 rounded-full px-3 text-sm text-muted hover:bg-chip hover:text-fg"
          >
            <X className="h-4 w-4" aria-hidden />
            Clear
          </button>
        ) : null}
      </div>

      {collections.length ? (
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
          <Chip active={!filters.collectionId} onClick={() => navigate({ collectionId: null })}>
            All
          </Chip>
          {collections.map((c) => (
            <Chip
              key={c.id}
              active={filters.collectionId === c.id}
              onClick={() => navigate({ collectionId: filters.collectionId === c.id ? null : c.id })}
            >
              {c.name}
              <span className="ml-1.5 text-xs opacity-60">{counts.collections[c.id] ?? 0}</span>
            </Chip>
          ))}
        </div>
      ) : null}
    </div>
  );
}
