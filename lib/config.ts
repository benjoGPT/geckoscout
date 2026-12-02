// Public base URL of the web app, used in Telegram links. Override with APP_URL for previews/forks.
export const APP_URL = (process.env.APP_URL ?? "https://geckoscout.vercel.app").replace(/\/$/, "");
export const tokenUrl = (mint: string) => `${APP_URL}/token/${encodeURIComponent(mint)}`;
