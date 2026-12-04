// Quick manual check of the metadata resolver from the command line.
//   npx tsx scripts/try-resolve.ts "https://www.youtube.com/watch?v=dQw4w9WgXcQ" [more urls...]

import { resolveVideoUrl } from "../src/lib/metadata/resolve";

async function main() {
  const urls = process.argv.slice(2);
  if (urls.length === 0) {
    console.error("Pass one or more URLs.");
    process.exit(1);
  }
  for (const url of urls) {
    const started = Date.now();
    try {
      const r = await resolveVideoUrl(url);
      console.log(`\n=== ${url} (${Date.now() - started} ms)`);
      console.log(JSON.stringify({ ...r, embed_html: r.embed_html ? `${r.embed_html.slice(0, 80)}...` : null }, null, 2));
    } catch (err) {
      console.log(`\n=== ${url} FAILED: ${(err as Error).message}`);
    }
  }
}

main();
