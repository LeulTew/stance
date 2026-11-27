# I wanna know where u stand?

Pick a side on 106 questions, see where ur friends land, send the verdict on Telegram.

**Play it:** https://where-u-stand.vercel.app (installable PWA)

Built with Vite, React, TypeScript, Tailwind CSS v4, Motion, IndexedDB and Supabase.

## More games

- [Kitefew](https://github.com/LeulTew/Kitefew): computer vision slicing game. Play at https://kitefew.vercel.app
- [Play 100](https://github.com/LeulTew/play-100): 100 curated games. Play at https://play-100-collection.vercel.app

## Data Pipeline

Source workbook: `data-source/where_u_stand_master_bank.xlsx` ("All Questions" and "Quick Copy Packs" sheets).

```bash
npm run build:data
```

Generates `src/data/questions.json` (106 validated questions with explicit `allowBoth` and `allowNeither` smart-option flags audited in `docs/SMART_OPTION_AUDIT.md`) and `src/data/packs.json`.

## Routes

- `/auth`: Sign-up-first profile gate with `@handle`, monogram color swatch, and returning sign-in toggle.
- `/`: Editorial Deck Picker (`Quick 15`, `Closest Friends`, `Fandom & Anime`, `2 AM Chaos`, `All 106`, Category Filter, and Friends' Custom Decks).
- `/play/:deckId`: Tactile swipeable & keyboard-enabled (`A` / `B` / `C` / Arrow keys) versus stage with category-adaptive color blocking and custom SVG artwork.
- `/discover`: Circle cards (ranking, who-matches-who grid, closest pair, rivals, splits, unanimous picks, lone wolves) plus personal "Did u know" insights.
- `/card/:id`: One card full screen, made to screenshot, with Send to group (share sheet) and Save (1080x1350 PNG).
- `/friends` & `/friends/:handle`: Friend directory with live compatibility `%` and per-category side-by-side comparison.
- `/create`: Custom question builder with explicit `Allow "Both"` / `Allow "Neither"` switches (default off) and Telegram challenge link export.
- `/verdict/:payload` & `/compare/:handle`: Compact URL-decoded challenge comparison and 9:16 (`1080x1920`) PNG verdict card download.

## Development & Build

```bash
npm install
npm run dev
npm run build
```

## Accounts and sync

Picks are saved on the device first (IndexedDB), then sent to Supabase. Every pick carries the time it was made, and the server keeps the newest one per question, so phones and laptops always end up with the same answers, including picks made offline. Friends' picks, requests and custom questions refresh live through Supabase Realtime.

Without Supabase env vars the app runs as a guest: play works and picks stay on the device; friends and cards need accounts. Guest picks move to the account on sign-up.

Setup:

1. Create a Supabase project and run `supabase/migrations/001_initial_schema.sql`, then `002_real_users_and_sync.sql`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (locally in `.env`, on Vercel as environment variables).
3. In Supabase Auth, add the site URL and `<site>/auth` as redirect URLs for email confirmation.

## Tests

```bash
npm test
```

Covers the sync engine (offline, two devices, in-flight edits, removals, retries, clock skew), the circle cards, the old-storage migration, and the SQL migrations on Postgres (PGlite) with row security.
