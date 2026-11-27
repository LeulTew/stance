# I wanna know where u stand?

Pick a side on 106 questions, see where ur friends land, send the verdict on Telegram.

**Play it:** https://where-u-stand.vercel.app (installable PWA)

Built with Vite, React, TypeScript, Tailwind CSS v4, Motion and Supabase (falls back to local storage when no Supabase env is set).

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
- `/`: Editorial Deck Picker (`Quick 15`, `GF / Close`, `Fandom & Anime`, `2 AM Chaos`, `All 106`, Category Filter, and Friends' Custom Decks).
- `/play/:deckId`: Tactile swipeable & keyboard-enabled (`A` / `B` / `C` / Arrow keys) versus stage with category-adaptive color blocking and custom SVG artwork.
- `/discover`: Live "Did You Know?" consensus, collective rejections, rare twins, and lone-wolf insights.
- `/friends` & `/friends/:handle`: Friend directory with live compatibility `%` and per-category side-by-side comparison.
- `/create`: Custom question builder with explicit `Allow "Both"` / `Allow "Neither"` switches (default off) and Telegram challenge link export.
- `/verdict/:payload` & `/compare/:handle`: Compact URL-decoded challenge comparison and 9:16 (`1080x1920`) PNG verdict card download.

## Development & Build

```bash
npm install
npm run dev
npm run build
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env` and apply `supabase/migrations/001_initial_schema.sql` for hosted persistence. When unset, the app runs seamlessly with local persistence and seeded friend stances.
