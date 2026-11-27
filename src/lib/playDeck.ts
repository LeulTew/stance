import type { StanceQuestion } from '../types/stance';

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
