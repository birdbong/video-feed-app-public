"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { ExternalLink, Link2 } from "lucide-react";
import { saveVideo } from "@/app/(app)/actions";
import { CollectionPicker, TagInput } from "@/components/pickers";
import { Button, Field, Input, Notice, Spinner } from "@/components/ui";
import type { ResolvedVideo } from "@/lib/metadata/resolve";
import { formatDuration, providerLabel } from "@/lib/utils";
import type { Collection, Tag } from "@/types/database";

type Saved = { videoId: string; existed: boolean; title: string };

export function AddVideoForm({
  collections,
  tags,
  prefillUrl,
  preselectCollectionId,
}: {
  collections: Collection[];
  tags: Tag[];
  prefillUrl: string;
  preselectCollectionId: string | null;
}) {
  const [url, setUrl] = useState(prefillUrl);
  const [resolving, setResolving] = useState(() => !!prefillUrl.trim());
  const [resolved, setResolved] = useState<ResolvedVideo | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [collectionIds, setCollectionIds] = useState<string[]>(preselectCollectionId ? [preselectCollectionId] : []);
  const [newCollectionNames, setNewCollectionNames] = useState<string[]>([]);
  const [tagNames, setTagNames] = useState<string[]>([]);
  // For pages with no player of their own: put the whole page in the card.
  const [embedPage, setEmbedPage] = useState(false);
  const [saving, startSaving] = useTransition();
  const urlInput = useRef<HTMLInputElement>(null);
  const requestId = useRef(0);

  // The network part of resolving. State only changes after the request answers,
  // so this is safe to call from an effect.
  const fetchMetadata = async (id: number, trimmed: string) => {
    try {
      const res = await fetch("/api/resolve", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });
      const body = (await res.json()) as ResolvedVideo | { error: string };
      if (id !== requestId.current) return;
      if (!res.ok || "error" in body) {
        setError("error" in body ? body.error : "Could not read that link.");
        return;
      }
      setResolved(body);
      setTitle(body.title ?? "");
      setEmbedPage(false);
    } catch {
      if (id === requestId.current) setError("Could not reach the server. Check your connection and try again.");
    } finally {
      if (id === requestId.current) setResolving(false);
    }
  };

  const resolve = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const id = ++requestId.current;
    setResolving(true);
    setError(null);
    setSaved(null);
    setResolved(null);
    void fetchMetadata(id, trimmed);
  };

  // Links handed over via /add?url=... resolve on their own.
  useEffect(() => {
    const trimmed = prefillUrl.trim();
    if (!trimmed) return;
    const id = ++requestId.current;
    void fetchMetadata(id, trimmed);
  }, [prefillUrl]);

  const save = () => {
    if (!resolved) return;
    startSaving(async () => {
      setError(null);
      const usePage = embedPage && !resolved.embeddable && resolved.frameable;
      const result = await saveVideo({
        ...resolved,
        ...(usePage ? { embed_url: resolved.url, embed_html: null, embed_kind: "iframe" as const, embeddable: true } : {}),
        title: title.trim() || resolved.title,
        collectionIds,
        newCollectionNames,
        tagNames,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved({ ...result.data, title: title.trim() || resolved.title || resolved.url });
      setResolved(null);
      setUrl("");
      setNewCollectionNames([]);
      urlInput.current?.focus();
    });
  };

  return (
    <div className="space-y-5">
      {saved ? (
        <Notice tone="success">
          <p>
            {saved.existed ? "Already in your library, so it was added to the chosen collections and tags: " : "Saved: "}
            <span className="font-medium">{saved.title}</span>
          </p>
          <p className="mt-1">
            <Link href="/" className="underline underline-offset-4">
              View feed
            </Link>
            <span className="text-muted"> or paste another link below.</span>
          </p>
        </Notice>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          resolve(url);
        }}
        className="flex gap-2"
      >
        <label className="relative flex-1">
          <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input
            ref={urlInput}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (pasted.trim()) {
                e.preventDefault();
                setUrl(pasted.trim());
                resolve(pasted);
              }
            }}
            placeholder="Paste a video link"
            aria-label="Video link"
            inputMode="url"
            autoComplete="off"
            autoFocus
            className="pl-9"
          />
        </label>
        <Button type="submit" disabled={resolving || !url.trim()}>
          {resolving ? <Spinner /> : null}
          {resolving ? "Reading" : "Fetch"}
        </Button>
      </form>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {resolved ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          className="space-y-5 rounded-2xl border border-line bg-card p-4 sm:p-5"
        >
          <div className="flex gap-4">
            <div className="relative w-40 shrink-0 overflow-hidden rounded-lg bg-chip sm:w-48">
              <div className="aspect-video">
                {resolved.thumbnail_url ? (
                  <img
                    src={resolved.thumbnail_url}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted">No thumbnail</div>
                )}
              </div>
              {formatDuration(resolved.duration_seconds) ? (
                <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[11px] font-medium text-white">
                  {formatDuration(resolved.duration_seconds)}
                </span>
              ) : null}
            </div>
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{providerLabel(resolved.provider, resolved.url)}</p>
              {resolved.author_name ? <p className="text-muted">{resolved.author_name}</p> : null}
              <p className="mt-1">
                {resolved.embeddable || (embedPage && resolved.frameable) ? (
                  <span className="inline-flex items-center rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    {resolved.embeddable ? "Plays inline" : "Shows the page inline"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-chip px-1.5 py-0.5 text-xs font-medium">
                    <ExternalLink className="h-3 w-3" aria-hidden />
                    Opens on site
                  </span>
                )}
              </p>
              <a
                href={resolved.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 block truncate text-xs text-muted underline-offset-4 hover:underline"
              >
                {resolved.url}
              </a>
            </div>
          </div>

          {resolved.warnings.length ? (
            <ul className="space-y-1 text-xs text-muted">
              {resolved.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}

          {!resolved.embeddable && resolved.frameable ? (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={embedPage}
                onChange={(e) => setEmbedPage(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-accent"
              />
              <span>
                Show the page itself inside the card
                <span className="block text-xs text-muted">
                  The site allows it, but the video may still need a click to start, and some pages misbehave in a frame.
                </span>
              </span>
            </label>
          ) : null}

          <Field label="Title">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
          </Field>

          <Field label="Collections">
            <CollectionPicker
              collections={collections}
              selected={collectionIds}
              onChange={setCollectionIds}
              newNames={newCollectionNames}
              onNewNamesChange={setNewCollectionNames}
            />
          </Field>

          <Field label="Tags">
            <TagInput tags={tags} value={tagNames} onChange={setTagNames} />
          </Field>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setResolved(null);
                setUrl("");
                urlInput.current?.focus();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Spinner /> : null}
              Save video
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
