# Handoff tasks for Gemini (copy and paste one at a time)

Rules for every task: do not touch anything in `src/` except the file named in the task. Do not change colors, fonts, layout or copy. Keep the PNG file names exactly the same.

## 1. Sharper cutouts
The images in `public/assets/items/` are only 280px, so they look soft on phones. For each file, find a higher-resolution transparent PNG of the same subject (at least 600px on the long side, clean alpha, no white halo, no watermark). Replace the file in place under the same name, then crop away transparent padding (alpha bounding box plus 3px). Skip any file where you can't find a clean match. List what you replaced and what you skipped.

## 2. Worst-case data pass
Run `npm run dev`, then check `/friends`, `/friends/kaelen` and `/discover` at 320px and 390px wide with these names temporarily added to `src/data/mockGraph.ts`: "Aleksandra Wiśniewska-Kowalczyk", "Jo", "نور الهدى عبد الرحمن". Report any text that overflows or clips, with a screenshot. Do not fix anything; just report back.
