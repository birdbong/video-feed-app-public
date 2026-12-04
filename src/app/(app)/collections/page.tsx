import type { Metadata } from "next";
import { createCollection, deleteCollection, renameCollection } from "@/app/(app)/actions";
import { ManageList } from "@/components/manage-list";
import { Button, Input } from "@/components/ui";
import { getCollections, getCounts } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Collections" };

export default async function CollectionsPage() {
  const db = await createClient();
  const [collections, counts] = await Promise.all([getCollections(db), getCounts(db)]);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Collections</h1>
        <p className="mt-1 text-sm text-muted">
          A video can live in more than one collection. Deleting a collection keeps its videos.
        </p>
      </div>

      <form action={createCollection} className="flex gap-2">
        <Input name="name" placeholder="New collection" aria-label="New collection name" maxLength={80} required />
        <Button type="submit">Create</Button>
      </form>

      <ManageList
        noun="collection"
        items={collections.map((c) => ({
          id: c.id,
          name: c.name,
          count: counts.collections[c.id] ?? 0,
          href: `/?collection=${c.id}`,
        }))}
        onRename={renameCollection}
        onDelete={deleteCollection}
      />
    </div>
  );
}
