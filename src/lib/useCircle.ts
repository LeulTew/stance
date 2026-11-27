import { useMemo } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { UserProfile } from '../types/stance';
import { buildCircleCards, buildPeople, duoCard, insightCard, MIN_SHARED, type CircleCard } from './circleCards';
import { computeDiscoveryInsights } from './insights';

const GUEST: UserProfile = { id: 'guest', handle: 'u', displayName: 'U', monogramColor: '#D6F84A', createdAt: '' };

/** Everything the circle pages show, computed once from synced data. */
export function useCircle() {
  const { user, stances, friends, allQuestions } = useAppStore();
  return useMemo(() => {
    const me = user ?? GUEST;
    const people = buildPeople(me, stances, friends);
    const questionsById = new Map(allQuestions.map((q) => [q.id, q]));
    const circle = buildCircleCards(people, allQuestions);
    const insights = computeDiscoveryInsights({ user: me, myStances: stances, friends, questions: allQuestions });
    const insightCards = insights
      .map((ins) => {
        const q = questionsById.get(ins.questionId);
        return q ? { ins, card: insightCard(ins, q, people) } : null;
      })
      .filter((x): x is { ins: (typeof insights)[number]; card: CircleCard } => Boolean(x));
    const all = [...circle, ...insightCards.map((x) => x.card)];
    // Me and one friend, opened from their profile.
    const you = people.find((p) => p.isMe);
    const friendDuos = you
      ? people
          .filter((p) => !p.isMe)
          .map((p) => duoCard(`me-${p.handle}`, `U and ${p.short}`, `${p.short} vs u`, you, p, allQuestions))
          .filter((c) => c.shared >= MIN_SHARED)
      : [];
    return { people, questionsById, circle, insights, insightCards, all, friendDuos };
  }, [user, stances, friends, allQuestions]);
}
