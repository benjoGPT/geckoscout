// The Gecko: Claude as a player in Rug or Rocket.
// Two separate calls, on purpose:
//   1. geckoCall: the BLIND prediction. Its prompt is built only from puzzleView(): exactly what a human sees.
//      No name, no address, no dates, no outcome. That's what makes "you vs the Gecko" a fair fight.
//   2. breakdown: written afterwards WITH the outcome, to explain the tells. Shown only after the reveal.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { MODEL } from "./report";
import { RULES, type Breakdown, type GeckoCall, type PuzzleToken, type RoundOutcome } from "./game";

const client = new Anthropic();

const RULES_TEXT = `Rules of Rug or Rocket: you see a real Solana token frozen at a moment T (chart up to T, market and holder data at T).
Judge the price exactly ${RULES.horizonHours}h after T against the price at T:
- rocket: +${RULES.rocketPct}% or more
- rug: ${RULES.rugPct}% or worse, or the pool vanished / liquidity was pulled
- chop: anything in between
Chart prices are rebased so the price at T = 100. Minutes are relative to T. Money figures are rounded to 2 significant figures.`;

const CallSchema = z.object({
  call: z.enum(["rug", "rocket", "chop"]),
  confidence: z.enum(["low", "medium", "high"]),
  reason: z.string().describe("One sentence, max 20 words, naming the specific data that decided it"),
});
const CALL_SYSTEM = `You are the Gecko, an AI playing Rug or Rocket against humans. You make one call per token.
${RULES_TEXT}
Use only the data given. A null value means unknown. Be decisive: you must pick one of rug, rocket or chop.`;

const BreakdownSchema = z.object({
  headline: z.string().describe("Max 10 words: what happened"),
  tells: z.array(z.string()).describe("2-3 bullets. Each names a specific number from the BEFORE data that hinted at the outcome, or that misled"),
  hindsight: z.string().describe("One honest sentence: were the signs readable at T, or was this mostly noise?"),
});
const BREAKDOWN_SYSTEM = `You explain a finished round of Rug or Rocket to players who just made their call.
${RULES_TEXT}
Point only to data that was visible at T (the BEFORE block). The AFTER block is what happened; use it to say what happened, never as a "tell".
If the data at T honestly didn't predict the outcome, say so: don't invent tells. Plain English, no hype, no financial advice.`;

const strip = (p: PuzzleToken) => ({ chart_15m: p.chart, stats: p.stats });

async function parse<S extends z.ZodTypeAny>(system: string, user: string, schema: S, effort: "low" | "medium", attempt = 0): Promise<z.infer<S> | null> {
  try {
    const res = await client.messages.parse({
      model: MODEL, max_tokens: 3000,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      output_config: { effort, format: zodOutputFormat(schema) },
      messages: [{ role: "user", content: user }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    return res.parsed_output as z.infer<S>;
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError && attempt < 2) { await new Promise(r => setTimeout(r, 5000)); return parse(system, user, schema, effort, attempt + 1); }
    console.error("gecko call failed:", e instanceof Anthropic.APIError ? e.message : e);
    return null;
  }
}

/** The blind call. Takes ONLY the anonymised puzzle view. */
export async function geckoCall(p: PuzzleToken, now = new Date()): Promise<GeckoCall | null> {
  const out = await parse(CALL_SYSTEM, `<token>\n${JSON.stringify(strip(p))}\n</token>\n\nYour call?`, CallSchema, "medium");
  return out ? { ...out, model: MODEL, at: now.toISOString() } : null;
}

export async function breakdown(p: PuzzleToken, o: RoundOutcome): Promise<Breakdown | null> {
  const after = { result: o.result, reason: o.reason, return_at_24h_pct: o.returnPct, best_pct: o.peakPct, worst_pct: o.troughPct };
  const out = await parse(BREAKDOWN_SYSTEM, `<before>\n${JSON.stringify(strip(p))}\n</before>\n<after>\n${JSON.stringify(after)}\n</after>\n\nWrite the breakdown.`, BreakdownSchema, "low");
  return out ? { ...out, model: MODEL } : null;
}
