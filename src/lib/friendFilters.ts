import { CATEGORY_ORDER, tone } from '../theme/palette';
import type { CuratedPack, QuestionCategory, StanceQuestion } from '../types/stance';

export type PackFilterId = string;
export type CategoryFilterId = 'all' | QuestionCategory;
export type StanceMapLike = Readonly<Record<string, unknown>>;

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

/** True when at least one participant has an answer recorded for the question. */
export function hasAnyAnswer(questionId: string, stanceSets: ReadonlyArray<StanceMapLike>): boolean {
  return stanceSets.some((set) => Boolean(set[questionId]));
}

/**
 * Builds ordered pack scopes starting with 'All packs'.
 * When stanceSets is passed, only includes packs where at least one participant has answered >= 1 card.
 */
export function buildPackScopes(
  packs: CuratedPack[],
  allQuestions: StanceQuestion[],
  customQuestions: StanceQuestion[],
  stanceSets?: ReadonlyArray<StanceMapLike>
): PackScope[] {
  const candidates: PackScope[] = packs.map((p) => ({
    id: p.id,
    label: p.name,
    questionIds: p.questionIds,
  }));
  if (customQuestions.length > 0) {
    candidates.push({
      id: 'custom',
      label: 'From ur friends',
      questionIds: customQuestions.map((q) => q.id),
    });
  }

  const visible = stanceSets
    ? candidates.filter((scope) => scope.questionIds.some((id) => hasAnyAnswer(id, stanceSets)))
    : candidates;

  return [{ id: 'all', label: 'All packs', questionIds: allQuestions.map((q) => q.id) }, ...visible];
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

/**
 * Builds category filter options for a question slice, always starting with 'All categories'.
 * When stanceSets is passed, omits categories where every participant has 0 answers.
 */
export function buildCategoryScopes(
  questions: StanceQuestion[],
  stanceSets?: ReadonlyArray<StanceMapLike>
): CategoryScope[] {
  const scopes: CategoryScope[] = [{ id: 'all', label: 'All categories', color: '', questions }];
  for (const cat of [...CATEGORY_ORDER, 'Custom' as const]) {
    const items = questions.filter((q) => q.category === cat);
    if (items.length === 0) continue;
    if (stanceSets && !items.some((q) => hasAnyAnswer(q.id, stanceSets))) continue;
    const t = tone(cat);
    scopes.push({ id: cat, label: t.short, color: t.bg, questions: items });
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

export interface ResolvedFriendScope {
  packScopes: PackScope[];
  activePack: PackFilterId;
  packQuestions: StanceQuestion[];
  categoryScopes: CategoryScope[];
  activeCat: CategoryFilterId;
  scopedQuestions: StanceQuestion[];
  scopedIds: string[];
}

/** Resolves validated pack/category filter scopes and the active question subset in one pass. */
export function resolveFriendScope({
  rawPack,
  rawCat,
  packs,
  allQuestions,
  customQuestions,
  stanceSets,
}: {
  rawPack: string | null | undefined;
  rawCat: string | null | undefined;
  packs: CuratedPack[];
  allQuestions: StanceQuestion[];
  customQuestions: StanceQuestion[];
  stanceSets?: ReadonlyArray<StanceMapLike>;
}): ResolvedFriendScope {
  const packScopes = buildPackScopes(packs, allQuestions, customQuestions, stanceSets);
  const activePack = normalizePackFilter(rawPack, packScopes);
  const packQuestions = questionsInPack(activePack, packs, allQuestions, customQuestions);
  const categoryScopes = buildCategoryScopes(packQuestions, stanceSets);
  const activeCat = normalizeCategoryFilter(rawCat, categoryScopes);
  const scopedQuestions =
    activeCat === 'all' ? packQuestions : (categoryScopes.find((s) => s.id === activeCat)?.questions ?? packQuestions);
  const scopedIds = scopedQuestions.map((q) => q.id);

  return {
    packScopes,
    activePack,
    packQuestions,
    categoryScopes,
    activeCat,
    scopedQuestions,
    scopedIds,
  };
}
