import { describe, expect, it } from 'vitest';
import packsData from '../src/data/packs.json';
import questionsData from '../src/data/questions.json';
import {
  advancePlayNavigation,
  canRewindPlay,
  createPlayNavigation,
  currentPlayIndex,
  deckComparePath,
  jumpToPlayIndex,
  rewindPlayNavigation,
  selectDeckDoneMatches,
} from '../src/lib/playDeck';
import type { CuratedPack, FriendRecord, StanceQuestion } from '../types/stance';

const packs = packsData as CuratedPack[];
const allQuestions = questionsData as StanceQuestion[];
const byId = new Map(allQuestions.map((q) => [q.id, q]));

describe('playDeck navigation auto-skip', () => {
  it('auto-skips cards already chosen in Quick 15 when playing Closest Friends', () => {
    const quick = packs.find((p) => p.id === 'quick-15')!;
    const closest = packs.find((p) => p.id === 'closest-friends')!;
    const closestQs = closest.questionIds.map((id) => byId.get(id)!);

    // Closest Friends starts with: [0] Q084 (in Quick 15), [1] Q086, [2] Q087, [3] Q085 (in Quick 15), [4] Q089...
    const stances: Record<string, string> = Object.fromEntries(
      quick.questionIds.map((id) => [id, byId.get(id)!.options[0]])
    );

    let nav = createPlayNavigation(closestQs, stances);
    expect(nav.autoSkipAnswered).toBe(true);
    // [0] Q084 already chosen -> starts on [1] Q086, and Back is disabled on first card.
    expect(currentPlayIndex(nav)).toBe(1);
    expect(canRewindPlay(nav)).toBe(false);

    // Pick [1] Q086 -> goes to [2] Q087
    stances[closestQs[1].id] = closestQs[1].options[0];
    nav = advancePlayNavigation(nav, closestQs, stances);
    expect(currentPlayIndex(nav)).toBe(2);
    expect(canRewindPlay(nav)).toBe(true);

    // Pick [2] Q087 -> auto-skips [3] Q085 (already chosen in Quick 15) and lands directly on [4] Q089
    stances[closestQs[2].id] = closestQs[2].options[0];
    nav = advancePlayNavigation(nav, closestQs, stances);
    expect(currentPlayIndex(nav)).toBe(4);

    // Rewinding from [4] pops back to [2] Q087 without landing on skipped [3] Q085
    nav = rewindPlayNavigation(nav);
    expect(currentPlayIndex(nav)).toBe(2);

    // Changing [2] again still auto-skips [3] Q085
    nav = advancePlayNavigation(nav, closestQs, stances);
    expect(currentPlayIndex(nav)).toBe(4);

    // Picking all remaining unanswered cards finishes cleanly on questions.length
    for (let i = 4; i < closestQs.length; i++) {
      stances[closestQs[i].id] = closestQs[i].options[0];
      nav = advancePlayNavigation(nav, closestQs, stances);
    }
    expect(currentPlayIndex(nav)).toBe(closestQs.length);
  });

  it('auto-skips to deck completion immediately when the last remaining card in a pack is answered', () => {
    const fandom = packs.find((p) => p.id === 'fandom-anime')!;
    const fandomQs = fandom.questionIds.map((id) => byId.get(id)!);
    const stances: Record<string, string> = {};
    for (let i = 0; i < fandomQs.length; i++) {
      if (i !== 1) stances[fandomQs[i].id] = fandomQs[i].options[0];
    }

    let nav = createPlayNavigation(fandomQs, stances);
    expect(currentPlayIndex(nav)).toBe(1);
    stances[fandomQs[1].id] = fandomQs[1].options[0];
    nav = advancePlayNavigation(nav, fandomQs, stances);
    expect(currentPlayIndex(nav)).toBe(fandomQs.length);
  });

  it('keeps sequential replay when 100% of a deck is already answered', () => {
    const quick = packs.find((p) => p.id === 'quick-15')!;
    const quickQs = quick.questionIds.map((id) => byId.get(id)!);
    const stances = Object.fromEntries(quickQs.map((q) => [q.id, q.options[0]]));

    let nav = createPlayNavigation(quickQs, stances);
    expect(nav.autoSkipAnswered).toBe(false);
    expect(currentPlayIndex(nav)).toBe(0);

    nav = advancePlayNavigation(nav, quickQs, stances);
    expect(currentPlayIndex(nav)).toBe(1);
  });

  it('hides friends on DeckDone when they have not played the full category or pack', () => {
    const quick = packs.find((p) => p.id === 'quick-15')!;
    const animeQs = allQuestions.filter((q) => q.category === 'Anime & Cartoons');
    const myStances = Object.fromEntries(animeQs.map((q) => [q.id, q.options[0]]));

    // Quick-15-only friend shares only Q014 out of 12 Anime & Cartoons cards -> must NOT appear at 100%.
    const quickOnlyFriend: FriendRecord = {
      status: 'accepted',
      profile: { id: 'u1', handle: 'sam', displayName: 'Sam', monogramColor: '#5CA8FF', createdAt: '2026-01-01' },
      stances: Object.fromEntries(quick.questionIds.map((id) => [id, byId.get(id)!.options[0]])),
    };

    // Friend who completed all Anime & Cartoons cards (agreeing on 75% -> 12/16) MUST appear.
    const agreeCount = Math.round(animeQs.length * 0.75);
    const animeFinisher: FriendRecord = {
      status: 'accepted',
      profile: { id: 'u2', handle: 'lee', displayName: 'Lee', monogramColor: '#D6F84A', createdAt: '2026-01-01' },
      stances: Object.fromEntries(
        animeQs.map((q, i) => [q.id, i < agreeCount ? q.options[0] : (q.options[1] ?? q.options[0])])
      ),
    };

    const matches = selectDeckDoneMatches({
      friends: [quickOnlyFriend, animeFinisher],
      myStances,
      questionPool: allQuestions,
      questions: animeQs,
    });

    expect(matches.map((m) => m.f.profile.handle)).toEqual(['lee']);
    expect(matches[0].c.matchPercent).toBe(Math.round((agreeCount / animeQs.length) * 100));

    expect(deckComparePath('cat-anime', 'Anime & Cartoons', 'lee', packs)).toBe('/friends/lee?cat=Anime%20%26%20Cartoons');
    expect(deckComparePath('closest-friends', 'Closest Friends', 'lee', packs)).toBe('/friends/lee?pack=closest-friends');
    expect(deckComparePath('friends-custom', 'Friend Questions', 'lee', packs)).toBe('/friends/lee?pack=custom');
    expect(deckComparePath('all-106', 'All 106', 'lee', packs)).toBe('/compare/lee');
  });

  it('jumps directly to any question index and preserves rewind history', () => {
    const fandom = packs.find((p) => p.id === 'fandom-anime')!;
    const fandomQs = fandom.questionIds.map((id) => byId.get(id)!);
    const stances = Object.fromEntries(fandomQs.map((q) => [q.id, q.options[0]]));

    let nav = createPlayNavigation(fandomQs, stances);
    expect(currentPlayIndex(nav)).toBe(0);

    nav = jumpToPlayIndex(nav, 7, fandomQs);
    expect(currentPlayIndex(nav)).toBe(7);
    expect(canRewindPlay(nav)).toBe(true);

    // Clamps out-of-range targets safely and ignores no-op jumps to current index.
    const same = jumpToPlayIndex(nav, 7, fandomQs);
    expect(same).toBe(nav);
    nav = jumpToPlayIndex(nav, 999, fandomQs);
    expect(currentPlayIndex(nav)).toBe(fandomQs.length - 1);

    nav = rewindPlayNavigation(nav);
    expect(currentPlayIndex(nav)).toBe(7);
    nav = rewindPlayNavigation(nav);
    expect(currentPlayIndex(nav)).toBe(0);
  });

  it('auto-skips persistently skipped cards alongside answered cards on deck open', () => {
    const quick = packs.find((p) => p.id === 'quick-15')!;
    const quickQs = quick.questionIds.map((id) => byId.get(id)!);
    const handled = {
      [quickQs[0].id]: quickQs[0].options[0],
      [quickQs[1].id]: true, // skipped persistently
    };
    const nav = createPlayNavigation(quickQs, handled);
    expect(currentPlayIndex(nav)).toBe(2);

    const next = advancePlayNavigation(nav, quickQs, {
      ...handled,
      [quickQs[3].id]: true, // skipped next card too
    });
    expect(currentPlayIndex(next)).toBe(4);
  });
});
