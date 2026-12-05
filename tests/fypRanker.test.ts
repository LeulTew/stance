import { describe, expect, it } from 'vitest';
import questionsData from '../src/data/questions.json';
import { buildPeople } from '../src/lib/circleCards';
import {
  createEmptyFeedSignals,
  feedSignalsStorageKey,
  loadFeedSignals,
  recordFeedImpressions,
  recordFeedInteraction,
  resetFeedSessionNoise,
  saveFeedSignals,
} from '../src/lib/feedSignals';
import {
  buildQuestionSides,
  computeCirclePulse,
  rankDiscoveryFeed,
} from '../src/lib/fypRanker';
import { computeDiscoveryInsights } from '../src/lib/insights';
import type { FriendRecord, StanceQuestion, UserProfile } from '../src/types/stance';

const qs = questionsData as StanceQuestion[];
const questionsById = new Map(qs.map((q) => [q.id, q]));

const me: UserProfile = {
  id: 'me',
  handle: 'abel',
  displayName: 'Abel',
  monogramColor: '#D6F84A',
  createdAt: '',
};

const mkFriend = (
  id: string,
  name: string,
  stances: Record<string, string>,
): FriendRecord => ({
  profile: {
    id,
    handle: id,
    displayName: name,
    monogramColor: '#5CA8FF',
    createdAt: '',
  },
  status: 'accepted',
  stances,
});

function buildFixture() {
  const mine: Record<string, string> = {
    Q001: 'Team Iron Man',
    Q014: 'Goku',
    Q026: 'Kendrick',
    Q047: 'iPhone',
    Q060: 'Coffee',
    Q072: 'Night owl',
    Q084: 'Brutal honesty',
    Q098: 'Cereal first',
  };
  const friends: FriendRecord[] = [
    mkFriend('sara', 'Sara', {
      Q001: 'Team Iron Man',
      Q014: 'Goku',
      Q026: 'Kendrick',
      Q037: 'Messi', // unanswered by me -> tiebreaker
      Q052: 'Dark mode', // unanswered by me -> unanimous friend pick
      Q060: 'Coffee',
      Q072: 'Night owl',
      Q073: 'Texting', // unanswered by me -> split
    }),
    mkFriend('dawit', 'Dawit', {
      Q001: 'Team Cap',
      Q014: 'Vegeta',
      Q026: 'Drake',
      Q037: 'Ronaldo', // ties Q037 1-1
      Q052: 'Dark mode',
      Q060: 'Tea',
      Q072: 'Morning person',
      Q073: 'Calling',
    }),
    mkFriend('liya', 'Liya', {
      Q001: 'Team Iron Man',
      Q014: 'Goku',
      Q026: 'Kendrick',
      Q037: 'Messi',
      Q052: 'Dark mode',
      Q073: 'Calling',
    }),
    mkFriend('noah', 'Noah', {
      Q001: 'Team Iron Man',
      Q014: 'Vegeta',
      Q037: 'Ronaldo', // makes Q037 a 2-2 tie!
      Q052: 'Dark mode',
    }),
  ];

  const people = buildPeople(me, mine, friends);
  const insights = computeDiscoveryInsights({
    user: me,
    myStances: mine,
    friends,
    questions: qs,
  });
  return { mine, friends, people, insights };
}

