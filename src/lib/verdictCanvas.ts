import type { VerdictComparison } from '../types/stance';
import { loadAvatarImage } from './avatar';
import { capitalizePrompt } from './format';

const INK = '#15120f';
const BONE = '#f4eee4';
const VOLT = '#d6f84a';
const DUST = '#ada395';
const D = '"Big Shoulders Display Variable", "Arial Narrow", sans-serif';
const S = '"Onest Variable", system-ui, sans-serif';
const M = '"Martian Mono Variable", ui-monospace, monospace';

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Shrinks text until it fits, then clips with an ellipsis as a last resort. */
function fit(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, start: number, min: number, maxW: number) {
  let px = start;
  ctx.font = font(px);
  while (ctx.measureText(text).width > maxW && px > min) ctx.font = font(--px);
  let t = text;
  while (ctx.measureText(t).width > maxW && t.length > 1) t = t.slice(0, -2) + '…';
  return t;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '?';
}

function avatar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  name: string,
  img?: HTMLImageElement | null
) {
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(x, y, r + 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  if (img) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
    ctx.restore();
    return;
  }
  ctx.fillStyle = INK;
  ctx.font = `800 ${r * 0.9}px ${D}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials(name), x, y + r * 0.06);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

export async function renderVerdictPngBlob(params: {
  myName: string;
  myHandle: string;
  myColor?: string;
  myAvatar?: string;
  comparison: VerdictComparison;
}): Promise<Blob> {
  const c = params.comparison;
  const myColor = params.myColor ?? BONE;
  const [, myImg, targetImg] = await Promise.all([
    Promise.all([`800 100px ${D}`, `600 30px ${S}`, `500 24px ${M}`].map((f) => document.fonts.load(f).catch(() => null))),
    params.myAvatar ? loadAvatarImage(params.myAvatar, myColor, 160) : Promise.resolve(null),
    c.targetAvatar ? loadAvatarImage(c.targetAvatar, c.targetColor, 160) : Promise.resolve(null),
  ]);

  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = BONE;
  ctx.font = `800 92px ${D}`;
  ctx.fillText('I WANNA KNOW WHERE', 80, 190);
  ctx.fillText('U STAND?', 80, 280);
  ctx.fillStyle = VOLT;
  ctx.fillText('U', 80, 280);

  // Volt verdict block with halftone.
  const bx = 60;
  const by = 360;
  const bw = W - 120;
  const bh = 880;
  ctx.save();
  rr(ctx, bx, by, bw, bh, 56);
  ctx.fillStyle = VOLT;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = 'rgba(21,18,15,0.14)';
  for (let y = by; y < by + bh; y += 22) for (let x = bx; x < bx + bw; x += 22) ctx.fillRect(x, y, 3, 3);
  ctx.restore();

  avatar(ctx, bx + 110, by + 110, 52, myColor, params.myName, myImg);
  ctx.fillStyle = INK;
  ctx.font = `800 52px ${D}`;
  ctx.fillText('VS', bx + 190, by + 128);
  avatar(ctx, bx + 330, by + 110, 52, c.targetColor, c.targetName, targetImg);

  ctx.fillStyle = INK;
  ctx.font = `800 440px ${D}`;
  ctx.fillText(`${c.matchPercent}%`, bx + 40, by + 560);

  ctx.save();
  ctx.translate(bx + 70, by + 700);
  ctx.rotate(-0.1);
  const stamp = fit(ctx, c.verdictStamp.toUpperCase(), (px) => `800 ${px}px ${D}`, 76, 44, bw - 160);
  const sw = ctx.measureText(stamp).width + 48;
  ctx.lineWidth = 7;
  ctx.strokeStyle = INK;
  rr(ctx, 0, -72, sw, 96, 18);
  ctx.stroke();
  ctx.fillText(stamp, 24, 4);
  ctx.restore();

  ctx.font = `600 34px ${S}`;
  ctx.fillText(fit(ctx, c.verdictNote, (px) => `600 ${px}px ${S}`, 34, 26, bw - 100), bx + 50, by + 820);

  // Breakdown rows.
  const rows = [
    ...c.sameWavelength.slice(0, 3).map((r) => ({ ...r, same: true })),
    ...c.instantWarZone.slice(0, 3).map((r) => ({ ...r, same: false })),
  ].slice(0, 5);
  let y = by + bh + 70;
  const them = c.targetName.split(' ')[0];
  for (const r of rows) {
    rr(ctx, 60, y, W - 120, 104, 28);
    ctx.fillStyle = '#1f1b17';
    ctx.fill();
    ctx.fillStyle = r.same ? VOLT : '#ff5a47';
    rr(ctx, 84, y + 32, 40, 40, 10);
    ctx.fill();
    ctx.fillStyle = BONE;
    ctx.fillText(fit(ctx, capitalizePrompt(r.question.question), (px) => `600 ${px}px ${S}`, 30, 22, 560), 150, y + 48);
    ctx.fillStyle = DUST;
    const line = r.same ? `Both: ${r.myChoice}` : `U: ${r.myChoice}  ·  ${them}: ${r.theirChoice}`;
    ctx.fillText(fit(ctx, line, (px) => `500 ${px}px ${S}`, 26, 18, 820), 150, y + 84);
    y += 122;
  }

  ctx.fillStyle = DUST;
  ctx.font = `500 24px ${M}`;
  ctx.fillText(`${c.sameWavelength.length} SAME  /  ${c.instantWarZone.length} WAR ZONE`, 80, H - 90);
  ctx.textAlign = 'right';
  ctx.fillText(`@${params.myHandle}`, W - 80, H - 90);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('export failed'))), 'image/png'));
}
