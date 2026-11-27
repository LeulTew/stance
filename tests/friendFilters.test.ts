import { describe, expect, it } from 'vitest';
import packsData from '../src/data/packs.json';
import questionsData from '../src/data/questions.json';
import {
  buildCategoryScopes,
  buildPackScopes,
  normalizeCategoryFilter,
  normalizePackFilter,
  questionsInPack,
} from '../src/lib/friendFilters';
import { computeComparison } from '../src/lib/insights';
import type { CuratedPack, StanceQuestion } from '../types/stance';

const packs = packsData as CuratedPack[];
const base = questionsData as StanceQuestion[];

describe('friend pack and category filters', () => {
  const custom: StanceQuestion = {
    id: 'CCUST1',
    question: 'Chai or espresso',
    category: 'Custom',
    audienceRaw: 'Custom',
    audienceTags: ['Friends'],
    heatLevel: 'Chill',
    options: ['Chai', 'Espresso'],
    allowBoth: false,
    allowNeither: false,
    visualAssetConcept: 'Custom',
    isCustom: true,
    creatorHandle: 'abel',
  };

  it('builds pack scopes with All default and omits Custom when none exist', () => {
    const withoutCustom = buildPackScopes(packs, base, []);
    expect(withoutCustom[0]).toEqual({ id: 'all', label: 'All', questionIds: base.map((q) => q.id) });
    expect(withoutCustom.map((s) => s.id)).toEqual(['all', 'quick-15', 'closest-friends', 'fandom-anime', '2am-chaos']);

    const withCustom = buildPackScopes(packs, [...base, custom], [custom]);
    expect(withCustom.map((s) => s.id)).toContain('custom');
  });

  it('slices questions cleanly by pack and builds only present category scopes with All first', () => {
    const fandom = questionsInPack('fandom-anime', packs, base, []);
    expect(fandom).toHaveLength(12);
    const cats = buildCategoryScopes(fandom);
    expect(cats.map((c) => c.id)).toEqual(['all', 'Movies & Fandoms', 'Anime & Cartoons']);

    const allCats = buildCategoryScopes(base);
    expect(allCats[0].id).toBe('all');
    expect(allCats).toHaveLength(10); // All + 9 base categories
  });

  it('normalizes invalid or mismatched pack and category filters safely back to All', () => {
    const packScopes = buildPackScopes(packs, base, []);
    expect(normalizePackFilter('unknown-pack', packScopes)).toBe('all');
    expect(normalizePackFilter('closest-friends', packScopes)).toBe('closest-friends');

    const fandomCats = buildCategoryScopes(questionsInPack('fandom-anime', packs, base, []));
    expect(normalizeCategoryFilter('Sports', fandomCats)).toBe('all');
    expect(normalizeCategoryFilter('Anime & Cartoons', fandomCats)).toBe('Anime & Cartoons');
  });

  it('explains Quick-15-only 100% matches when scoped by pack vs All', () => {
    const quick = packs.find((p) => p.id === 'quick-15')!;
    const closest = packs.find((p) => p.id === 'closest-friends')!;
    const friendStances = Object.fromEntries(quick.questionIds.map((id) => [id, base.find((q) => q.id === id)!.options[0]]));
    const myStances = {
      ...friendStances,
      ...Object.fromEntries(closest.questionIds.map((id) => [id, base.find((q) => q.id === id)!.options[1] ?? base.find((q) => q.id === id)!.options[0]])),
    };

    const overall = computeComparison({
      myStances,
      targetName: 'Abel',
      targetHandle: 'abel',
      targetColor: '#D6F84A',
      targetStances: friendStances,
      questionPool: base,
    });
    expect(overall.overlapCount).toBe(15);

    const closestScoped = computeComparison({
      myStances,
      targetName: 'Abel',
      targetHandle: 'abel',
      targetColor: '#D6F84A',
      targetStances: friendStances,
      questionPool: base,
      focusQuestionIds: questionsInPack('closest-friends', packs, base, []).map((q) => q.id),
    });
    // Quick 15 and Closest Friends only overlap on Q084 and Q085 (2 of 12).
    expect(closestScoped.overlapCount).toBe(2);
    expect(closestScoped.unansweredByMe).toHaveLength(0);
  });
});
