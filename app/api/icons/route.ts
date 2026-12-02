import { store } from "@/lib/store";
import { tokenImages } from "@/lib/live";
export const dynamic = "force-dynamic";

// Logos for every token on the site (latest scouts + all picks). No input, so it can't be used as a proxy.
export async function GET() {
  const db = store();
  const [scouts, picks] = await Promise.all([db.latestScouts(), db.loadPicks()]);
  const mints = [...scouts.map(s => s.pool.tokenAddress), ...picks.map(p => p.tokenAddress)];
  const images = await tokenImages(mints);
  return Response.json(images, { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" } });
}
