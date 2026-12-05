import { agreement, type Person } from './circleCards';
import { createEmptyFeedSignals, type FeedSignals } from './feedSignals';
import { formatPlural } from './format';
import type { DiscoveryInsight, QuestionCategory, StanceQuestion } from '../types/stance';

export type FeedFilter =
  | 'for_you'
  | 'tiebreaker'
  | DiscoveryInsight['kind'];

export type CuriosityTag =
  | 'needs_vote'
  | 'dead_split'
  | 'unanimous'
  | 'rare_twin'
  | 'rebel'
  | 'nobody'
  | 'hot_custom'
  | 'wildcard';

export interface FeedSide {
  choice: string;
  people: Person[];
  pct: number;
}

export interface FeedEntry {
  key: string;
  entryType: 'insight' | 'tiebreaker';
  kind: FeedEntryKind;
  questionId: string;
  question: StanceQuestion;
  category: QuestionCategory;
  headline: string;
  detail: string;
  choiceLabel: string;
  highlightWords: string[];
  participants: Person[];
  participantHandles: string[];
  sides: FeedSide[];
  totalVoted: number;
  myChoice: string | null;
  isTie: boolean;
  isSplit: boolean;
  curiosityTag: CuriosityTag;
  reason: string;
  score: number;
  cardPath: string | null;
  insight: DiscoveryInsight | null;
}

export type FeedEntryKind = DiscoveryInsight['kind'] | 'tiebreaker';

export interface CirclePulse {
  tiebreakerCount: number;
  unanimousCount: number;
  splitCount: number;
  topCategory: QuestionCategory | null;
}

export interface RankFeedInput {
  people: Person[];
  questionsById: Map<string, StanceQuestion>;
  insights: DiscoveryInsight[];
  signals?: FeedSignals;
  filter?: FeedFilter;
  seed?: number;
  limit?: number;
  now?: number;
  /** Exclude spicy-R (spice === 3) questions when true. */
  safeMode?: boolean;
  /** Question IDs answered inline inside Discover so cards stay visible for reveal. */
  pinnedTiebreakers?: ReadonlySet<string>;
}

const HEAT_BONUS: Record<string, number> = {
  'War Zone': 9,
  Spicy: 4.5,
  Chill: 1.5,
};

const HOUR_MS = 3_600_000;

function hash01(input: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 10_000) / 10_000;
}

/** Collects ordered option sides and percentages across the circle for one question. */
export function buildQuestionSides(
  q: StanceQuestion,
  people: ReadonlyArray<Person>,
): { sides: FeedSide[]; totalVoted: number } {
  const buckets = new Map<string, Person[]>();
  let totalVoted = 0;

  for (const person of people) {
    const pick = person.stances[q.id];
    if (!pick) continue;
    totalVoted += 1;
    const list = buckets.get(pick) ?? [];
    list.push(person);
    buckets.set(pick, list);
  }

  if (totalVoted === 0) return { sides: [], totalVoted: 0 };

  const orderedChoices = [
    ...q.options,
    ...[...buckets.keys()].filter((choice) => !q.options.includes(choice)),
  ];

  const sides: FeedSide[] = orderedChoices
    .filter((choice) => buckets.has(choice))
    .map((choice) => {
      const voters = buckets.get(choice)!;
      return {
        choice,
        people: voters,
        pct: Math.round((voters.length / totalVoted) * 100),
      };
    })
    .sort((a, b) => b.people.length - a.people.length);

  return { sides, totalVoted };
}

function splitTensionScore(sides: ReadonlyArray<FeedSide>, totalVoted: number): number {
  if (totalVoted <= 1 || sides.length === 0) return 4;
  if (sides.length === 1) return Math.min(18, totalVoted * 3.8);
  const top = sides[0].people.length;
  const second = sides[1].people.length;
  const balance = 1 - Math.abs(top - second) / Math.max(1, top + second);
  return balance * 22 + Math.min(8, totalVoted * 1.5);
}

