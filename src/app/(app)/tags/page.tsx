import type { Metadata } from "next";
import { createTag, deleteTag, renameTag } from "@/app/(app)/actions";
import { ManageList } from "@/components/manage-list";
import { Button, Input } from "@/components/ui";
import { getCounts, getTags } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Tags" };

export default async function TagsPage() {
  const db = await createClient();
  const [tags, counts] = await Promise.all([getTags(db), getCounts(db)]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Tags</h1>
        <p className="mt-1 text-sm text-muted">Tags cut across collections. Deleting a tag keeps its videos.</p>
      </div>

      <form action={createTag} className="flex gap-2">
        <Input name="name" placeholder="New tag" aria-label="New tag name" maxLength={40} required />
        <Button type="submit">Create</Button>
      </form>

      <ManageList
        noun="tag"
        items={tags.map((t) => ({
          id: t.id,
          name: t.name,
          count: counts.tags[t.id] ?? 0,
          href: `/?tag=${t.id}`,
        }))}
        onRename={renameTag}
        onDelete={deleteTag}
      />
    </div>
  );
}
