// Rug or Rocket, by hand. The scheduled scout/track jobs do all of this on their own; this is for checking and debugging.
//   npm run game              -> status: rounds by outcome, playable supply, upcoming sets
//   npm run game -- run       -> backfill (first time only), resolve, curate (same as the end of a track run)
import { gameStore } from "../lib/gamestore";
import { runGameTrack } from "../lib/gameagent";
import { addDays, dayKey } from "../lib/game";

async function main() {
  if (process.argv[2] === "run") await runGameTrack();
  const db = gameStore(), today = dayKey(new Date());
  const playable = await db.playable();
  const by = playable.reduce<Record<string, number>>((a, r) => ((a[r.outcome!.result] = (a[r.outcome!.result] ?? 0) + 1), a), {});
  console.log(`[${db.kind}] ${await db.countRounds()} rounds frozen · playable now: ${playable.length}`, by);
  for (const d of await db.days(addDays(today, -2), addDays(today, 1)))
    console.log(`${d.day} #${d.number}: ${d.roundIds.length} tokens · Gecko calls ${Object.values(d.gecko).filter(Boolean).length} · breakdowns ${Object.values(d.breakdowns).filter(Boolean).length}`);
}
main().catch(e => { console.error(e); process.exit(1); });
