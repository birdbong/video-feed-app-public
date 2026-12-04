import { Feed } from "@/components/feed/feed";
import { FeedToolbar } from "@/components/feed/feed-toolbar";
import { filtersFromSearchParams, getCollections, getCounts, getFeedPage, getTags, getVideoCount } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";

export default async function FeedPage(props: PageProps<"/">) {
  const params = await props.searchParams;
  const filters = filtersFromSearchParams(params);
  const db = await createClient();

  const [collections, tags, counts, page, totalVideos] = await Promise.all([
    getCollections(db),
    getTags(db),
    getCounts(db),
    getFeedPage(db, filters),
    getVideoCount(db),
  ]);

  const filterKey = `${filters.collectionId ?? ""}|${filters.tagId ?? ""}|${filters.q ?? ""}`;

  return (
    <>
      <FeedToolbar filters={filters} collections={collections} tags={tags} counts={counts} />
      <Feed
        key={filterKey}
        initialVideos={page.videos}
        initialHasMore={page.hasMore}
        filters={filters}
        collections={collections}
        tags={tags}
        totalVideos={totalVideos}
      />
    </>
  );
}
