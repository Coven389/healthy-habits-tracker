# Healthy Habits Tracker

A React + Vite wellness tracker: check off 7 daily habits, follow a
suggested schedule, see streaks and progress charts, read wellness
articles, and view a dashboard.

## How data works (important)

This is a **fully client-side** website. There is no account, no password,
and no server database: your name and habit history are stored only in
your browser's `localStorage`, on this device. Clearing browser site data
deletes the history, and history does not sync between devices.

The original version used an Express server + PostgreSQL + Replit Auth,
but that server code was missing from this repository and cannot run on
Cloudflare static hosting, so the repair replaced it with the local data
layer in `client/src/lib/habits.ts`. If real accounts and cross-device
sync are wanted later, that module is the seam to swap for Supabase Auth +
Postgres.

## Run locally

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build     # outputs dist/public
npm run preview   # serve the production build locally
npm run check     # TypeScript typecheck
```

No environment variables or secrets are needed.

## Publish on Cloudflare

The site is designed for Cloudflare Workers static assets
(`wrangler.jsonc`, worker name `healthy-habits-tracker`, assets
`dist/public`, SPA fallback for deep links like `/progress`).

- Build command: `npm run build`
- Deploy: connect this GitHub repo to the existing
  `healthy-habits-tracker` Worker in the Cloudflare dashboard
  (Workers & Pages → healthy-habits-tracker → Settings → Build), or run
  `npx wrangler deploy` after building.

## License

MIT
