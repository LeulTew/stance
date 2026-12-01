import { cardColors, duoExamples, faceLimit, heat, RANKING_PREVIEW_MAX } from '../components/CircleCardView';
import type { StanceQuestion } from '../types/stance';
import { optionArt } from './art';
import { loadAvatarImage } from './avatar';
import type { CircleCard, Person } from './circleCards';
import { capitalizePrompt, getInitials } from './format';
import { rememberReturn } from './share';

const W = 1080;
const H = 1350;
/** 1cqw in the on-screen card equals U pixels here, so both layouts share numbers. */
const U = W / 100;
const INK = '#15120f';
const D = '"Big Shoulders Display Variable", "Arial Narrow", sans-serif';
const S = '"Onest Variable", system-ui, sans-serif';
const VOLT = '#d6f84a';
const HOT = '#ff5a47';
const M = '"Martian Mono Variable", ui-monospace, monospace';

type Ctx = CanvasRenderingContext2D;

function fit(ctx: Ctx, text: string, font: (px: number) => string, start: number, min: number, maxW: number) {
  let px = start;
  ctx.font = font(px);
  while (ctx.measureText(text).width > maxW && px > min) ctx.font = font(--px);
  let t = text;
  while (ctx.measureText(t).width > maxW && t.length > 1) t = t.slice(0, -2) + '…';
  return t;
}

/** Breaks text into at most `maxLines` lines, shrinking the font first. */
function wrap(ctx: Ctx, text: string, font: (px: number) => string, start: number, min: number, maxW: number, maxLines: number) {
  for (let px = start; px >= min; px -= 2) {
    ctx.font = font(px);
    const words = text.split(/\s+/);
    const lines: string[] = [];
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (ctx.measureText(next).width <= maxW) line = next;
      else {
        if (line) lines.push(line);
        line = w;
      }
    }
    if (line) lines.push(line);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW)) return { lines, px };
  }
  ctx.font = font(min);
  return { lines: [fit(ctx, text, font, min, min, maxW)], px: min };
}

