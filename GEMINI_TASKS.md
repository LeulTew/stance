# Handoff tasks for Gemini (copy and paste one at a time)

Rules for every task: do not touch anything in `src/` except the file named in the task. Do not change colors, fonts, layout or copy. Keep the PNG file names exactly the same.

## 1. Sharper cutouts
The images in `public/assets/items/` are only 280px, so they look soft on phones. For each file, find a higher-resolution transparent PNG of the same subject (at least 600px on the long side, clean alpha, no white halo, no watermark). Replace the file in place under the same name, then crop away transparent padding (alpha bounding box plus 3px). Skip any file where you can't find a clean match. List what you replaced and what you skipped.

## 2. Worst-case data pass
Run `npm run dev`, then check `/friends`, a friend's profile, `/discover` and a `/card/...` page at 320px and 390px wide signed in with test accounts named "Aleksandra Wiśniewska-Kowalczyk", "Jo" and "نور الهدى عبد الرحمن" added as friends. Report any text that overflows or clips, with a screenshot. Do not fix anything; just report back.
