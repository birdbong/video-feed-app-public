"use client";

import { useState, useTransition } from "react";
import { updateVideo } from "@/app/(app)/actions";
import { Modal } from "@/components/modal";
import { CollectionPicker, TagInput } from "@/components/pickers";
import { Button, Field, Input, Notice, Spinner, Textarea } from "@/components/ui";
import type { Collection, FeedVideo, Tag } from "@/types/database";

export function EditVideoDialog({
  video,
  collections,
  tags,
  onClose,
  onSaved,
}: {
  video: FeedVideo;
  collections: Collection[];
  tags: Tag[];
  onClose: () => void;
  onSaved: (updated: FeedVideo) => void;
}) {
  const [title, setTitle] = useState(video.title ?? "");
  const [thumbnail, setThumbnail] = useState(video.thumbnail_url ?? "");
  const [notes, setNotes] = useState(video.notes ?? "");
  const [collectionIds, setCollectionIds] = useState<string[]>(video.collection_ids);
  const [newCollectionNames, setNewCollectionNames] = useState<string[]>([]);
  const [tagNames, setTagNames] = useState<string[]>(
    tags.filter((t) => video.tag_ids.includes(t.id)).map((t) => t.name),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  const submit = () =>
    startSaving(async () => {
      setError(null);
      const result = await updateVideo(video.id, {
        title: title.trim() || null,
        thumbnail_url: thumbnail.trim() || null,
        notes: notes.trim() || null,
        collectionIds,
        newCollectionNames,
        tagNames,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSaved({
        ...video,
        title: title.trim() || null,
        thumbnail_url: thumbnail.trim() || null,
        notes: notes.trim() || null,
        collection_ids: collectionIds,
        tag_ids: tags.filter((t) => tagNames.some((n) => n.toLowerCase() === t.name.toLowerCase())).map((t) => t.id),
      });
    });

  return (
    <Modal title="Edit video" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="space-y-4"
      >
        {error ? <Notice tone="error">{error}</Notice> : null}

        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
        </Field>

        <Field label="Thumbnail URL" hint="Paste an image link to replace the thumbnail. Leave empty for none.">
          <Input value={thumbnail} onChange={(e) => setThumbnail(e.target.value)} placeholder="https://" inputMode="url" />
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

        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} />
        </Field>

        <p className="truncate text-xs text-muted" title={video.url}>
          Source: {video.url}
        </p>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Spinner /> : null}
            Save changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}