function squirclePath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (r <= 0 || w <= 0 || h <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  const maxR = Math.min(w, h) / 2;
  if (r >= maxR * 0.96) {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const c = Math.min(r * 1.18, maxR);
  const steps = 10;
  const n = 4;
  const pt = (cx: number, cy: number, sx: number, sy: number, t: number): [number, number] => {
    const a = Math.pow(Math.cos(t), 2 / n);
    const b = Math.pow(Math.sin(t), 2 / n);
    return [cx + sx * c * a, cy + sy * c * b];
  };
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  for (let i = 1; i <= steps; i++) {
    const [px, py] = pt(x + w - c, y + c, 1, -1, ((Math.PI / 2) * (steps - i)) / steps);
    ctx.lineTo(px, py);
  }
  ctx.lineTo(x + w, y + h - c);
  for (let i = 1; i <= steps; i++) {
    const [px, py] = pt(x + w - c, y + h - c, 1, 1, ((Math.PI / 2) * i) / steps);
    ctx.lineTo(px, py);
  }
  ctx.lineTo(x + c, y + h);
  for (let i = 1; i <= steps; i++) {
    const [px, py] = pt(x + c, y + h - c, -1, 1, ((Math.PI / 2) * (steps - i)) / steps);
    ctx.lineTo(px, py);
  }
  ctx.lineTo(x, y + c);
  for (let i = 1; i <= steps; i++) {
    const [px, py] = pt(x + c, y + c, -1, -1, ((Math.PI / 2) * i) / steps);
    ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  squirclePath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function face(ctx: Ctx, p: Person, cx: number, cy: number, d: number, img?: HTMLImageElement | null) {
  const r = d / 2;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(cx, cy, r + Math.max(d * 0.06, 4), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = p.color;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, cx - r, cy - r, d, d);
    ctx.restore();
    return;
  }
  ctx.fillStyle = INK;
  ctx.font = `800 ${d * 0.42}px ${D}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(getInitials(p.name, p.handle).toUpperCase(), cx, cy + d * 0.03);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function cardPeople(card: CircleCard): Person[] {
  if (card.kind === 'ranking') return card.rows.slice(0, 6).map((r) => r.person);
  if (card.kind === 'matrix') return card.people;
  if (card.kind === 'duo') return [card.a, card.b];
  return card.sides.slice(0, 4).flatMap((s) => s.people);
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const alpha = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

export async function renderCardPng(card: CircleCard, questionsById: Map<string, StanceQuestion>): Promise<Blob> {
  const avatarImages = new Map<string, HTMLImageElement | null>();
  const uniqueAvatars = new Map<string, { spec: string; color: string }>();
  for (const p of cardPeople(card)) {
    if (!p.avatar) continue;
    const key = `${p.avatar}|${p.color}`;
    if (!uniqueAvatars.has(key)) uniqueAvatars.set(key, { spec: p.avatar, color: p.color });
  }
  await Promise.all([
    ...[`800 100px ${D}`, `600 30px ${S}`, `500 24px ${M}`].map((f) => document.fonts.load(f).catch(() => null)),
    ...[...uniqueAvatars.entries()].map(async ([key, { spec, color }]) => {
      avatarImages.set(key, await loadAvatarImage(spec, color, 160));
    }),
  ]);
  const faceImg = (p: Person) => (p.avatar ? (avatarImages.get(`${p.avatar}|${p.color}`) ?? null) : null);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const { bg, fg } = cardColors(card);
  const pad = 6.5 * U;
  const inner = W - pad * 2;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Header and title.
  ctx.fillStyle = alpha(fg, 0.75);
  ctx.font = `600 ${2.9 * U}px ${M}`;
  ctx.fillText(fit(ctx, card.eyebrow.toUpperCase(), (px) => `600 ${px}px ${M}`, 2.9 * U, 20, inner * 0.7), pad, pad + 3 * U);
  ctx.textAlign = 'right';
  ctx.fillText('STANCE', W - pad, pad + 3 * U);
  ctx.textAlign = 'left';

  ctx.fillStyle = fg;
  const t = wrap(ctx, card.title.toUpperCase(), (px) => `800 ${px}px ${D}`, (card.title.length > 48 ? 7.6 : 9.6) * U, 44, inner, 3);
  let y = pad + 6 * U;
  for (const line of t.lines) {
    y += t.px * 0.92;
    ctx.fillText(line, pad, y);
  }
  y += 4 * U;
  const bottom = H - pad - 6 * U;

  // Footer.
  ctx.fillStyle = alpha(fg, 0.7);
  ctx.font = `500 ${2.6 * U}px ${M}`;
  ctx.fillText('where-u-stand.vercel.app', pad, H - pad);
  ctx.textAlign = 'right';
  ctx.fillText(new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), W - pad, H - pad);
  ctx.textAlign = 'left';

  if (card.kind === 'ranking') {
    const rows = card.rows.slice(0, RANKING_PREVIEW_MAX);
    const rowH = 11.4 * U;
    let ry = y + Math.max(0, (bottom - y - rows.length * rowH) / 2);
    rows.forEach((r, i) => {
      const cy = ry + rowH / 2;
      ctx.fillStyle = INK;
      ctx.font = `800 ${6 * U}px ${D}`;
      ctx.textAlign = 'center';
      ctx.fillText(String(i + 1), pad + 3 * U, cy + 2 * U);
      ctx.textAlign = 'left';
      face(ctx, r.person, pad + 13 * U, cy, 9 * U, faceImg(r.person));
      const nx = pad + 20 * U;
      const pctW = 17 * U;
      const nw = inner - 20 * U - pctW - 2.6 * U;
      ctx.font = `600 ${4.2 * U}px ${S}`;
      ctx.fillText(fit(ctx, r.person.name, (px) => `600 ${px}px ${S}`, 4.2 * U, 24, nw), nx, cy - 0.4 * U);
      rr(ctx, nx, cy + 1.4 * U, nw, 1.8 * U, 0.9 * U, 'rgba(21,18,15,0.16)');
      rr(ctx, nx, cy + 1.4 * U, Math.max(nw * (r.pct / 100), 1.8 * U), 1.8 * U, 0.9 * U, INK);
      ctx.font = `800 ${8 * U}px ${D}`;
      ctx.textAlign = 'right';
      ctx.fillText(`${r.pct}%`, W - pad, cy + 2.8 * U);
      ctx.textAlign = 'left';
      ry += rowH;
    });
    if (card.rows.length > rows.length) {
      ctx.fillStyle = 'rgba(21,18,15,0.7)';
      ctx.font = `600 ${3 * U}px ${S}`;
      ctx.fillText(`+${card.rows.length - rows.length} more in ur circle`, pad, bottom);
    }
  } else if (card.kind === 'matrix') {
    const n = card.people.length;
    const cell = Math.min(13, 76 / (n + 1)) * U;
    const gap = 1.2 * U;
    const size = (n + 1) * cell + n * gap;
    const ox = (W - size) / 2;
    const oy = y + Math.max(0, (bottom - 5 * U - y - size) / 2);
    card.people.forEach((p, i) => {
      const img = faceImg(p);
      face(ctx, p, ox + (i + 1) * (cell + gap) + cell / 2, oy + cell / 2, cell * 0.78, img);
      face(ctx, p, ox + cell / 2, oy + (i + 1) * (cell + gap) + cell / 2, cell * 0.78, img);
    });
    card.cells.forEach((row, i) =>
      row.forEach((c, j) => {
        const x = ox + (j + 1) * (cell + gap);
        const yy = oy + (i + 1) * (cell + gap);
        rr(ctx, x, yy, cell, cell, 2.4 * U, c ? heat(c.pct) : 'rgba(244,238,228,0.06)');
        if (i === j) return;
        ctx.fillStyle = c ? INK : 'rgba(244,238,228,0.35)';
        ctx.font = `800 ${cell * 0.42}px ${D}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c ? String(c.pct) : '·', x + cell / 2, yy + cell / 2 + cell * 0.03);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
      })
    );
    ctx.font = `600 ${2.6 * U}px ${M}`;
    let lx = pad;
    for (const [label, color] of [['SAME', VOLT], ['CLASH', HOT]] as const) {
      rr(ctx, lx, bottom - 2.7 * U, 3 * U, 3 * U, 0.8 * U, color);
      ctx.fillStyle = 'rgba(244,238,228,0.9)';
      ctx.fillText(label, lx + 4.4 * U, bottom);
      lx += 4.4 * U + ctx.measureText(label).width + 4 * U;
    }
  } else if (card.kind === 'duo') {
    const cy = y + 7.5 * U;
    face(ctx, card.a, pad + 7.5 * U, cy, 15 * U, faceImg(card.a));
    ctx.fillStyle = INK;
    ctx.font = `800 ${6 * U}px ${D}`;
    ctx.fillText('VS', pad + 18 * U, cy + 2 * U);
    face(ctx, card.b, pad + 34 * U, cy, 15 * U, faceImg(card.b));
    ctx.font = `800 ${24 * U}px ${D}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${card.pct}%`, W - pad, cy + 9 * U);
    ctx.textAlign = 'left';
    let sx = pad;
    const top = cy + 10.5 * U;
    const ph = 6.5 * U;
    for (const [n, label, color] of [[card.agreeOn.length, 'SAME', VOLT], [card.clashOn.length, 'CLASH', HOT]] as const) {
      ctx.font = `800 ${5 * U}px ${D}`;
      const nw = ctx.measureText(String(n)).width;
      ctx.font = `600 ${2.6 * U}px ${M}`;
      const lw = ctx.measureText(label).width;
      const w = 6 * U + nw + 1.5 * U + lw;
      rr(ctx, sx, top, w, ph, ph / 2, INK);
      ctx.fillStyle = color;
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${5 * U}px ${D}`;
      ctx.fillText(String(n), sx + 3 * U, top + ph / 2 + 0.2 * U);
      ctx.font = `600 ${2.6 * U}px ${M}`;
      ctx.fillText(label, sx + 3 * U + nw + 1.5 * U, top + ph / 2);
      ctx.textBaseline = 'alphabetic';
      sx += w + 2 * U;
    }
    ctx.font = `600 ${3.6 * U}px ${S}`;
    const ex = duoExamples(card, questionsById);
    const items = [...ex.agree.map((q) => ({ q, same: true })), ...ex.clash.map((q) => ({ q, same: false }))];
    const minTop = top + ph + 2.5 * U;
    const itemH = items.length ? Math.min(11.6 * U, (bottom - minTop + 2 * U) / items.length - 2 * U) : 11.6 * U;
    let iy = Math.max(minTop, bottom - items.length * (itemH + 2 * U) + 2 * U);
    for (const { q, same } of items) {
      rr(ctx, pad, iy, inner, itemH, 3 * U, 'rgba(21,18,15,0.12)');
      ctx.fillStyle = INK;
      ctx.fillText(fit(ctx, capitalizePrompt(q.question), (px) => `600 ${px}px ${S}`, 3.2 * U, 22, inner - 6 * U), pad + 3 * U, iy + 5 * U);
      const chips = same ? [`Both: ${card.a.stances[q.id]}`] : [`${card.a.short}: ${card.a.stances[q.id]}`, `${card.b.short}: ${card.b.stances[q.id]}`];
      const room = (inner - 6 * U - (chips.length - 1) * 1.5 * U) / chips.length;
      let cx = pad + 3 * U;
      for (const chip of chips) {
        const t = fit(ctx, chip, (px) => `500 ${px}px ${S}`, 3 * U, 20, room - 4 * U);
        const cw = ctx.measureText(t).width + 4 * U;
        rr(ctx, cx, iy + 6.4 * U, cw, 4.4 * U, 2.2 * U, 'rgba(21,18,15,0.14)');
        ctx.fillStyle = INK;
        ctx.fillText(t, cx + 2 * U, iy + 9.6 * U);
        cx += cw + 1.5 * U;
      }
      iy += itemH + 2 * U;
    }
  } else {
    const q = card.question;
    if (card.title !== capitalizePrompt(q.question)) {
      ctx.fillStyle = 'rgba(21,18,15,0.8)';
      const w = wrap(ctx, capitalizePrompt(q.question), (px) => `600 ${px}px ${S}`, 3.6 * U, 24, inner, 2);
      for (const line of w.lines) {
        y += w.px * 1.2;
        ctx.fillText(line, pad, y);
      }
    }
    const arts = optionArt(q);
    const sides = card.sides.slice(0, 4);
    const big = sides.length <= 2;
    const sideH = Math.min((big ? 26 : 20) * U, (bottom - y - 4 * U) / sides.length - 2.4 * U);
    const images = await Promise.all(sides.map((s) => (arts[q.options.indexOf(s.choice)] ? loadImage(arts[q.options.indexOf(s.choice)]!) : Promise.resolve(null))));
    const blockH = sides.length * (sideH + 2.4 * U) - 2.4 * U;
    let sy = y + Math.max(0, (bottom - y - blockH) / 2);
    sides.forEach((s, i) => {
      rr(ctx, pad, sy, inner, sideH, 4 * U, 'rgba(21,18,15,0.12)');
      ctx.save();
      squirclePath(ctx, pad, sy, inner, sideH, 4 * U);
      ctx.clip();
      ctx.fillStyle = 'rgba(21,18,15,0.14)';
      ctx.fillRect(pad, sy, inner * (s.people.length / card.total), sideH);
      ctx.restore();
      let tx = pad + 3 * U;
      const img = images[i];
      if (img) {
        const d = Math.min((big ? 15 : 11) * U, sideH - 4 * U);
        ctx.drawImage(img, tx, sy + (sideH - d) / 2, d, d);
        tx += d + 3 * U;
      }
      ctx.fillStyle = INK;
      const countW = 12 * U;
      ctx.fillText(fit(ctx, s.choice.toUpperCase(), (px) => `800 ${px}px ${D}`, (big ? 8 : 6.4) * U, 30, W - pad - 3 * U - countW - tx), tx, sy + sideH / 2 - 0.4 * U);
      const fd = (big ? 7.4 : 6.4) * U;
      const step = fd + 1.4 * U;
      // Same rule as the screen: whether the side has art, not whether the image loaded.
      const max = faceLimit(big, Boolean(arts[q.options.indexOf(s.choice)]));
      const extra = s.people.length > max ? s.people.length - (max - 1) : 0;
      const shown = extra ? s.people.slice(0, max - 1) : s.people;
      const fy = sy + sideH / 2 + 4.6 * U;
      shown.forEach((p, k) => face(ctx, p, tx + fd / 2 + k * step, fy, fd, faceImg(p)));
      if (extra) {
        ctx.fillStyle = INK;
        ctx.font = `600 ${2.8 * U}px ${M}`;
        ctx.textBaseline = 'middle';
        ctx.fillText(`+${extra}`, tx + shown.length * step, fy);
        ctx.textBaseline = 'alphabetic';
      }
      ctx.font = `800 ${(big ? 12 : 9) * U}px ${D}`;
      ctx.textAlign = 'right';
      ctx.fillText(String(s.people.length), W - pad - 3 * U, sy + sideH / 2 + (big ? 4 : 3) * U);
      ctx.textAlign = 'left';
      sy += sideH + 2.4 * U;
    });
  }

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('export failed'))), 'image/png'));
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Opens the share sheet with the image (Telegram, WhatsApp, Photos), or downloads it. */
export async function shareCardImage(blob: Blob, filename: string, text: string) {
  const file = new File([blob], filename, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    rememberReturn();
    await navigator.share({ files: [file], text });
    return 'shared' as const;
  }
  downloadBlob(blob, filename);
  return 'downloaded' as const;
}
