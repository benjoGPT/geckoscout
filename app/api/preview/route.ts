import { previewBuy } from "@/lib/jupiter";
import { PublicKey } from "@solana/web3.js";

export async function GET(req: Request) {
  const u = new URL(req.url);
  try {
    const mint = u.searchParams.get("mint") ?? "";
    new PublicKey(mint); // validate
    const usd = Number(u.searchParams.get("usd") ?? "10");
    const ref = u.searchParams.get("ref") ? Number(u.searchParams.get("ref")) : undefined;
    const { quote, ...preview } = await previewBuy(mint, usd, ref); // don't ship the raw quote to the client
    return Response.json(preview);
  } catch (e: any) {
    return Response.json({ error: e.message ?? "preview failed" }, { status: 400 });
  }
}
