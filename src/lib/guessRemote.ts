import { useMutation, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { Id } from '../../convex/_generated/dataModel';
import { hasConvex } from '../store/account';

export type GuessAnswer = { questionId: string; guess: string };
export type GuessAboutMe = NonNullable<ReturnType<typeof useGuessesAboutMe>>[number];

// `hasConvex` never changes at runtime, so picking the hook once keeps the hook order stable.

/** Sends a finished round to the server, which scores it and pings the friend. */
export const useSubmitGuessRound: () => ((targetId: string, guesses: GuessAnswer[]) => Promise<unknown>) | null = hasConvex
  ? () => {
      const submit = useMutation(api.guesses.submit);
      return (targetId, guesses) => submit({ targetId: targetId as Id<'users'>, guesses });
    }
  : () => null;

/** Rounds friends played about the signed-in player. `undefined` while loading. */
export const useGuessesAboutMe = hasConvex
  ? (enabled: boolean) => useQuery(api.guesses.aboutMe, enabled ? {} : 'skip')
  : (_enabled: boolean) => [] as never[];

export const useMarkGuessesSeen: () => ((ids: string[]) => Promise<unknown>) | null = hasConvex
  ? () => {
      const mark = useMutation(api.guesses.markSeen);
      return (ids) => mark({ ids: ids as Id<'guessResults'>[] });
    }
  : () => null;
