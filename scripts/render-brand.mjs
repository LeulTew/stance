// Renders PWA icons and the OpenGraph card. Run: node scripts/render-brand.mjs
import fs from 'node:fs';
import { chromium } from 'playwright-core';
const root = new URL('..', import.meta.url).pathname;
const font = fs.readFileSync(root + 'node_modules/@fontsource-variable/big-shoulders-display/files/big-shoulders-display-latin-wght-normal.woff2').toString('base64');
const img = (p) => 'data:image/png;base64,' + fs.readFileSync(root + 'public/assets/' + p).toString('base64');
const css = `@font-face{font-family:BS;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900}
*{margin:0;box-sizing:border-box}body{background:#15120f;font-family:BS;text-transform:uppercase;font-weight:850;color:#f4eee4}
.s{filter:drop-shadow(5px 0 0 #f4eee4) drop-shadow(-5px 0 0 #f4eee4) drop-shadow(0 5px 0 #f4eee4) drop-shadow(0 -5px 0 #f4eee4) drop-shadow(0 12px 0 rgba(0,0,0,.35))}`;
const icon = (s, pad) => `<style>${css}</style><div style="width:${s}px;height:${s}px;display:grid;place-items:center;background:#15120f">
<div style="width:${s*pad}px;height:${s*pad}px;border-radius:${s*0.2}px;background:#d6f84a;transform:rotate(-8deg);display:grid;place-items:center;color:#15120f;font-size:${s*0.5}px;line-height:.8;padding-top:${s*0.05}px">U?</div></div>`;
const og = `<style>${css}</style><div style="width:1200px;height:630px;position:relative;overflow:hidden;padding:64px 70px">
<div style="font-size:150px;line-height:.86;width:700px">I wanna know where <span style="color:#d6f84a">u</span> stand?</div>
<div style="position:absolute;right:-40px;top:70px;width:560px;height:500px;background:#ff5a47;border-radius:48px;transform:rotate(4deg)"></div>
<img class="s" src="${img('items/ironman.png')}" style="position:absolute;right:270px;top:110px;height:400px;transform:rotate(-8deg)">
<img class="s" src="${img('items/captain-america.png')}" style="position:absolute;right:30px;top:180px;width:270px;transform:rotate(9deg)">
<div style="position:absolute;right:225px;top:300px;width:110px;height:110px;border-radius:99px;background:#15120f;color:#d6f84a;font-size:58px;display:grid;place-items:center;transform:rotate(-8deg)">VS</div></div>`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const p = await b.newPage();
for (const [name, s, pad] of [['icon-192.png', 192, 0.72], ['icon-512.png', 512, 0.72], ['icon-maskable-512.png', 512, 0.56]]) {
  await p.setViewportSize({ width: s, height: s }); await p.setContent(icon(s, pad)); await p.screenshot({ path: root + 'public/' + name });
}
await p.setViewportSize({ width: 1200, height: 630 }); await p.setContent(og); await p.waitForTimeout(200); await p.screenshot({ path: root + 'public/og-card.png' });
await b.close();
