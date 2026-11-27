# I wanna know where u stand?

Pick a side on 106 questions, see where ur friends land, send the verdict on Telegram.

**Play it:** https://where-u-stand.vercel.app (installable PWA)

Built with Vite, React, TypeScript, Tailwind CSS v4, Motion, IndexedDB and Convex.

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

- `/auth`: Sign-up (name, `@handle`, password, color) shown on first open, sign-in, and password reset with the recovery code. Every other page needs an account; signed-out visitors are sent here and return to the page they opened (invite and verdict links included).
- `/`: Editorial Deck Picker (`Quick 15`, `Closest Friends`, `Fandom & Anime`, `2 AM Chaos`, `All 106`, Category Filter, and Friends' Custom Decks).
- `/play/:deckId`: Tactile swipeable & keyboard-enabled (`A` / `B` / `C` / Arrow keys) versus stage with category-adaptive color blocking and custom SVG artwork.
- `/discover`: Circle cards (ranking, who-matches-who grid, closest pair, rivals, splits, unanimous picks, lone wolves) plus personal "Did u know" insights.
- `/card/:id`: One card full screen, made to screenshot, with Send to group (share sheet) and Save (1080x1350 PNG).
- `/friends`: Circle (match `%`, search for big circles), Requests (accept, decline, cancel; count shown on the nav) and Add (by handle, or copy ur handle and share an invite link).
- `/friends/:handle`: Side-by-side picks with one friend, their card, and remove.
- `/me`: Ur account: sync status, recovery code, install the app, sign out.
- `/create`: Custom question builder with explicit `Allow "Both"` / `Allow "Neither"` switches (default off) and Telegram challenge link export.
- `/verdict/:payload` & `/compare/:handle`: Compact URL-decoded challenge comparison and 9:16 (`1080x1920`) PNG verdict card download.

## Development & Build

```bash
npm install
npm run dev
npm run build
```

## Accounts and sync

Accounts are a handle and a password (Convex Auth); no email is needed. Picks are saved on the device first (IndexedDB), then sent to Convex. Each pick is stamped with server-aligned time and the server keeps the newest one per question, so every device ends up with the same answers, including picks made offline. Friends' picks, requests and questions update live.

Without `VITE_CONVEX_URL` the app runs as a guest: play works and picks stay on the device. Guest picks move to the account on sign-up.

There is no email, so each account gets a recovery code at sign-up (shown once; a new one can be made on the Friends page). It resets a forgotten password.

Backend code is in `convex/`. On Vercel, the build runs `npx convex deploy` with the project's `CONVEX_DEPLOY_KEY` (set by the Convex integration) and passes the deployment URL to the app as `VITE_CONVEX_URL`. Preview builds deploy to a separate Convex preview deployment, so they never touch production data.

## Tests

```bash
npm test
```

Covers the sync engine (offline, two devices, two tabs, in-flight edits, removals, retries, clock skew, account switches), the circle cards, the old-storage migration, and the Convex backend (real sign-up and sign-in, newest-wins picks, friend rules, privacy) running in memory with `convex-test`.
