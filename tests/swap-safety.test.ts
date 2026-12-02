// Pre-sign transaction checks and the swap preview's live price check. Network is fully mocked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ComputeBudgetProgram, Keypair, SystemProgram, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { checkSwapTx, SimulationError } from "../lib/jupiter";

const user = Keypair.generate(), other = Keypair.generate();
function tx({ cuLimit = true, secondSigner = false } = {}) {
  const ixs = [
    ...(cuLimit ? [ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 })] : []),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1000 }),
    SystemProgram.transfer({ fromPubkey: secondSigner ? other.publicKey : user.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1 }),
  ];
  const msg = new TransactionMessage({ payerKey: user.publicKey, recentBlockhash: "11111111111111111111111111111111", instructions: ixs }).compileToV0Message();
  return Buffer.from(new VersionedTransaction(msg).serialize()).toString("base64");
}
const rpc = (err: unknown = null, logs: string[] = []) => {
  const calls: any[] = [];
  return { calls, simulateTransaction: async (_t: unknown, cfg: unknown) => { calls.push(cfg); return { context: { slot: 1 }, value: { err, logs, unitsConsumed: 1234 } }; } } as any;
};
const me = user.publicKey.toBase58();

test("a clean tx is simulated with sigVerify off and passes", async () => {
  const r = rpc();
  assert.deepEqual(await checkSwapTx(tx(), me, r), { unitsConsumed: 1234 });
  assert.equal(r.calls[0].sigVerify, false);
});

test("refuses before simulating: no compute-unit limit, extra signer, or someone else's wallet", async () => {
  for (const [b64, wallet] of [[tx({ cuLimit: false }), me], [tx({ secondSigner: true }), me], [tx(), other.publicKey.toBase58()]] as const) {
    const r = rpc();
    await assert.rejects(checkSwapTx(b64, wallet, r), SimulationError);
    assert.equal(r.calls.length, 0, "must not even simulate");
  }
});

test("simulation failures become plain-English errors (wallet never opened)", async () => {
  const cases: [unknown, string[], RegExp][] = [
    ["AccountNotFound", [], /needs a little SOL/],
    [{ InstructionError: [2, { Custom: 1 }] }, ["Program log: Error: insufficient funds"], /not enough USDC/],
    [{ InstructionError: [3, { Custom: 6001 }] }, ["custom program error: 0x1771"], /slippage/],
    ["BlockhashNotFound", [], /quote expired/],
  ];
  for (const [err, logs, re] of cases) await assert.rejects(checkSwapTx(tx(), me, rpc(err, logs)), (e: Error) => e instanceof SimulationError && re.test(e.message));
});
