import { createAvatar } from '@dicebear/core';
import * as botttsNeutral from '@dicebear/bottts-neutral';
import * as loreleiNeutral from '@dicebear/lorelei-neutral';
import * as pixelArtNeutral from '@dicebear/pixel-art-neutral';
import * as thumbs from '@dicebear/thumbs';

export type AvatarStyleId = 'thumbs' | 'bottts' | 'lorelei' | 'pixel';

export interface AvatarStyleMeta {
  id: AvatarStyleId;
  label: string;
  tagline: string;
}

export const AVATAR_STYLES: readonly AvatarStyleMeta[] = [
  { id: 'thumbs', label: 'Thumbs', tagline: 'Wild shapes' },
  { id: 'bottts', label: 'Bots', tagline: 'Arcade bots' },
  { id: 'lorelei', label: 'Sketch', tagline: 'Ink portraits' },
  { id: 'pixel', label: '8-Bit', tagline: 'Retro grid' },
];

export const AVATAR_SPEC = /^(thumbs|bottts|lorelei|pixel):[a-z0-9_-]{1,24}$/;

const SEED_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SEED_LENGTH = 6;
const DEFAULT_BG_HEX = 'd6f84a';
const MAX_CACHE = 250;

const uriCache = new Map<string, string>();
const imageCache = new Map<string, HTMLImageElement>();
const inflightImages = new Map<string, Promise<HTMLImageElement | null>>();

function randomIndex(max: number): number {
  if (max <= 1) return 0;
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const limit = Math.floor(256 / max) * max;
    const buf = new Uint8Array(1);
    while (true) {
      cryptoObj.getRandomValues(buf);
      if (buf[0] < limit) return buf[0] % max;
    }
  }
  return Math.floor(Math.random() * max);
}

function cleanHex(raw?: string | null): string {
  if (typeof raw !== 'string') return DEFAULT_BG_HEX;
  const hex = raw.trim().replace(/^#+/, '').toLowerCase();
  if (/^[0-9a-f]{6}$/.test(hex)) return hex;
  if (/^[0-9a-f]{3}$/.test(hex)) {
    return `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  }
  return DEFAULT_BG_HEX;
}

function lruGet<K, V>(cache: Map<K, V>, key: K): V | undefined {
  const value = cache.get(key);
  if (value === undefined) return undefined;
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function lruSet<K, V>(cache: Map<K, V>, key: K, value: V, max = MAX_CACHE): void {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= max) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function buildAvatarDataUri(style: AvatarStyleId, seed: string, bgHex: string, size: number): string {
  const options = { seed, size, backgroundColor: [bgHex] };
  switch (style) {
    case 'thumbs':
      return createAvatar(thumbs, options).toDataUri();
    case 'bottts':
      return createAvatar(botttsNeutral, options).toDataUri();
    case 'lorelei':
      return createAvatar(loreleiNeutral, options).toDataUri();
    case 'pixel':
      return createAvatar(pixelArtNeutral, options).toDataUri();
  }
}

/** Parses and validates a persisted avatar spec string (`style:seed`). */
export function parseAvatarSpec(raw?: string | null): { style: AvatarStyleId; seed: string } | null {
  if (typeof raw !== 'string' || !AVATAR_SPEC.test(raw)) return null;
  const sep = raw.indexOf(':');
  return {
    style: raw.slice(0, sep) as AvatarStyleId,
    seed: raw.slice(sep + 1),
  };
}

/** Formats a style id and sanitized seed into a valid avatar spec, falling back to a random seed. */
export function formatAvatarSpec(style: AvatarStyleId, seed: string): string {
  const cleaned = seed
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);
  return `${style}:${cleaned || randomAvatarSeed()}`;
}

/** Generates a 6-character alphanumeric seed for DiceBear avatars. */
export function randomAvatarSeed(): string {
  let out = '';
  for (let i = 0; i < SEED_LENGTH; i++) {
    out += SEED_CHARS[randomIndex(SEED_CHARS.length)];
  }
  return out;
}

/** Generates a random avatar spec for the given style or a randomly chosen style. */
export function randomAvatarSpec(style?: AvatarStyleId): string {
  const chosen = style ?? AVATAR_STYLES[randomIndex(AVATAR_STYLES.length)].id;
  return `${chosen}:${randomAvatarSeed()}`;
}

/** Picks a random color swatch from the provided palette list. */
export function pickRandomSwatch(swatches: readonly string[]): string {
  if (swatches.length === 0) return `#${DEFAULT_BG_HEX}`;
  return swatches[randomIndex(swatches.length)];
}

/** Renders an avatar spec into a memoized SVG data URI, or null if the spec is invalid. */
export function renderAvatarDataUri(spec: string, bgColor: string, size = 128): string | null {
  const parsed = parseAvatarSpec(spec);
  if (!parsed) return null;

  const hex = cleanHex(bgColor);
  const safeSize = Number.isFinite(size) && size > 0 ? Math.round(size) : 128;
  const key = `${parsed.style}:${parsed.seed}|${hex}|${safeSize}`;

  const cached = lruGet(uriCache, key);
  if (cached !== undefined) return cached;

  const uri = buildAvatarDataUri(parsed.style, parsed.seed, hex, safeSize);
  lruSet(uriCache, key, uri);
  return uri;
}

/** Loads and caches an HTMLImageElement from an avatar spec for canvas rendering. */
export function loadAvatarImage(spec: string, bgColor: string, size = 128): Promise<HTMLImageElement | null> {
  const parsed = parseAvatarSpec(spec);
  if (!parsed || typeof Image === 'undefined') return Promise.resolve(null);

  const hex = cleanHex(bgColor);
  const safeSize = Number.isFinite(size) && size > 0 ? Math.round(size) : 128;
  const key = `${parsed.style}:${parsed.seed}|${hex}|${safeSize}`;

  const cached = lruGet(imageCache, key);
  if (cached !== undefined) return Promise.resolve(cached);

  const pending = inflightImages.get(key);
  if (pending) return pending;

  const uri = renderAvatarDataUri(spec, hex, safeSize);
  if (!uri) return Promise.resolve(null);

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        if ((img.naturalWidth || img.width) > 0) {
          lruSet(imageCache, key, img);
          resolve(img);
        } else {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = uri;
    } catch {
      resolve(null);
    }
  }).finally(() => {
    inflightImages.delete(key);
  });

  inflightImages.set(key, promise);
  return promise;
}