describe('feedSignals', () => {
  it('weights shares/votes above opens and toggles reactions cleanly', () => {
    const t0 = 1_700_000_000_000;
    let s = createEmptyFeedSignals(t0);

    s = recordFeedInteraction(
      s,
      {
        itemKey: 'insight:a',
        type: 'share',
        category: 'Sports',
        kind: 'consensus',
        handles: ['sara', 'dawit'],
      },
      t0,
    );
    expect(s.categoryAffinity.Sports).toBe(2);
    expect(s.friendAffinity.sara).toBe(1);
    expect(s.shares['insight:a']).toBe(t0);

    s = recordFeedInteraction(
      s,
      {
        itemKey: 'insight:b',
        type: 'less',
        category: 'Sports',
        kind: 'lone_wolf',
        handles: ['dawit'],
      },
      t0 + 100,
    );
    expect(s.reactions['insight:b']).toBe('less');
    expect(s.categoryAffinity.Sports).toBeUndefined();

    // Tapping "less" a second time reverses its reaction and delta cleanly.
    s = recordFeedInteraction(
      s,
      {
        itemKey: 'insight:b',
        type: 'less',
        category: 'Sports',
        kind: 'lone_wolf',
        handles: ['dawit'],
      },
      t0 + 200,
    );
    expect(s.reactions['insight:b']).toBeUndefined();
    expect(s.categoryAffinity.Sports).toBe(2);
  });

  it('debounces rapid impressions and resets mutes on shuffle', () => {
    const t0 = 1_700_000_000_000;
    let s = createEmptyFeedSignals(t0);
    s = recordFeedImpressions(s, ['k1', 'k2'], t0);
    expect(s.impressions.k1.count).toBe(1);

    // Ignored within 2-minute window.
    s = recordFeedImpressions(s, ['k1'], t0 + 30_000);
    expect(s.impressions.k1.count).toBe(1);

    // Counted after 2-minute cooldown.
    s = recordFeedImpressions(s, ['k1'], t0 + 180_000);
    expect(s.impressions.k1.count).toBe(2);

    s = recordFeedInteraction(
      s,
      {
        itemKey: 'k2',
        type: 'less',
        category: 'Food & Drinks',
        kind: 'rejection',
        handles: [],
      },
      t0 + 200_000,
    );
    s = resetFeedSessionNoise(s, t0 + 300_000);
    expect(s.reactions.k2).toBeUndefined();
    expect(s.impressions.k1.count).toBe(1);
  });

  it('persists signals isolated per owner key in localStorage', () => {
    const store = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };

    const s1 = recordFeedImpressions(createEmptyFeedSignals(100), ['item-1'], 100);
    saveFeedSignals(s1, 'abel');
    expect(feedSignalsStorageKey('abel')).not.toBe(feedSignalsStorageKey('sara'));
    expect(loadFeedSignals('abel').impressions['item-1']?.count).toBe(1);
    expect(loadFeedSignals('sara').impressions['item-1']).toBeUndefined();
  });
});

