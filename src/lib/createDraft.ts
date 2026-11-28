import { TONES } from '../theme/palette';
import type { HeatLevel, QuestionCategory } from '../types/stance';
import { resolveArtToken } from './art';
import { getRuntime } from './runtime';

export interface CreateDraft {
  text: string;
  opts: string[];
  both: boolean;
  neither: boolean;
  cat: QuestionCategory;
  heat: HeatLevel;
  badge: string;
  optionArtIds: Array<string | null>;
  myPick: string | null;
}

const VALID_HEATS = new Set<HeatLevel>(['Chill', 'Debate', 'War Zone']);

function sanitizeToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  return resolveArtToken(raw) ? raw : null;
}

function sanitizeDraft(raw: unknown): CreateDraft | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.text !== 'string' || !Array.isArray(obj.opts)) return null;

  const opts = obj.opts.filter((o): o is string => typeof o === 'string').slice(0, 4);
  while (opts.length < 2) opts.push('');

  const cat: QuestionCategory =
    typeof obj.cat === 'string' && Object.hasOwn(TONES, obj.cat)
      ? (obj.cat as QuestionCategory)
      : 'Custom';

  const heat: HeatLevel =
    typeof obj.heat === 'string' && VALID_HEATS.has(obj.heat as HeatLevel)
      ? (obj.heat as HeatLevel)
      : 'Debate';

  const badge = sanitizeToken(obj.badge) ?? 'obj:fire';
  const optionArtIds = Array.isArray(obj.optionArtIds)
    ? obj.optionArtIds.slice(0, 4).map(sanitizeToken)
    : [];

  const myPick =
    typeof obj.myPick === 'string' && !obj.myPick.startsWith('data:')
      ? obj.myPick
      : null;

  return {
    text: obj.text,
    opts,
    both: Boolean(obj.both),
    neither: Boolean(obj.neither),
    cat,
    heat,
    badge,
    optionArtIds,
    myPick,
  };
}

/** Returns the sessionStorage key scoped to the active runtime namespace. */
export function draftStorageKey(): string {
  return `stance_create_draft:${getRuntime().authNamespace ?? 'web'}`;
}

/** Loads and validates any persisted create-page draft from sessionStorage. */
export function loadCreateDraft(): CreateDraft | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(draftStorageKey());
    if (!raw) return null;
    return sanitizeDraft(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Persists a sanitized create-page draft without storing base64 image blobs. */
export function saveCreateDraft(draft: CreateDraft): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const clean = sanitizeDraft(draft);
    if (!clean) return;
    sessionStorage.setItem(draftStorageKey(), JSON.stringify(clean));
  } catch {
    // storage can be blocked in private webviews
  }
}

/** Clears the active runtime-scoped create-page draft from sessionStorage. */
export function clearCreateDraft(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(draftStorageKey());
  } catch {
    // storage can be blocked in private webviews
  }
}
