import type { StanceQuestion } from '../types/stance';

/** Same limits as the database, so nothing the app accepts can be refused by the server. */
export const CHOICE_MAX = 120;
export const QUESTION_MIN = 4;
export const QUESTION_MAX = 180;
/** Ids of player-made questions. Built-in ids (Q001…) can never be replaced by a link. */
export const CUSTOM_ID = /^C[0-9A-Z]{4,32}$/;
export const CUSTOM_ART_TOKEN = /^(obj|item):[a-z0-9-]{1,40}$/;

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
  if (x.customImageUrl !== undefined && (typeof x.customImageUrl !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(x.customImageUrl) || x.customImageUrl.length > 300_000)) return false;
  return true;
}

