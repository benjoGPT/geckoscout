import { previewBuy } from "@/lib/jupiter";
import { livePoolPrice } from "@/lib/coingecko";
import { capForMint } from "@/lib/live";
import { PublicKey } from "@solana/web3.js";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  try {
    const mint = u.searchParams.get("mint") ?? "";
    new PublicKey(mint); // validate
    const usd = Number(u.searchParams.get("usd") ?? "10");
    // Reference price for the "effective price above pool price" check: fetched live from CoinGecko now,
    // never the scout's stored price (which can be hours old) and never a number supplied by the browser.
    const pool = u.searchParams.get("pool");
    let ref: number | undefined;
    let refNote: string | undefined;
    let validPool = false;
    try { if (pool) { new PublicKey(pool); validPool = true; } } catch { refNote = "Invalid pool address — price check skipped"; }
    if (pool && validPool) {
      try {
        ref = (await livePoolPrice(pool, mint)) ?? undefined;
        if (ref == null) refNote = "Live CoinGecko price unavailable for this pool — price check skipped";
      } catch (e) {
        console.warn("live pool price failed:", (e as Error).message);
        refNote = "Couldn't reach CoinGecko for a live price — price check skipped";
      }
    }
    const { capUsd } = await capForMint(mint);
    const { quote, ...preview } = await previewBuy(mint, usd, ref, undefined, capUsd); // don't ship the raw quote to the client
    if (refNote) preview.warnings.push(refNote);
    return Response.json(preview);
  } catch (e: any) {
    return Response.json({ error: e.message ?? "preview failed" }, { status: 400 });
  }
}
