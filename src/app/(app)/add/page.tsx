import type { Metadata } from "next";
import { AddVideoForm } from "@/components/add/add-video-form";
import { getCollections, getTags, isUuid } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Add video" };

export default async function AddPage(props: PageProps<"/add">) {
  const params = await props.searchParams;
  const prefillUrl = typeof params.url === "string" ? params.url : "";
  const preselectCollection = isUuid(params.collection) ? params.collection : null;

  const db = await createClient();
  const [collections, tags] = await Promise.all([getCollections(db), getTags(db)]);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-1 text-xl font-semibold tracking-tight">Add a video</h1>
      <p className="mb-6 text-sm text-muted">
        Paste a link from YouTube, Vimeo, TikTok, or most other video sites. Nothing is downloaded; the video
        streams from the source.
      </p>
      <AddVideoForm
        collections={collections}
        tags={tags}
        prefillUrl={prefillUrl}
        preselectCollectionId={preselectCollection}
      />
    </div>
  );
}
