import { buildSwapTx, SimulationError } from "@/lib/jupiter";
import { capForMint } from "@/lib/live";

// Returns an UNSIGNED transaction that has already been simulated on our RPC. The user's wallet signs; we never touch keys.
export async function POST(req: Request) {
  try {
    const { mint, usd, wallet } = await req.json();
    const { swapTransaction, lastValidBlockHeight, preview, simulation } = await buildSwapTx(String(mint), Number(usd), String(wallet), undefined, (await capForMint(String(mint))).capUsd);
    const { quote, ...safe } = preview;
    return Response.json({ swapTransaction, lastValidBlockHeight, simulation, preview: safe });
  } catch (e: any) {
    return Response.json({ error: e.message ?? "swap build failed", stage: e instanceof SimulationError ? "simulation" : "build" }, { status: 400 });
  }
}
