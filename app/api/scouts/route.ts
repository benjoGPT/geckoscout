import { store } from "@/lib/store";
export const dynamic = "force-dynamic";

export async function GET() {
  try { return Response.json(await store().latestScouts()); }
  catch (e) { console.error(e); return Response.json([], { status: 500 }); }
}
