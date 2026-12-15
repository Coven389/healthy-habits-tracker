# Healthy Habits Tracker brand assets

Primary logo: **Concept B — Leaf H + check**, chosen by Niyi on 2026-12-13.
Original zero-cost local artwork (no AI generation, no spend), created in
`~/workspace/healthy-habits-tracker/logo-concepts/` (`generate_logos.py`
regenerates the source concepts deterministically) and copied here for the app.

Palette: cream `#FAF7ED`, forest `#244C36`, sage `#E5EDDF`,
sunshine gold `#E5BA55`, leaf `#608D58`. Wordmark: Nunito.

## Files

| File | Use |
|---|---|
| `logo.svg` | Primary mark (sidebar, public header via `BrandLogo`) |
| `app-icon.svg` / `app-icon-512.png` | App icon, sage rounded square |
| `app-icon-192.png`, `app-icon-512-opaque.png` | Web manifest icons (opaque cream corners) |
| `apple-touch-icon.png` | Apple touch icon, 180×180 opaque |
| `favicon-16.png`, `favicon-32.png` | PNG favicon fallbacks (`/favicon.png` = 32px) |
| `logo-180.png`, `logo-512.png` | Primary mark PNGs |
| `logo-lockup.svg`, `logo-lockup.png` | Mark + wordmark lockup |
| `logo-mono-forest.svg`, `logo-mono-white.svg` | Single-color variants |
| `og-image.png` | Open Graph / social card, 1200×630 on cream |

Usage: clear space at least the leaf height; minimum lockup width ~140px,
below that use the mark alone. Don't recolor outside the palette, stretch,
or add shadows/outlines.

## PNG generation

PNG files in this directory (and `client/public/favicon.png`) are generated,
not tracked. Their lossless base64 sources live in `client/brand-assets/`.
`npm run dev`, `npm run build`, and `npm run preview` run
`scripts/decode-brand-assets.mjs` first, which decodes each PNG and verifies
its SHA-256 before Vite starts. To regenerate manually:

```sh
node scripts/decode-brand-assets.mjs
```