function friendMatchLookup(
  people: ReadonlyArray<Person>,
  validIds: Set<string>,
): Map<string, number> {
  const me = people[0];
  const map = new Map<string, number>();
  if (!me) return map;
  map.set(me.handle, 100);
  for (const p of people.slice(1)) {
    const pair = agreement(me, p, validIds);
    map.set(p.handle, pair ? pair.pct : 50);
  }
  return map;
}

function formatNamesUpper(list: ReadonlyArray<Person>): string {
  const names = list.map((p) => p.short);
  if (names.length === 0) return 'UR CIRCLE';
  if (names.length === 1) return names[0].toUpperCase();
  if (names.length === 2) return `${names[0]} & ${names[1]}`.toUpperCase();
  return `${names[0]}, ${names[1]} +${names.length - 2}`.toUpperCase();
}

function makeTiebreakerHeadline(
  sides: ReadonlyArray<FeedSide>,
  totalFriendsVoted: number,
  myChoice: string | null,
): { headline: string; choiceLabel: string; detail: string } {
  if (myChoice) {
    const matching =
      sides.find((s) => s.choice === myChoice)?.people.filter((p) => !p.isMe).length ?? 0;
    return {
      headline: `U LOCKED ${myChoice.toUpperCase()}`,
      choiceLabel: myChoice,
      detail:
        matching > 0
          ? `${formatPlural(matching, 'friend')} picked the same side`
          : 'Solo call against ur circle',
    };
  }

  if (sides.length >= 2) {
    const a = sides[0];
    const b = sides[1];
    if (a.people.length === b.people.length) {
      return {
        headline: `UR VOTE BREAKS THE ${a.people.length}-${b.people.length} TIE`,
        choiceLabel: `${a.people.length}-${b.people.length} TIE`,
        detail: `${a.choice} vs ${b.choice}`,
      };
    }
    return {
      headline: `${formatNamesUpper(a.people.concat(b.people))} SPLIT, UR CALL`,
      choiceLabel: 'UR CALL',
      detail: `${a.choice} leads ${a.people.length}-${b.people.length}`,
    };
  }

  const only = sides[0];
  return {
    headline:
      totalFriendsVoted === 1
        ? `${only.people[0].short.toUpperCase()} PICKED ${only.choice.toUpperCase()}. AGREE?`
        : `ALL ${totalFriendsVoted} PICKED ${only.choice.toUpperCase()}. JOIN IN?`,
    choiceLabel: only.choice,
    detail: 'Ur pick locks the grouptake',
  };
}

function resolveCuriosityTag(
  kind: FeedEntryKind,
  q: StanceQuestion,
  sides: ReadonlyArray<FeedSide>,
  isSplit: boolean,
  isTie: boolean,
): CuriosityTag {
  if (kind === 'tiebreaker') return 'needs_vote';
  if (q.isCustom && kind !== 'rejection') return 'hot_custom';
  if (kind === 'consensus' && (isTie || (isSplit && sides.length >= 2))) return 'dead_split';
  if (kind === 'consensus') return 'unanimous';
  if (kind === 'twins') return 'rare_twin';
  if (kind === 'lone_wolf') return 'rebel';
  return 'nobody';
}

function resolveReasonLine(
  entryType: 'insight' | 'tiebreaker',
  kind: FeedEntryKind,
  sides: ReadonlyArray<FeedSide>,
  participants: ReadonlyArray<Person>,
  matchByHandle: Map<string, number>,
  q: StanceQuestion,
  myChoice: string | null,
): string {
  if (entryType === 'tiebreaker') {
    if (myChoice) return 'Locked just now';
    if (sides.length >= 2 && sides[0].people.length === sides[1].people.length) {
      return `Deadlocked ${sides[0].people.length}-${sides[1].people.length}`;
    }
    if (sides.length >= 2) return `Split across ${sides.length} picks`;
    return `${formatPlural(participants.length, 'friend')} waiting on u`;
  }

  const others = participants.filter((p) => !p.isMe);
  if (kind === 'twins' && others[0]) {
    const pct = matchByHandle.get(others[0].handle);
    return pct !== undefined ? `${others[0].short} matches u ${pct}%` : 'Rare 2-person pick';
  }
  if (kind === 'consensus') {
    if (sides.length === 1) return `100% of ${sides[0].people.length} aligned`;
    if (sides.length >= 2 && sides[0].people.length === sides[1].people.length) {
      return `Split ${sides[0].people.length}-${sides[1].people.length}`;
    }
    return `${sides[0]?.pct ?? 100}% circle lock`;
  }
  if (kind === 'lone_wolf') {
    const solo = participants[0];
    return solo?.isMe ? 'Only u stood here' : `${solo?.short ?? 'Solo'} stood alone`;
  }
  if (q.isCustom) return 'Made by ur circle';
  return 'Untapped take in ur circle';
}

