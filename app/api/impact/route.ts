import { PublicKey } from "@solana/web3.js";
import { quoteImpact } from "@/lib/jupiter";
import { capForMint, scoutedPool } from "@/lib/live";
export const dynamic = "force-dynamic";

// "How much can this pool take?" Jupiter price impact for a few buy sizes, plus this token's trade cap.
const SIZES = [100, 250, 500, 1000, 5000];
const cache = new Map<string, { at: number; body: unknown }>();

export async function GET(req: Request) {
  const mint = new URL(req.url).searchParams.get("mint") ?? "";
  try { new PublicKey(mint); } catch { return Response.json({ error: "Invalid token address" }, { status: 400 }); }
  if (!(await scoutedPool(mint))) return Response.json({ error: "GeckoScout hasn't scouted this token" }, { status: 404 });
  const hit = cache.get(mint), headers = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };
  if (hit && Date.now() - hit.at < 60_000) return Response.json(hit.body, { headers });
  const [cap, impacts] = await Promise.all([capForMint(mint), Promise.all(SIZES.map(u => quoteImpact(mint, u).catch(() => null)))]);
  const body = { ...cap, rows: SIZES.map((usd, i) => ({ usd, impactPct: impacts[i] })) };
  if (cache.size > 300) cache.clear();
  cache.set(mint, { at: Date.now(), body });
  return Response.json(body, { headers });
}
