import { CATEGORY_ORDER, tone } from '../theme/palette';
import type { CuratedPack, QuestionCategory, StanceQuestion } from '../types/stance';

export type PackFilterId = string;
export type CategoryFilterId = 'all' | QuestionCategory;

export interface PackScope {
  id: PackFilterId;
  label: string;
  questionIds: string[];
}

export interface CategoryScope {
  id: CategoryFilterId;
  label: string;
  color: string;
  questions: StanceQuestion[];
}

/** Builds ordered pack scopes: All (default), curated packs, and custom friend questions when present. */
export function buildPackScopes(
  packs: CuratedPack[],
  allQuestions: StanceQuestion[],
  customQuestions: StanceQuestion[]
): PackScope[] {
  const scopes: PackScope[] = [
    { id: 'all', label: 'All', questionIds: allQuestions.map((q) => q.id) },
    ...packs.map((p) => ({ id: p.id, label: p.name, questionIds: p.questionIds })),
  ];
  if (customQuestions.length > 0) {
    scopes.push({ id: 'custom', label: 'From ur friends', questionIds: customQuestions.map((q) => q.id) });
  }
  return scopes;
}

/** Returns questions belonging to the selected pack, falling back to allQuestions for unknown IDs. */
export function questionsInPack(
  packId: PackFilterId,
  packs: CuratedPack[],
  allQuestions: StanceQuestion[],
  customQuestions: StanceQuestion[]
): StanceQuestion[] {
  if (packId === 'all') return allQuestions;
  if (packId === 'custom') return customQuestions;
  const pack = packs.find((p) => p.id === packId);
  if (!pack) return allQuestions;
  const byId = new Map(allQuestions.map((q) => [q.id, q]));
  return pack.questionIds.map((id) => byId.get(id)).filter((q): q is StanceQuestion => Boolean(q));
}

/** Builds category filter tabs for a question slice, always starting with "All". */
export function buildCategoryScopes(questions: StanceQuestion[]): CategoryScope[] {
  const scopes: CategoryScope[] = [{ id: 'all', label: 'All', color: '', questions }];
  for (const cat of [...CATEGORY_ORDER, 'Custom' as const]) {
    const items = questions.filter((q) => q.category === cat);
    if (items.length > 0) {
      const t = tone(cat);
      scopes.push({ id: cat, label: t.short, color: t.bg, questions: items });
    }
  }
  return scopes;
}

/** Validates a pack ID against available scopes, defaulting to 'all'. */
export function normalizePackFilter(raw: string | null | undefined, scopes: PackScope[]): PackFilterId {
  if (!raw) return 'all';
  return scopes.some((s) => s.id === raw) ? raw : 'all';
}

/** Validates a category ID against available category scopes in the active pack, defaulting to 'all'. */
export function normalizeCategoryFilter(raw: string | null | undefined, scopes: CategoryScope[]): CategoryFilterId {
  if (!raw) return 'all';
  const match = scopes.find((s) => s.id === raw);
  return match ? match.id : 'all';
}