function computeBaseScore(
  entry: Omit<FeedEntry, 'score'>,
  matchByHandle: Map<string, number>,
  signals: FeedSignals,
  seed: number,
  now: number,
): number {
  const others = entry.participants.filter((p) => !p.isMe);
  const meanMatch =
    others.length > 0
      ? others.reduce((sum, p) => sum + (matchByHandle.get(p.handle) ?? 50), 0) / others.length
      : 55;

  let score = (meanMatch / 100) * 18;
  if (entry.participants.some((p) => p.isMe)) score += 6;

  // Information gain & groupthink drama.
  if (entry.entryType === 'tiebreaker') {
    score += entry.myChoice ? 8 : 22;
    if (entry.isTie) score += 11;
    else if (entry.isSplit) score += 7;
    score += Math.min(10, entry.totalVoted * 2.4);
  } else {
    score += splitTensionScore(entry.sides, entry.totalVoted);
    if (entry.kind === 'twins') score += 10;
    else if (entry.kind === 'lone_wolf') score += 7;
    else if (entry.kind === 'rejection') score += 4;
  }

  score += HEAT_BONUS[entry.question.heatLevel] ?? 2;
  if (entry.question.isCustom) score += 7;

  // Learned preference vector from impressions, clicks, shares, votes, and explicit reactions.
  score += (signals.categoryAffinity[entry.category] ?? 0) * 3.8;
  score += (signals.kindAffinity[entry.kind] ?? 0) * 2.8;
  if (others.length > 0) {
    const friendBoost =
      others.reduce((sum, p) => sum + (signals.friendAffinity[p.handle] ?? 0), 0) / others.length;
    score += friendBoost * 3.2;
  }

  const reaction = signals.reactions[entry.key];
  if (reaction === 'more') score += 11;
  else if (reaction === 'less') score -= 50;

  if (signals.shares[entry.key]) score += 4;
  if (signals.opens[entry.key]) score -= 3;

  const imp = signals.impressions[entry.key];
  if (imp && imp.count > 0) {
    const ageHours = Math.max(0, (now - imp.lastSeenAt) / HOUR_MS);
    const decay = Math.exp(-ageHours / 12);
    score -= Math.min(24, imp.count * 6.5 * decay);
  }

  score += hash01(entry.key, seed) * 7.5;
  return Number(score.toFixed(3));
}

