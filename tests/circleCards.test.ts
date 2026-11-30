import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import questions from '../src/data/questions.json';
import { CircleCardView, faceLimit, FACE_MAX, RANKING_PREVIEW_MAX } from '../src/components/CircleCardView';
import { buildCircleCards, buildPeople, duoCard, type CircleCard } from '../src/lib/circleCards';
import { migrateLegacyStorage } from '../src/lib/legacy';
import { GUEST, openLocalStore } from '../src/lib/localDb';
import type { FriendRecord, StanceQuestion, UserProfile } from '../src/types/stance';

const qs = questions as StanceQuestion[];
const me: UserProfile = { id: 'me', handle: 'abel', displayName: 'Abel Tesfaye', monogramColor: '#D6F84A', createdAt: '' };
const friend = (id: string, name: string, stances: Record<string, string>, status: FriendRecord['status'] = 'accepted'): FriendRecord => ({
  profile: { id, handle: id, displayName: name, monogramColor: '#5CA8FF', createdAt: '' },
  status,
  stances,
});

const mine = { Q001: 'Team Iron Man', Q014: 'Goku', Q026: 'Kendrick', Q037: 'Messi', Q047: 'iPhone' };
const friends = [
  friend('sara', 'Sara', { Q001: 'Team Iron Man', Q014: 'Goku', Q026: 'Kendrick', Q037: 'Messi', Q047: 'Android' }), // 4/5 with me
  friend('dawit', 'Dawit', { Q001: 'Team Cap', Q014: 'Vegeta', Q026: 'Drake', Q037: 'Ronaldo', Q047: 'iPhone' }), // 1/5 with me
  friend('liya', 'Liya', { Q001: 'Team Iron Man', Q014: 'Vegeta', Q026: 'Kendrick', Q037: 'Ronaldo', Q047: 'iPhone' }), // 3/5
  friend('pending', 'Nope', { Q001: 'Team Cap' }, 'pending_incoming'),
];

const byKind = (cards: CircleCard[], kind: CircleCard['kind']) => cards.filter((c) => c.kind === kind);

