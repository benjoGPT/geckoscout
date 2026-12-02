// Public base URL of the web app — the ONE place it is defined. Used in Telegram links and docs examples.
// Override with SITE_URL (e.g. for preview deploys or forks). APP_URL is still read as a legacy fallback.
export const SITE_URL = (process.env.SITE_URL || process.env.APP_URL || "https://geckoscout.xyz").replace(/\/$/, "");
export const tokenUrl = (mint: string) => `${SITE_URL}/token/${encodeURIComponent(mint)}`;
