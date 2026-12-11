import { createClient } from "@neon/neon-js";

/**
 * Neon client (Managed Better Auth + Data API), behind env flags.
 *
 * Either configuration works:
 * 1. VITE_NEON_DATABASE_URL — single public HTTPS Neon database URL, e.g.
 *    https://ep-xxxx.c-2.us-east-1.aws.neon.tech/neondb
 *    The SDK derives the Auth and Data API URLs from it.
 * 2. VITE_NEON_AUTH_URL + VITE_NEON_DATA_API_URL — the separate public
 *    endpoint URLs that `neon deploy` writes to .env.local as
 *    NEON_AUTH_BASE_URL / NEON_DATA_API_URL (copy those values into the
 *    VITE_ names for the browser build).
 *
 * These URLs contain no credentials and are safe in the browser bundle —
 * access is decided by Postgres Row-Level Security (see neon/schema.sql).
 * NEVER put DATABASE_URL or any postgres:// connection string (password!)
 * or NEON_REALTIME_SECRET in a VITE_ variable or commit it.
 *
 * When no Neon env is set, `neon` is null and the app runs exactly as
 * before: guest mode with localStorage only.
 */
const databaseUrl = import.meta.env.VITE_NEON_DATABASE_URL as
  | string
  | undefined;
const authUrl = import.meta.env.VITE_NEON_AUTH_URL as string | undefined;
const dataApiUrl = import.meta.env.VITE_NEON_DATA_API_URL as
  | string
  | undefined;

export const neonConfigured = Boolean(databaseUrl || (authUrl && dataApiUrl));

export const neon = databaseUrl
  ? createClient(databaseUrl)
  : authUrl && dataApiUrl
    ? createClient({ auth: { url: authUrl }, dataApi: { url: dataApiUrl } })
    : null;

export interface AccountUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
}
