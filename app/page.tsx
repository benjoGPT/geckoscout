import Game from "./game/Game";

// Home is the daily game. ?day=YYYY-MM-DD opens a past set in practice mode.
export default async function Home({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { day } = await searchParams;
  return <Game day={day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null} />;
}
