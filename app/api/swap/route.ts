import { buildSwapTx } from "@/lib/jupiter";

// Returns an UNSIGNED transaction. The user's wallet signs and sends; we never touch keys.
export async function POST(req: Request) {
  try {
    const { mint, usd, wallet } = await req.json();
    const { swapTransaction, preview } = await buildSwapTx(String(mint), Number(usd), String(wallet));
    const { quote, ...safe } = preview;
    return Response.json({ swapTransaction, preview: safe });
  } catch (e: any) {
    return Response.json({ error: e.message ?? "swap build failed" }, { status: 400 });
  }
}
