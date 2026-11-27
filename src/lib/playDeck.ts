import { CATEGORY_ORDER } from '../theme/palette';
import type { CuratedPack, FriendRecord, StanceQuestion, VerdictComparison } from '../types/stance';
import { computeComparison } from './insights';

export interface PlayNavigationState {
  /** Stack of visited question indices; top equals questions.length when the deck is finished. */
  history: number[];
  /** True when at least one card was unpicked on open so already-chosen cards are skipped forward. */
  autoSkipAnswered: boolean;
}

/**
 * Initializes deck navigation: starts on the first unpicked question with auto-skip enabled,
 * or falls back to sequential replay from 0 when every card in the deck already has a pick.
 */
export function createPlayNavigation(
  questions: ReadonlyArray<Pick<StanceQuestion, 'id'>>,
  stances: Readonly<Record<string, unknown>>
): PlayNavigationState {
  if (questions.length === 0) {
    return { history: [0], autoSkipAnswered: false };
  }
  const firstUnanswered = questions.findIndex((q) => !stances[q.id]);
  if (firstUnanswered === -1) {
    return { history: [0], autoSkipAnswered: false };
  }
  return { history: [firstUnanswered], autoSkipAnswered: true };
}

/**
 * Advances to the next card (skipping already-chosen cards when autoSkipAnswered is enabled),
 * or moves to questions.length (deck complete) when none remain ahead.
 */
export function advancePlayNavigation(
  state: PlayNavigationState,
  questions: ReadonlyArray<Pick<StanceQuestion, 'id'>>,
  stances: Readonly<Record<string, unknown>>
): PlayNavigationState {
  const current = state.history[state.history.length - 1] ?? 0;
  if (current >= questions.length) return state;

  let next = questions.length;
  if (!state.autoSkipAnswered) {
    next = current + 1;
  } else {
    for (let i = current + 1; i < questions.length; i++) {
      if (!stances[questions[i].id]) {
        next = i;
        break;
      }
    }
  }
  return { ...state, history: [...state.history, next] };
}

/** Steps back to the previously visited card in this session without landing on skipped cards. */
export function rewindPlayNavigation(state: PlayNavigationState): PlayNavigationState {
  if (state.history.length <= 1) return state;
  return { ...state, history: state.history.slice(0, -1) };
}

export function currentPlayIndex(state: PlayNavigationState): number {
  return state.history[state.history.length - 1] ?? 0;
}

export function canRewindPlay(state: PlayNavigationState): boolean {
  return state.history.length > 1;
}

/** Jumps directly to `targetIndex` (clamped cleanly within valid deck bounds). */
export function jumpToPlayIndex(
  state: PlayNavigationState,
  targetIndex: number,
  questions: ReadonlyArray<Pick<StanceQuestion, 'id'>>
): PlayNavigationState {
  if (questions.length === 0) return state;
  const clamped = Math.max(0, Math.min(targetIndex, questions.length - 1));
  const current = currentPlayIndex(state);
  if (clamped === current) return state;
  return { ...state, history: [...state.history, clamped] };
}

/**
 * Selects top accepted friends who have completed every card in `questions` (`ids`) and share
 * at least one pick, hiding partial overlap (such as Quick 15 cards inside a category deck)
 * so incomplete progress never shows a misleading percentage.
 */
export function selectDeckDoneMatches({
  friends,
  myStances,
  questionPool,
  questions,
  limit = 3,
}: {
  friends: ReadonlyArray<FriendRecord>;
  myStances: Readonly<Record<string, string>>;
  questionPool: ReadonlyArray<StanceQuestion>;
  questions: ReadonlyArray<StanceQuestion>;
  limit?: number;
}): Array<{ f: FriendRecord; c: VerdictComparison }> {
  if (questions.length === 0) return [];
  const ids = questions.map((q) => q.id);
  const pool = [...questionPool];

  return friends
    .filter((f) => f.status === 'accepted' && ids.every((id) => Boolean(f.stances[id])))
    .map((f) => ({
      f,
      c: computeComparison({
        myStances,
        targetName: f.profile.displayName,
        targetHandle: f.profile.handle,
        targetColor: f.profile.monogramColor,
        targetStances: f.stances,
        questionPool: pool,
        focusQuestionIds: ids,
      }),
    }))
    .filter((m) => m.c.overlapCount > 0)
    .sort((a, b) => b.c.matchPercent - a.c.matchPercent)
    .slice(0, limit);
}

/** Routes from a finished deck's match row to the friend breakdown matching that deck scope. */
export function deckComparePath(
  deckId: string,
  deckTitle: string,
  handle: string,
  packs: ReadonlyArray<Pick<CuratedPack, 'id'>>
): string {
  if (packs.some((p) => p.id === deckId)) {
    return `/friends/${handle}?pack=${encodeURIComponent(deckId)}`;
  }
  if (deckId === 'friends-custom') {
    return `/friends/${handle}?pack=custom`;
  }
  if (deckId.startsWith('cat-') || (CATEGORY_ORDER as readonly string[]).includes(deckTitle)) {
    return `/friends/${handle}?cat=${encodeURIComponent(deckTitle)}`;
  }
  return `/compare/${handle}`;
}
