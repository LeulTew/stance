import type { CustomStack, StanceQuestion } from '../types/stance';

/** Same limits as the database, so nothing the app accepts can be refused by the server. */
export const CHOICE_MAX = 120;
export const QUESTION_MIN = 4;
export const QUESTION_MAX = 180;
/** Ids of player-made questions. Built-in ids (Q001…) can never be replaced by a link. */
export const QUESTION_ID = /^(Q[0-9]{3}|C[0-9A-Z]{4,32})$/;
export const CUSTOM_ID = /^C[0-9A-Z]{4,32}$/;
export const CUSTOM_ART_TOKEN = /^(obj|item):[a-z0-9-]{1,40}$/;
export const STACK_ID = /^S[0-9A-Z]{4,32}$/;
export const STACK_NAME_MIN = 2;
export const STACK_NAME_MAX = 48;
export const STACK_MIN_CARDS = 2;
export const STACK_MAX_CARDS = 15;
export const SIDE_IMAGE_MAX = 90_000;
export const TOTAL_IMAGE_MAX = 300_000;
const DATA_IMAGE_URL = /^data:image\/(png|jpeg|webp);base64,/;

export function newStackId(): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '')
      : (Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^0-9a-z]/gi, '').padEnd(16, '0');
  return `S${rand.slice(0, 16).toUpperCase()}`;
}

export function isValidChoice(choice: unknown): choice is string {
  return typeof choice === 'string' && choice.trim().length > 0 && choice.length <= CHOICE_MAX;
}

export function isValidCustomQuestion(q: unknown): q is StanceQuestion {
  if (!q || typeof q !== 'object') return false;
  const x = q as Partial<StanceQuestion>;
  if (typeof x.id !== 'string' || !CUSTOM_ID.test(x.id)) return false;
  if (typeof x.question !== 'string' || x.question.trim().length < QUESTION_MIN || x.question.length > QUESTION_MAX) return false;
  if (!Array.isArray(x.options) || x.options.length < 2 || x.options.length > 4) return false;
  if (!x.options.every(isValidChoice)) return false;
  if (new Set(x.options.map((o) => o.trim().toLowerCase())).size !== x.options.length) return false;
  if (typeof x.category !== 'string' || x.category.length > 60) return false;
  if (
    x.optionArtIds !== undefined &&
    (!Array.isArray(x.optionArtIds) ||
      x.optionArtIds.length > x.options.length ||
      !x.optionArtIds.every((id) => id === null || (typeof id === 'string' && CUSTOM_ART_TOKEN.test(id))))
  ) {
    return false;
  }
  if (
    x.optionImages !== undefined &&
    (!Array.isArray(x.optionImages) ||
      x.optionImages.length > x.options.length ||
      !x.optionImages.every(
        (img) => img === null || (typeof img === 'string' && DATA_IMAGE_URL.test(img) && img.length <= SIDE_IMAGE_MAX)
      ))
  ) {
    return false;
  }
  if (x.customImageUrl !== undefined && (typeof x.customImageUrl !== 'string' || !DATA_IMAGE_URL.test(x.customImageUrl) || x.customImageUrl.length > TOTAL_IMAGE_MAX)) {
    return false;
  }
  const sideTotal = (x.optionImages ?? []).reduce((sum, img) => sum + (img ? img.length : 0), 0);
  if ((x.customImageUrl?.length ?? 0) + sideTotal > TOTAL_IMAGE_MAX) return false;
  return true;
}

export function isValidCustomStack(s: unknown): s is CustomStack {
  if (!s || typeof s !== 'object') return false;
  const x = s as Partial<CustomStack>;
  if (typeof x.id !== 'string' || !STACK_ID.test(x.id)) return false;
  if (typeof x.name !== 'string') return false;
  const name = x.name.trim();
  if (name.length < STACK_NAME_MIN || name.length > STACK_NAME_MAX) return false;
  if (!Array.isArray(x.questionIds) || x.questionIds.length < 1 || x.questionIds.length > STACK_MAX_CARDS) return false;
  if (!x.questionIds.every((id) => typeof id === 'string' && QUESTION_ID.test(id))) return false;
  if (new Set(x.questionIds).size !== x.questionIds.length) return false;
  if (typeof x.createdAt !== 'number' || !Number.isFinite(x.createdAt)) return false;
  if (typeof x.updatedAt !== 'number' || !Number.isFinite(x.updatedAt)) return false;
  return true;
}

