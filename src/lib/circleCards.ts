import type { DiscoveryInsight, FriendRecord, StanceQuestion, UserProfile } from '../types/stance';
import { capitalizePrompt } from './format';

export interface Person {
  id: string;
  name: string;
  short: string;
  handle: string;
  color: string;
  avatar?: string;
  isMe: boolean;
  stances: Record<string, string>;
}

export interface SplitSide {
  choice: string;
  people: Person[];
}

export type CircleCard =
  | { kind: 'ranking'; id: string; eyebrow: string; title: string; rows: Array<{ person: Person; pct: number; shared: number }> }
  | { kind: 'matrix'; id: string; eyebrow: string; title: string; people: Person[]; cells: Array<Array<{ pct: number; shared: number } | null>> }
  | { kind: 'duo'; id: string; eyebrow: string; title: string; a: Person; b: Person; pct: number; shared: number; agreeOn: string[]; clashOn: string[] }
  | { kind: 'split'; id: string; eyebrow: string; title: string; question: StanceQuestion; sides: SplitSide[]; total: number };

/** Fewer shared answers than this and a percentage means nothing. */
export const MIN_SHARED = 3;
const MATRIX_MAX = 6;
/** A pair has to agree at least this often to be called alike. */
const CLOSE_PCT = 60;

export function shortName(name: string, handle: string) {
  const first = name.trim().split(/\s+/)[0] ?? '';
  return first && first.length <= 12 ? first : `@${handle}`;
}

export function buildPeople(user: UserProfile | null, myStances: Record<string, string>, friends: FriendRecord[]): Person[] {
  const people: Person[] = [];
  if (user) {
    people.push({ id: user.id, name: user.displayName, short: 'U', handle: user.handle, color: user.monogramColor, avatar: user.avatar, isMe: true, stances: myStances });
  }
  const accepted = friends.filter((f) => f.status === 'accepted');
  const firstCount = new Map<string, number>();
  for (const f of accepted) {
    const k = shortName(f.profile.displayName, f.profile.handle).toLowerCase();
    firstCount.set(k, (firstCount.get(k) ?? 0) + 1);
  }
  for (const f of accepted) {
    const first = shortName(f.profile.displayName, f.profile.handle);
    people.push({
      id: f.profile.id,
      name: f.profile.displayName,
      // Two Sams in one circle become @handles so a card never mixes them up.
      short: (firstCount.get(first.toLowerCase()) ?? 0) > 1 || first.toLowerCase() === 'u' ? `@${f.profile.handle}` : first,
      handle: f.profile.handle,
      color: f.profile.monogramColor,
      avatar: f.profile.avatar,
      isMe: false,
      stances: f.stances,
    });
  }
  return people;
}

export function agreement(a: Person, b: Person, valid: Set<string>) {
  let same = 0;
  let shared = 0;
  for (const [id, pick] of Object.entries(a.stances)) {
    if (!valid.has(id)) continue;
    const other = b.stances[id];
    if (!other) continue;
    shared++;
    if (other === pick) same++;
  }
  return { shared, same, pct: shared ? Math.round((same / shared) * 100) : 0 };
}

export function splitOf(question: StanceQuestion, people: Person[]): SplitSide[] {
  const byChoice = new Map<string, Person[]>();
  for (const p of people) {
    const pick = p.stances[question.id];
    if (!pick) continue;
    byChoice.set(pick, [...(byChoice.get(pick) ?? []), p]);
  }
  const order = (c: string) => {
    const i = question.options.indexOf(c);
    return i === -1 ? 99 : i;
  };
  return [...byChoice.entries()].map(([choice, ps]) => ({ choice, people: ps })).sort((x, y) => order(x.choice) - order(y.choice));
}

/**
 * Everything worth screenshotting about a friend group: how everyone lines up with each
 * other and the questions that split or unite them. Pure, so every friend sees the same facts.
 */