describe('circle cards', () => {
  const people = buildPeople(me, mine, friends);
  const cards = buildCircleCards(people, qs);

  it('only counts accepted friends', () => {
    expect(people.map((p) => p.handle)).toEqual(['abel', 'sara', 'dawit', 'liya']);
  });

  it('ranks friends by how often they pick like me', () => {
    const r = byKind(cards, 'ranking')[0];
    expect(r.kind === 'ranking' && r.rows.map((x) => [x.person.handle, x.pct])).toEqual([
      ['sara', 80],
      ['liya', 60],
      ['dawit', 20],
    ]);
    expect(r.title).toBe('Sara gets u the most');
  });

  it('builds a symmetric who-matches-who grid', () => {
    const m = byKind(cards, 'matrix')[0];
    if (m.kind !== 'matrix') throw new Error('no matrix');
    expect(m.people).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      expect(m.cells[i][i]).toBeNull();
      for (let j = 0; j < 4; j++) expect(m.cells[i][j]?.pct).toBe(m.cells[j][i]?.pct);
    }
    // Dawit and Liya: Q001 no, Q014 yes, Q026 no, Q037 yes, Q047 yes.
    const d = m.people.findIndex((p) => p.handle === 'dawit');
    const l = m.people.findIndex((p) => p.handle === 'liya');
    expect(m.cells[d][l]?.pct).toBe(60);
  });

  it('names the closest pair and the biggest rivals across the whole circle', () => {
    const [closest, rivals] = byKind(cards, 'duo');
    expect(closest.id).toBe('duo-closest');
    expect(closest.kind === 'duo' && [closest.a.handle, closest.b.handle, closest.pct]).toEqual(['abel', 'sara', 80]);
    expect(rivals.id).toBe('duo-rivals');
    expect(rivals.kind === 'duo' && rivals.pct).toBe(0); // Sara vs Dawit agree on nothing
  });

  it('finds split, unanimous and lone-wolf questions with correct counts', () => {
    const ids = cards.map((c) => c.id);
    // Q037: Messi x2, Ronaldo x2 is a perfect split.
    expect(ids[ids.indexOf('split-Q037')]).toBeDefined();
    const split = cards.find((c) => c.id === 'split-Q037');
    expect(split?.kind === 'split' && split.sides.map((s) => [s.choice, s.people.length])).toEqual([
      ['Messi', 2],
      ['Ronaldo', 2],
    ]);
    // Q026: only Dawit picked Drake.
    const lone = cards.find((c) => c.id === 'lone-Q026');
    expect(lone?.title).toBe('Only Dawit picked Drake');
    // Nobody agreed on everything, so no unanimous card.
    expect(ids.some((i) => i.startsWith('all-'))).toBe(false);
  });

  it('does not crown anyone when the top is a tie', () => {
    const tie = buildCircleCards(buildPeople(me, mine, [friend('a', 'Ann', { ...mine }), friend('b', 'Ben', { ...mine }), friend('c', 'Cy', { Q001: 'Team Cap', Q014: 'Vegeta', Q026: 'Drake' })]), qs);
    expect(tie.find((c) => c.kind === 'ranking')?.title).toBe('2-way tie at the top');
    const all = buildCircleCards(buildPeople(me, mine, [friend('a', 'Ann', { ...mine }), friend('b', 'Ben', { ...mine })]), qs);
    expect(all.find((c) => c.kind === 'ranking')?.title).toBe('All tied at 100%');
  });

  it('only says "every one of u" when the whole circle answered', () => {
    const same = { Q001: 'Team Iron Man', Q014: 'Goku', Q026: 'Kendrick' };
    const cards = buildCircleCards(
      buildPeople(me, same, [friend('a', 'Ann', same), friend('b', 'Ben', same), friend('c', 'Cy', { Q099: 'x' }), friend('d', 'Di', { Q098: 'y' })]),
      qs
    );
    const all = cards.filter((c) => c.id.startsWith('all-'));
    expect(all.length).toBeGreaterThan(0);
    for (const c of all) {
      expect(c.title).toMatch(/^All 3 who answered picked /);
      expect(c.eyebrow).toBe('3 of 5 answered');
    }
    const full = buildCircleCards(buildPeople(me, same, [friend('a', 'Ann', same), friend('b', 'Ben', same)]), qs);
    expect(full.find((c) => c.id === 'all-Q001')?.title).toBe('Every one of u picked Team Iron Man');
  });

  it('never puts the same question on two cards', () => {
    const many = buildCircleCards(
      buildPeople(me, mine, [...friends, friend('e', 'Eli', { ...mine, Q037: 'Ronaldo' }), friend('f', 'Fen', { ...mine, Q001: 'Team Cap' })]),
      qs
    );
    const qids = many.filter((c) => c.kind === 'split').map((c) => (c.kind === 'split' ? c.question.id : ''));
    expect(new Set(qids).size).toBe(qids.length);
  });

  it('tells apart friends who share a first name', () => {
    const people = buildPeople(me, mine, [friend('sam1', 'Sam Bekele', mine), friend('sam2', 'Sam Tadesse', mine), friend('liya', 'Liya', mine)]);
    expect(people.map((p) => p.short)).toEqual(['U', '@sam1', '@sam2', 'Liya']);
  });

  it('only calls a pair alike when they agree most of the time', () => {
    const split = (a: string, b: string, c: string) => ({ Q001: a, Q014: b, Q026: c });
    const cards = buildCircleCards(
      buildPeople(me, split('Team Iron Man', 'Goku', 'Kendrick'), [friend('a', 'Ann', split('Team Cap', 'Vegeta', 'Kendrick')), friend('b', 'Ben', split('Team Iron Man', 'Vegeta', 'Drake'))]),
      qs
    );
    // Best pair agrees on 1 of 3 (33%): no "think alike" card.
    expect(cards.some((c) => c.id === 'duo-closest')).toBe(false);
  });

  it('says when the grid shows only part of a big circle', () => {
    const eight = Array.from({ length: 7 }, (_, i) => friend(`f${i}`, `F${i}`, mine));
    const m = buildCircleCards(buildPeople(me, mine, eight), qs).find((c) => c.kind === 'matrix');
    expect(m?.title).toBe('Top 6 of 8');
  });

  it('fits the same number of faces on screen and in the image', () => {
    // Two big sides with art leave room for 5; no art fits the cap; never zero.
    expect(faceLimit(true, true)).toBe(5);
    expect(faceLimit(true, false)).toBe(FACE_MAX);
    expect(faceLimit(false, true)).toBeGreaterThanOrEqual(1);
  });

  it('shows nothing about pairs with too few shared answers', () => {
    const thin = buildCircleCards(buildPeople(me, { Q001: 'Team Iron Man' }, [friend('x', 'X', { Q001: 'Team Iron Man' })]), qs);
    expect(thin).toEqual([]);
  });

  it('works out a duo for any two people', () => {
    const [a, , b] = people;
    const d = duoCard('me-dawit', 'U and Dawit', 'Dawit vs u', a, b, qs);
    expect([d.pct, d.agreeOn, d.clashOn.length]).toEqual([20, ['Q047'], 4]);
  });

  it('ignores answers to questions that no longer exist', () => {
    const ghost = buildPeople(me, { ...mine, ZZZ: 'x' }, [friend('sara', 'Sara', { ...friends[0].stances, ZZZ: 'x' })]);
    const r = buildCircleCards(ghost, qs).find((c) => c.kind === 'ranking');
    expect(r?.kind === 'ranking' && r.rows[0].shared).toBe(5);
  });

  it('retains all 10 ranked friends beyond RANKING_PREVIEW_MAX for the full list drawer', () => {
    const tenFriends = Array.from({ length: 10 }, (_, idx) =>
      friend(`f${idx}`, `Friend ${idx + 1}`, idx % 2 === 0 ? { ...friends[0].stances } : { ...friends[2].stances })
    );
    const tenCards = buildCircleCards(buildPeople(me, mine, tenFriends), qs);
    const ranking = tenCards.find((c) => c.kind === 'ranking');
    expect(RANKING_PREVIEW_MAX).toBe(6);
    expect(ranking?.kind === 'ranking' && ranking.rows).toHaveLength(10);
  });
});

