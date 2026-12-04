"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import type { Collection, Tag } from "@/types/database";
import { Input } from "./ui";
import { cn } from "@/lib/utils";

// Checkbox list of existing collections plus an inline "new collection" box.
export function CollectionPicker({
  collections,
  selected,
  onChange,
  newNames,
  onNewNamesChange,
}: {
  collections: Collection[];
  selected: string[];
  onChange: (ids: string[]) => void;
  newNames: string[];
  onNewNamesChange: (names: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  const addNew = () => {
    const name = draft.replace(/\s+/g, " ").trim();
    if (!name) return;
    const exists =
      collections.some((c) => c.name.toLowerCase() === name.toLowerCase()) ||
      newNames.some((n) => n.toLowerCase() === name.toLowerCase());
    if (!exists) onNewNamesChange([...newNames, name]);
    else {
      const match = collections.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (match && !selected.includes(match.id)) onChange([...selected, match.id]);
    }
    setDraft("");
  };

  return (
    <div className="space-y-2">
      {collections.length === 0 && newNames.length === 0 ? (
        <p className="text-sm text-muted">No collections yet. Make your first one below.</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {collections.map((c) => {
          const active = selected.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => toggle(c.id)}
              aria-pressed={active}
              className={cn(
                "inline-flex h-8 items-center rounded-lg px-3 text-sm font-medium transition",
                active ? "bg-chip-active text-chip-active-fg" : "bg-chip text-fg hover:bg-card-hover",
              )}
            >
              {c.name}
            </button>
          );
        })}
        {newNames.map((name) => (
          <span
            key={name}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-chip-active px-3 text-sm font-medium text-chip-active-fg"
          >
            {name}
            <span className="text-xs opacity-70">new</span>
            <button
              type="button"
              aria-label={`Remove ${name}`}
              onClick={() => onNewNamesChange(newNames.filter((n) => n !== name))}
              className="ml-1 rounded-full p-0.5 hover:bg-black/10"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addNew();
            }
          }}
          placeholder="New collection name"
          aria-label="New collection name"
          maxLength={80}
          className="h-9"
        />
        <button
          type="button"
          onClick={addNew}
          disabled={!draft.trim()}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-chip px-3 text-sm font-medium hover:bg-card-hover disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add
        </button>
      </div>
    </div>
  );
}

// Chip-style tag input. Enter or comma adds a tag; suggestions come from existing tags.
export function TagInput({
  tags,
  value,
  onChange,
}: {
  tags: Tag[];
  value: string[];
  onChange: (names: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const listId = useId();

  const add = (raw: string) => {
    const names = raw
      .split(",")
      .map((n) => n.replace(/\s+/g, " ").trim().slice(0, 40))
      .filter(Boolean);
    if (names.length === 0) return;
    const next = [...value];
    for (const name of names) {
      if (!next.some((n) => n.toLowerCase() === name.toLowerCase())) next.push(name);
    }
    onChange(next);
    setDraft("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const suggestions = tags.filter((t) => !value.some((v) => v.toLowerCase() === t.name.toLowerCase()));

  return (
    <div className="space-y-2">
      {value.length ? (
        <div className="flex flex-wrap gap-2">
          {value.map((name) => (
            <span
              key={name}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-chip px-2.5 text-sm"
            >
              #{name}
              <button
                type="button"
                aria-label={`Remove tag ${name}`}
                onClick={() => onChange(value.filter((n) => n !== name))}
                className="rounded-full p-0.5 text-muted hover:text-fg"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <Input
        list={listId}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => draft.trim() && add(draft)}
        placeholder={value.length ? "Add another tag" : "Add tags, press Enter after each"}
        aria-label="Tags"
        className="h-9"
      />
      <datalist id={listId}>
        {suggestions.map((t) => (
          <option key={t.id} value={t.name} />
        ))}
      </datalist>
    </div>
  );
}