export function buildCircleCards(people: Person[], questions: StanceQuestion[]): CircleCard[] {
  const cards: CircleCard[] = [];
  const valid = new Set(questions.map((q) => q.id));
  const me = people.find((p) => p.isMe);
  const others = people.filter((p) => !p.isMe);
  if (people.length < 2) return cards;

  // 1. Me against everyone, ranked.
  if (me) {
    const rows = others
      .map((person) => ({ person, ...agreement(me, person, valid) }))
      .filter((r) => r.shared >= MIN_SHARED)
      .sort((a, b) => b.pct - a.pct || b.shared - a.shared);
    if (rows.length) {
      const tied = rows.filter((r) => r.pct === rows[0].pct).length;
      const title = tied === 1 ? `${rows[0].person.short} gets u the most` : tied === rows.length ? `All tied at ${rows[0].pct}%` : `${tied}-way tie at the top`;
      cards.push({ kind: 'ranking', id: 'ranking', eyebrow: 'Ur circle, ranked', title, rows });
    }
  }

  // 2. Every pair, so the group sees who matches who.
  const pairs: Array<{ a: Person; b: Person; pct: number; shared: number }> = [];
  for (let i = 0; i < people.length; i++)
    for (let j = i + 1; j < people.length; j++) {
      const r = agreement(people[i], people[j], valid);
      if (r.shared >= MIN_SHARED) pairs.push({ a: people[i], b: people[j], pct: r.pct, shared: r.shared });
    }

  const ranked = [...people].sort((a, b) => Number(b.isMe) - Number(a.isMe) || Object.keys(b.stances).length - Object.keys(a.stances).length);
  const active = ranked.slice(0, MATRIX_MAX);
  if (active.length >= 3) {
    const cells = active.map((a) =>
      active.map((b) => {
        if (a === b) return null;
        const r = agreement(a, b, valid);
        return r.shared >= MIN_SHARED ? { pct: r.pct, shared: r.shared } : null;
      })
    );
    const filled = cells.flat().filter(Boolean).length;
    const title = ranked.length > active.length ? `Top ${active.length} of ${ranked.length}` : 'The whole circle';
    if (filled >= 2) cards.push({ kind: 'matrix', id: 'matrix', eyebrow: 'Who matches who', title, people: active, cells });
  }

  const duo = (id: string, eyebrow: string, title: (a: string, b: string) => string, p: (typeof pairs)[number]) =>
    cards.push(duoCard(id, eyebrow, title(p.a.short, p.b.short), p.a, p.b, questions));
  if (pairs.length >= 2) {
    const byPct = [...pairs].sort((x, y) => y.pct - x.pct || y.shared - x.shared);
    const best = byPct[0];
    const worst = byPct[byPct.length - 1];
    if (best.pct >= CLOSE_PCT) duo('duo-closest', 'Same braincell', (a, b) => `${a} and ${b} think alike`, best);
    if (worst !== best && worst.pct < best.pct && worst.pct < 50) duo('duo-rivals', 'Biggest rivals', (a, b) => `${a} vs ${b}`, worst);
  }

  // 3. Questions: how the circle splits on each one people actually answered.
  const answered = questions
    .map((q) => ({ q, sides: splitOf(q, people) }))
    .map((x) => ({ ...x, total: x.sides.reduce((n, s) => n + s.people.length, 0) }))
    .filter((x) => x.total >= 3);

  // Each question appears on at most one card.
  const used = new Set<string>();
  const take = <T extends { q: StanceQuestion }>(xs: T[], n: number) => {
    const out: T[] = [];
    for (const x of xs) {
      if (out.length === n) break;
      if (used.has(x.q.id)) continue;
      used.add(x.q.id);
      out.push(x);
    }
    return out;
  };
  const who = (p: Person) => (p.isMe ? 'u' : p.short);

  const divisive = answered
    .filter((x) => x.sides.length >= 2)
    .map((x) => ({ ...x, balance: Math.min(...x.sides.map((s) => s.people.length)) / Math.max(...x.sides.map((s) => s.people.length)) }))
    .filter((x) => x.balance >= 0.5)
    .sort((a, b) => b.balance - a.balance || b.total - a.total);
  take(divisive, 3).forEach((x, i) =>
    cards.push({ kind: 'split', id: `split-${x.q.id}`, eyebrow: i === 0 ? 'Splits the circle most' : 'Circle split', title: capitalizePrompt(x.q.question), question: x.q, sides: x.sides, total: x.total })
  );

  const unanimous = answered.filter((x) => x.sides.length === 1).sort((a, b) => b.total - a.total);
  take(unanimous, 3).forEach((x) => {
    const everyone = x.total === people.length;
    cards.push({
      kind: 'split',
      id: `all-${x.q.id}`,
      eyebrow: everyone ? `All ${x.total} agree` : `${x.total} of ${people.length} answered`,
      title: everyone ? `Every one of u picked ${x.sides[0].choice}` : `All ${x.total} who answered picked ${x.sides[0].choice}`,
      question: x.q,
      sides: x.sides,
      total: x.total,
    });
  });

  const lone = answered.filter((x) => x.total >= 4 && x.sides.length === 2 && x.sides.some((s) => s.people.length === 1)).sort((a, b) => b.total - a.total);
  take(lone, 3).forEach((x) => {
    const side = x.sides.find((s) => s.people.length === 1)!;
    cards.push({ kind: 'split', id: `lone-${x.q.id}`, eyebrow: 'Lone wolf', title: `Only ${who(side.people[0])} picked ${side.choice}`, question: x.q, sides: x.sides, total: x.total });
  });

  return cards;
}

/** Two people side by side: how often they agree and where they clash. */
export function duoCard(id: string, eyebrow: string, title: string, a: Person, b: Person, questions: StanceQuestion[]): Extract<CircleCard, { kind: 'duo' }> {
  const agreeOn: string[] = [];
  const clashOn: string[] = [];
  for (const q of questions) {
    const x = a.stances[q.id];
    const y = b.stances[q.id];
    if (!x || !y) continue;
    (x === y ? agreeOn : clashOn).push(q.id);
  }
  const shared = agreeOn.length + clashOn.length;
  return { kind: 'duo', id, eyebrow, title, a, b, pct: shared ? Math.round((agreeOn.length / shared) * 100) : 0, shared, agreeOn, clashOn };
}

/** Turns a personal "did u know" insight into a shareable card of that question. */
export function insightCard(ins: DiscoveryInsight, question: StanceQuestion, people: Person[]): CircleCard {
  const sides = splitOf(question, people);
  return {
    kind: 'split',
    id: `insight-${ins.id}`,
    eyebrow: ins.kind === 'consensus' ? 'Group pick' : ins.kind === 'twins' ? 'Just u two' : ins.kind === 'lone_wolf' ? 'Lone wolf' : 'Nobody',
    title: ins.headline,
    question,
    sides,
    total: sides.reduce((n, s) => n + s.people.length, 0),
  };
}