describe('legacy storage', () => {
  it('keeps the player’s own picks and questions and drops the old samples', async () => {
    const store = openLocalStore('legacy-test');
    const demo = { Q001: 'Team Iron Man', Q002: 'Slytherin', Q014: 'Vegeta', Q026: 'Kendrick', Q037: 'Ronaldo', Q047: 'iPhone', Q052: 'Dark mode', Q059: 'Criminal offense', Q060: 'Coffee', Q072: 'Night owl', Q073: 'Texting', Q084: 'Brutal honesty', Q085: 'Keep receipts', Q096: 'More wheels', Q097: '1 silverback gorilla', Q098: 'Cereal first' };
    const data = new Map<string, string>([
      [
        'where_u_stand_state_v1',
        JSON.stringify({
          user: { handle: 'abel' },
          stances: { ...demo, Q100: 'Yes' },
          friends: [{ profile: { handle: 'kaelen' } }],
          customQuestions: [
            { id: 'C001', creatorHandle: 'kaelen' },
            { id: 'CMINE', creatorHandle: 'abel', question: 'Tea or coffee', options: ['Tea', 'Coffee'], category: 'Custom' },
          ],
        }),
      ],
    ]);
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    };
    await migrateLegacyStorage(store);
    const picks = await store.loadStances(GUEST);
    expect(picks.map((p) => [p.questionId, p.choice, p.dirty])).toEqual([['Q100', 'Yes', false]]);
    expect((await store.loadCustoms(GUEST)).map((c) => c.question.id)).toEqual(['CMINE']);
    expect(data.has('where_u_stand_state_v1')).toBe(false);

    // Runs once.
    data.set('where_u_stand_state_v1', JSON.stringify({ stances: { Q101: 'x' } }));
    await migrateLegacyStorage(store);
    expect(await store.loadStances(GUEST)).toHaveLength(1);
  });

  it('keeps card layout fixed 4:5 with internal scroll outside CardPage and expandable height inside CardPage', () => {
    const qMap = new Map(qs.map((q) => [q.id, q]));
    const people = buildPeople(me, mine, friends);
    const duo = duoCard('duo-1', 'Same braincell', 'Tinella and Leul think alike', people[0], people[1], qs);
    expect(duo).not.toBeNull();

    const outsideHtml = renderToStaticMarkup(createElement(CircleCardView, { card: duo!, questionsById: qMap }));
    expect(outsideHtml).toContain('aspect-[4/5]');
    expect(outsideHtml).toContain('overflow-hidden');
    expect(outsideHtml).toContain('overflow-y-auto');

    const pageHtml = renderToStaticMarkup(createElement(CircleCardView, { card: duo!, questionsById: qMap, layout: 'page' }));
    expect(pageHtml).not.toContain('aspect-[4/5]');
    expect(pageHtml).not.toContain('<article class="relative flex w-full flex-col overflow-hidden"');
  });
});