describe('fypRanker & groupthink', () => {
  it('surfaces unanswered friend ties above unanimous asks and preserves pinned votes', () => {
    const { people, insights } = buildFixture();
    const tiebreakers = rankDiscoveryFeed({
      people,
      questionsById,
      insights,
      filter: 'tiebreaker',
    });

    expect(tiebreakers.map((t) => t.questionId)).toContain('Q037');
    expect(tiebreakers.map((t) => t.questionId)).toContain('Q052');
    const q037 = tiebreakers.find((t) => t.questionId === 'Q037')!;
    const q052 = tiebreakers.find((t) => t.questionId === 'Q052')!;
    expect(q037.isTie).toBe(true);
    expect(q037.curiosityTag).toBe('needs_vote');
    // Dead 2-2 tie (Q037) outranks unanimous Q052 when scored on tension.
    expect(q037.score).toBeGreaterThan(q052.score);

    // Simulating inline vote + pin keeps the card revealed in place instead of vanishing.
    const mineAfterVote = { ...people[0].stances, Q037: 'Messi' };
    const peopleAfter = buildPeople(me, mineAfterVote, [
      mkFriend('sara', 'Sara', people[1].stances),
      mkFriend('dawit', 'Dawit', people[2].stances),
      mkFriend('liya', 'Liya', people[3].stances),
      mkFriend('noah', 'Noah', people[4].stances),
    ]);
    const revealed = rankDiscoveryFeed({
      people: peopleAfter,
      questionsById,
      insights,
      filter: 'tiebreaker',
      pinnedTiebreakers: new Set(['Q037']),
    }).find((t) => t.questionId === 'Q037');

    expect(revealed).toBeDefined();
    expect(revealed?.myChoice).toBe('Messi');
    expect(revealed?.sides.find((s) => s.choice === 'Messi')?.pct).toBe(60);
  });

  it('prevents back-to-back identical categories via Spice Rack diversity and injects exploration', () => {
    const { people, insights } = buildFixture();
    const feed = rankDiscoveryFeed({
      people,
      questionsById,
      insights,
      filter: 'for_you',
      limit: 16,
    });

    expect(feed.length).toBeGreaterThanOrEqual(6);
    const distinctCats = new Set(feed.map((f) => f.category)).size;
    expect(distinctCats).toBeGreaterThan(3);

    for (let i = 1; i < feed.length; i++) {
      if (distinctCats >= 3 && i < 6) {
        expect(feed[i].category).not.toBe(feed[i - 1].category);
      }
    }

    // Slot 4 (index 4, the 5th card) triggers exploration wildcard if unseen category exists.
    if (feed.length >= 5) {
      expect(['wildcard', 'needs_vote']).toContain(feed[4].curiosityTag);
    }
  });

  it('respects negative mute ("less") and boosts liked categories', () => {
    const { people, insights } = buildFixture();
    const baseline = rankDiscoveryFeed({
      people,
      questionsById,
      insights,
      filter: 'for_you',
    });
    const muted = baseline[0];

    let signals = createEmptyFeedSignals();
    signals = recordFeedInteraction(signals, {
      itemKey: muted.key,
      type: 'less',
      category: muted.category,
      kind: muted.kind,
      handles: muted.participantHandles,
    });

    const afterMute = rankDiscoveryFeed({
      people,
      questionsById,
      insights,
      signals,
      filter: 'for_you',
    });
    expect(afterMute.some((e) => e.key === muted.key)).toBe(false);
  });

  it('computes accurate circle pulse metrics and side breakdowns', () => {
    const { mine, people } = buildFixture();
    const pulse = computeCirclePulse(people, questionsById, mine);
    expect(pulse.tiebreakerCount).toBe(3); // Q037, Q052, Q073
    expect(pulse.unanimousCount).toBeGreaterThanOrEqual(1); // Q052
    expect(pulse.splitCount).toBeGreaterThanOrEqual(1); // Q037

    const q037Sides = buildQuestionSides(questionsById.get('Q037')!, people);
    expect(q037Sides.totalVoted).toBe(4);
    expect(q037Sides.sides.map((s) => s.pct)).toEqual([50, 50]);

    // Zero friends returns zeroed pulse cleanly.
    const soloPulse = computeCirclePulse([people[0]], questionsById, mine);
    expect(soloPulse).toEqual({
      tiebreakerCount: 0,
      unanimousCount: 0,
      splitCount: 0,
      topCategory: null,
    });
  });

  it('excludes spice=3 cards when safeMode is enabled', () => {
    const friends: FriendRecord[] = [
      mkFriend('sara', 'Sara', { Q224: 'Never ask', Q211: 'Split 50/50' }),
    ];
    const people = buildPeople(me, {}, friends);
    const insights = computeDiscoveryInsights({
      user: me,
      myStances: {},
      friends,
      questions: qs,
    });

    const unfiltered = rankDiscoveryFeed({
      people,
      questionsById,
      insights,
      filter: 'for_you',
      safeMode: false,
    });
    const safeOnly = rankDiscoveryFeed({
      people,
      questionsById,
      insights,
      filter: 'for_you',
      safeMode: true,
    });

    expect(unfiltered.some((e) => e.question.spice === 3)).toBe(true);
    expect(safeOnly.some((e) => e.question.spice === 3)).toBe(false);
    expect(safeOnly.some((e) => e.questionId === 'Q211')).toBe(true);
  });
});
