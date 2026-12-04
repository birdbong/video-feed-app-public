"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { Button, Input, Notice } from "@/components/ui";

export type ManageItem = { id: string; name: string; count: number; href: string };

type Result = { ok: true } | { ok: false; error: string };

// Shared list UI for collections and tags: link to the feed, rename inline,
// delete with a second click to confirm.
export function ManageList({
  items,
  noun,
  onRename,
  onDelete,
}: {
  items: ManageItem[];
  noun: string;
  onRename: (id: string, name: string) => Promise<Result>;
  onDelete: (id: string) => Promise<Result>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (items.length === 0) {
    return <p className="text-sm text-muted">No {noun}s yet.</p>;
  }

  const startEdit = (item: ManageItem) => {
    setEditingId(item.id);
    setDraft(item.name);
    setConfirmId(null);
    setError(null);
  };

  const commitEdit = (id: string) =>
    startTransition(async () => {
      const name = draft.trim();
      if (!name) return;
      const result = await onRename(id, name);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEditingId(null);
    });

  const remove = (id: string) =>
    startTransition(async () => {
      const result = await onDelete(id);
      if (!result.ok) setError(result.error);
      setConfirmId(null);
    });

  return (
    <div className="space-y-3">
      {error ? <Notice tone="error">{error}</Notice> : null}
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-card">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 px-4 py-3">
            {editingId === item.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitEdit(item.id);
                }}
                className="flex flex-1 items-center gap-2"
              >
                <Input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  autoFocus
                  aria-label={`Rename ${item.name}`}
                  className="h-9"
                />
                <Button type="submit" size="sm" disabled={pending} aria-label="Save name">
                  <Check className="h-4 w-4" />
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditingId(null)} aria-label="Cancel">
                  <X className="h-4 w-4" />
                </Button>
              </form>
            ) : (
              <>
                <Link href={item.href} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
                  {item.name}
                </Link>
                <span className="shrink-0 text-xs text-muted">
                  {item.count} {item.count === 1 ? "video" : "videos"}
                </span>
                <button
                  type="button"
                  onClick={() => startEdit(item)}
                  aria-label={`Rename ${item.name}`}
                  className="rounded-full p-1.5 text-muted hover:bg-chip hover:text-fg"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                {confirmId === item.id ? (
                  <Button size="sm" variant="danger" disabled={pending} onClick={() => remove(item.id)}>
                    Really delete?
                  </Button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmId(item.id);
                      setError(null);
                    }}
                    aria-label={`Delete ${item.name}`}
                    className="rounded-full p-1.5 text-muted hover:bg-chip hover:text-danger"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