function buildFeedCandidates(input: RankFeedInput): {
  candidates: FeedEntry[];
  matchByHandle: Map<string, number>;
} {
  const {
    people,
    questionsById,
    insights,
    signals = createEmptyFeedSignals(),
    seed = 7,
    now = Date.now(),
    pinnedTiebreakers,
  } = input;

  const me = people[0];
  const byHandle = new Map(people.map((p) => [p.handle, p]));
  const matchByHandle = friendMatchLookup(people, new Set(questionsById.keys()));
  const candidates: FeedEntry[] = [];

  for (const ins of insights) {
    if (pinnedTiebreakers?.has(ins.questionId)) continue;
    const q = questionsById.get(ins.questionId);
    if (!q) continue;
    const participants = ins.participantHandles
      .map((h) => byHandle.get(h))
      .filter((p): p is Person => Boolean(p));
    const { sides, totalVoted } = buildQuestionSides(q, people);
    const isSplit = sides.length >= 2;
    const isTie = isSplit && sides[0].people.length === sides[1].people.length;

    const draft: Omit<FeedEntry, 'score'> = {
      key: `insight:${ins.id}`,
      entryType: 'insight',
      kind: ins.kind,
      questionId: q.id,
      question: q,
      category: q.category,
      headline: ins.headline,
      detail: ins.detail,
      choiceLabel: ins.choiceLabel,
      highlightWords: ins.highlightWords,
      participants,
      participantHandles: participants.map((p) => p.handle),
      sides,
      totalVoted,
      myChoice: me?.stances[q.id] ?? null,
      isTie,
      isSplit,
      curiosityTag: resolveCuriosityTag(ins.kind, q, sides, isSplit, isTie),
      reason: resolveReasonLine('insight', ins.kind, sides, participants, matchByHandle, q, null),
      cardPath: `/card/insight-${ins.id}`,
      insight: ins,
    };
    candidates.push({ ...draft, score: computeBaseScore(draft, matchByHandle, signals, seed, now) });
  }

  const friends = people.slice(1);
  const minFriendsForTiebreaker = friends.length >= 2 ? 2 : 1;

  if (friends.length > 0 && me) {
    for (const q of questionsById.values()) {
      const myChoice = me.stances[q.id] ?? null;
      const isPinned = Boolean(pinnedTiebreakers?.has(q.id));
      if (myChoice && !isPinned) continue;

      const { sides: friendSides, totalVoted: friendsVotedCount } = buildQuestionSides(q, friends);
      if (friendsVotedCount < minFriendsForTiebreaker) continue;

      const { sides: allSides, totalVoted: allVoted } = buildQuestionSides(q, people);
      const activeSides = myChoice ? allSides : friendSides;
      const isSplit = activeSides.length >= 2;
      const isTie = isSplit && activeSides[0].people.length === activeSides[1].people.length;
      const participants = activeSides.flatMap((s) => s.people).filter((p) => !p.isMe);
      const { headline, choiceLabel, detail } = makeTiebreakerHeadline(
        friendSides,
        friendsVotedCount,
        myChoice,
      );

      const draft: Omit<FeedEntry, 'score'> = {
        key: `tiebreaker:${q.id}`,
        entryType: 'tiebreaker',
        kind: 'tiebreaker',
        questionId: q.id,
        question: q,
        category: q.category,
        headline,
        detail,
        choiceLabel,
        highlightWords: [choiceLabel],
        participants,
        participantHandles: participants.map((p) => p.handle),
        sides: activeSides,
        totalVoted: myChoice ? allVoted : friendsVotedCount,
        myChoice,
        isTie,
        isSplit,
        curiosityTag: 'needs_vote',
        reason: resolveReasonLine(
          'tiebreaker',
          'tiebreaker',
          friendSides,
          participants,
          matchByHandle,
          q,
          myChoice,
        ),
        cardPath: `/play/${q.id}`,
        insight: null,
      };
      candidates.push({
        ...draft,
        score: computeBaseScore(draft, matchByHandle, signals, seed, now),
      });
    }
  }

  return { candidates, matchByHandle };
}

