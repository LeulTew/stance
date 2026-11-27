# Stance design system

Dark "fight night sticker" look. One theme, no light mode.

## Surfaces
- Canvas `#15120f` (warm ink), raised `#1f1b17`, pressed `#2b2621`, hairline `#3a332c`
- Text `#f4eee4` (bone), muted `#ada395` (dust)
- Signal `#d6f84a` (volt) for primary actions and highlights, `#ff5a47` (hot) for errors and war zone
- Category blocks live in `src/theme/palette.ts`. Every category color is light enough for ink text at 7:1 or better.

## Type
- Display: Big Shoulders Display (`.poster`), uppercase, line-height 0.9
- Body: Onest
- Numbers and counters: Martian Mono with `.tnum`

## Art
- Real cutouts: `public/assets/items` (scraped, alpha-trimmed)
- Idea questions: `public/assets/obj` (Microsoft Fluent 3D, MIT)
- Mapping per question: `src/lib/art.ts`. Every image gets the `.sticker` die-cut outline.

## Shape and motion
- Radii: 16 controls, 22 to 30 cards, full for chips and avatars
- No drop shadows. Depth comes from color blocks and the 4px "sink" under buttons.
- Springs: `{ type: 'spring', duration: 0.42, bounce: 0 }`. A small bounce only on the lock stamp.
- Hover effects only inside `@media (hover: hover) and (pointer: fine)`.

## Copy
Lowercase-casual voice ("u", "ur"). No em dashes, no emojis, CTAs are 1 to 3 words.
