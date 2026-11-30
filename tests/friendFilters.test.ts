import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import packsData from '../src/data/packs.json';
import questionsData from '../src/data/questions.json';
import { FriendFilterBar } from '../src/components/FriendFilterBar';
import {
  buildCategoryScopes,
  buildPackScopes,
  hasAnyAnswer,
  normalizeCategoryFilter,
  normalizePackFilter,
  questionsInPack,
  resolveFriendScope,
} from '../src/lib/friendFilters';
import { computeComparison } from '../src/lib/insights';
import type { CuratedPack, StanceQuestion } from '../src/types/stance';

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

  it('builds pack scopes with "All packs" default and omits Custom when none exist', () => {
    const withoutCustom = buildPackScopes(packs, base, []);
    expect(withoutCustom[0]).toEqual({ id: 'all', label: 'All packs', questionIds: base.map((q) => q.id) });
    expect(withoutCustom.map((s) => s.id)).toEqual([
      'all',
      'quick-15',
      'closest-friends',
      'fandom-anime',
      '2am-chaos',
      'ethio-vibes',
      'ethio-buna-to-bole',
      'spidey-verse',
      'tech-wars',
      'code-webs-shonen',
      'gaming-arena',
      'anime-vault',
    ]);

    const withCustom = buildPackScopes(packs, [...base, custom], [custom]);
    expect(withCustom.map((s) => s.id)).toContain('custom');
  });

  it('shows only packs either participant has answered and drops packs where both have 0', () => {
    expect(hasAnyAnswer('Q098', [{}, {}])).toBe(false);
    expect(hasAnyAnswer('Q098', [{}, { Q098: 'Milk first' }])).toBe(true);

    // Only Q004 (Fandom & Anime + Spidey Verse) answered by friend, Q098 (2 AM Chaos) answered by me.
    // Other packs have 0 from both of us and must be omitted.
    const myStances = { Q098: 'Milk first' };
    const friendStances = { Q004: 'Tobey' };
    const scopes = buildPackScopes(packs, [...base, custom], [custom], [myStances, friendStances]);
    expect(scopes.map((s) => s.id)).toEqual(['all', 'fandom-anime', '2am-chaos', 'spidey-verse']);

    // When both have 0 across all packs, only the root 'all' remains so the dropdown hides.
    const noneInPacks = buildPackScopes(packs, base, [], [{ Q012: 'Comedy' }, { Q050: 'GTA' }]);
    expect(noneInPacks.map((s) => s.id)).toEqual(['all']);
  });

  it('slices questions cleanly by pack and omits categories where both have 0 when stanceSets provided', () => {
    const fandom = questionsInPack('fandom-anime', packs, base, []);
    expect(fandom).toHaveLength(12);
    const catsAll = buildCategoryScopes(fandom);
    expect(catsAll.map((c) => c.id)).toEqual(['all', 'Movies & Fandoms', 'Anime & Cartoons']);

    const catsAnsweredOnly = buildCategoryScopes(fandom, [{ Q004: 'Tobey' }, {}]);
    expect(catsAnsweredOnly.map((c) => c.id)).toEqual(['all', 'Movies & Fandoms']);

    const allCats = buildCategoryScopes(base);
    expect(allCats[0].id).toBe('all');
    expect(allCats[0].label).toBe('All categories');
    expect(allCats).toHaveLength(12); // All categories + 11 base categories
  });

  it('normalizes invalid or mismatched pack and category filters safely back to all', () => {
    const packScopes = buildPackScopes(packs, base, []);
    expect(normalizePackFilter('unknown-pack', packScopes)).toBe('all');
    expect(normalizePackFilter('closest-friends', packScopes)).toBe('closest-friends');

    const fandomCats = buildCategoryScopes(questionsInPack('fandom-anime', packs, base, []));
    expect(normalizeCategoryFilter('Sports', fandomCats)).toBe('all');
    expect(normalizeCategoryFilter('Anime & Cartoons', fandomCats)).toBe('Anime & Cartoons');
  });

  it('resolves combined pack and category scope and hides dropdowns when unnecessary', () => {
    const resolved = resolveFriendScope({
      rawPack: 'fandom-anime',
      rawCat: 'Sports', // mismatched inside fandom-anime -> resets to 'all'
      packs,
      allQuestions: base,
      customQuestions: [],
      stanceSets: [{ Q004: 'Tobey' }, { Q015: 'Naruto' }],
    });
    expect(resolved.activePack).toBe('fandom-anime');
    expect(resolved.activeCat).toBe('all');
    expect(resolved.packScopes.map((p) => p.id)).toEqual(['all', 'fandom-anime', 'spidey-verse']);
    expect(resolved.categoryScopes.map((c) => c.id)).toEqual(['all', 'Movies & Fandoms', 'Anime & Cartoons']);

    // Render dropdowns: displays 'All packs' and 'All categories' (no bare duplicate 'All').
    const html = renderToStaticMarkup(
      createElement(FriendFilterBar, {
        packScopes: resolved.packScopes,
        activePack: resolved.activePack,
        categoryScopes: resolved.categoryScopes,
        activeCat: resolved.activeCat,
        onPackChange: () => {},
        onCategoryChange: () => {},
      })
    );
    expect(html).toContain('<select');
    expect(html).toContain('All packs');
    expect(html).toContain('All categories');
    expect(html).toContain('Fandom &amp; Anime');
    expect(html).not.toContain('Quick 15');
    expect(html).not.toContain('>All<');

    // When both have 0 in every pack and only 1 category answered, no filter bar renders at all.
    const emptyResolved = resolveFriendScope({
      rawPack: 'quick-15',
      rawCat: 'all',
      packs,
      allQuestions: base,
      customQuestions: [],
      stanceSets: [{ Q012: 'Comedy' }, {}],
    });
    expect(emptyResolved.activePack).toBe('all');
    const emptyHtml = renderToStaticMarkup(
      createElement(FriendFilterBar, {
        packScopes: emptyResolved.packScopes,
        activePack: emptyResolved.activePack,
        categoryScopes: emptyResolved.categoryScopes,
        activeCat: emptyResolved.activeCat,
        onPackChange: () => {},
        onCategoryChange: () => {},
      })
    );
    expect(emptyHtml).toBe('');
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