function rerankWithDiversity(
  pool: ReadonlyArray<FeedEntry>,
  limit: number,
  enableExploration: boolean,
): FeedEntry[] {
  const remaining = [...pool].sort((a, b) => b.score - a.score);
  const picked: FeedEntry[] = [];
  const seenCategories = new Set<string>();
  const friendCountsInWindow = (handle: string): number => {
    const window = picked.slice(-4);
    let count = 0;
    for (const item of window) {
      if (item.participantHandles[0] === handle) count += 1;
    }
    return count;
  };

  while (remaining.length > 0 && picked.length < limit) {
    const slot = picked.length;
    const isExploreSlot = enableExploration && slot > 0 && slot % 5 === 4;
    const prev1 = picked[picked.length - 1];
    const prev2 = picked[picked.length - 2];

    let bestIndex = 0;
    let bestEffective = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      let penalty = 0;

      if (prev1?.category === cand.category) penalty += 45;
      else if (prev2?.category === cand.category) penalty += 18;

      if (
        cand.question.subcategory &&
        prev1?.question.subcategory === cand.question.subcategory
      ) {
        penalty += 14;
      } else if (
        cand.question.subcategory &&
        prev2?.question.subcategory === cand.question.subcategory
      ) {
        penalty += 6;
      }

      if (
        cand.category === 'Trivia & Mindbenders' &&
        prev1?.category === 'Trivia & Mindbenders' &&
        prev2?.category === 'Trivia & Mindbenders'
      ) {
        penalty += 30;
      }

      if (prev1?.kind === cand.kind) penalty += 16;
      if (prev1?.kind === cand.kind && prev2?.kind === cand.kind) penalty += 26;

      if (prev1?.questionId === cand.questionId) penalty += 35;

      const leadHandle = cand.participantHandles[0];
      if (leadHandle && friendCountsInWindow(leadHandle) >= 2) {
        penalty += 24;
      }

      let exploreBonus = 0;
      if (isExploreSlot) {
        if (!seenCategories.has(cand.category)) exploreBonus += 34;
        if (cand.kind === 'rejection' || cand.kind === 'lone_wolf') exploreBonus += 14;
      }

      const effective = cand.score + exploreBonus - penalty;
      if (effective > bestEffective) {
        bestEffective = effective;
        bestIndex = i;
      }
    }

    const chosen = remaining.splice(bestIndex, 1)[0];
    const upgraded: FeedEntry =
      isExploreSlot &&
      !seenCategories.has(chosen.category) &&
      chosen.curiosityTag !== 'needs_vote'
        ? {
            ...chosen,
            curiosityTag: 'wildcard',
            reason: `Fresh ${chosen.category.split(' ')[0].toLowerCase()} take`,
          }
        : chosen;

    seenCategories.add(upgraded.category);
    picked.push(upgraded);
  }

  return picked;
}

/**
 * Ranks discovery insights and unanswered circle tiebreakers using multi-signal
 * affinity, information gain, impression cooldown, and Spice-Rack diversity re-ranking.
 */
export function rankDiscoveryFeed(input: RankFeedInput): FeedEntry[] {
  const filter = input.filter ?? 'for_you';
  const limit = input.limit ?? 28;
  const { candidates } = buildFeedCandidates(input);

  const visible = candidates.filter((c) => {
    if (input.safeMode && c.question.spice === 3) return false;
    if (filter !== 'for_you' && c.kind !== filter) return false;
    return true;
  });

  if (visible.length === 0) return [];

  // Hide items muted with "less" in For u (Shuffle / Reset mix clears mutes cleanly).
  const signals = input.signals;
  const activePool =
    filter === 'for_you' && signals
      ? visible.filter((c) => signals.reactions[c.key] !== 'less')
      : visible;

  return rerankWithDiversity(activePool, limit, filter === 'for_you');
}

/** Computes aggregate circle consensus stats for the Discover header pulse bar. */
export function computeCirclePulse(
  people: ReadonlyArray<Person>,
  questionsById: Map<string, StanceQuestion>,
  myStances: Record<string, string>,
): CirclePulse {
  const friends = people.slice(1);
  if (friends.length === 0) {
    return { tiebreakerCount: 0, unanimousCount: 0, splitCount: 0, topCategory: null };
  }

  const minFriends = friends.length >= 2 ? 2 : 1;
  let tiebreakerCount = 0;
  let unanimousCount = 0;
  let splitCount = 0;
  const categoryScore = new Map<QuestionCategory, number>();

  for (const q of questionsById.values()) {
    const { sides, totalVoted } = buildQuestionSides(q, people);
    const friendsVoted = buildQuestionSides(q, friends).totalVoted;

    if (!myStances[q.id] && friendsVoted >= minFriends) {
      tiebreakerCount += 1;
    }
    if (totalVoted >= 2) {
      if (sides.length === 1) {
        unanimousCount += 1;
        categoryScore.set(q.category, (categoryScore.get(q.category) ?? 0) + 2);
      } else if (sides.length >= 2 && sides[0].people.length - sides[1].people.length <= 1) {
        splitCount += 1;
        categoryScore.set(q.category, (categoryScore.get(q.category) ?? 0) + 1);
      }
    }
  }

  const topCategory =
    [...categoryScore.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  return { tiebreakerCount, unanimousCount, splitCount, topCategory };
}
