import type {
  DiscoveryInsight,
  FriendRecord,
  StanceQuestion,
  UserProfile,
  VerdictComparison,
} from '../types/stance';
import { capitalizePrompt, formatPlural } from './format';

export function computeVerdictStamp(percent: number, overlapCount: number): {
  stamp: string;
  note: string;
} {
  if (overlapCount === 0) {
    return {
      stamp: 'Uncharted',
      note: 'Answer a few shared questions first.',
    };
  }
  if (percent === 100) {
    return {
      stamp: 'Same Braincell',
      note: '100% locked. You two picked identically on every question.',
    };
  }
  if (percent >= 85) {
    return {
      stamp: 'Same Wavelength',
      note: 'Almost identical, with just enough smoke to keep it fun.',
    };
  }
  if (percent >= 68) {
    return {
      stamp: 'Locked In',
      note: 'Same vibe, still spicy enough to argue at dinner.',
    };
  }
  if (percent >= 48) {
    return {
      stamp: '50/50 Split',
      note: 'Half agree, half war. Never a quiet chat.',
    };
  }
  if (percent >= 28) {
    return {
      stamp: 'Split Screen',
      note: 'Opposite instincts on almost every real call.',
    };
  }
  return {
    stamp: 'Instant War Zone',
    note: 'Total opposite instincts. Do not hand them the aux cord.',
  };
}

export function computeComparison(params: {
  myStances: Record<string, string>;
  targetName: string;
  targetHandle: string;
  targetColor: string;
  targetAvatar?: string;
  targetStances: Record<string, string>;
  questionPool: StanceQuestion[];
  focusQuestionIds?: string[];
}): VerdictComparison {
  const byId = new Map(params.questionPool.map((q) => [q.id, q]));
  const candidateIds = params.focusQuestionIds ?? Object.keys(params.targetStances);

  const sameWavelength: VerdictComparison['sameWavelength'] = [];
  const instantWarZone: VerdictComparison['instantWarZone'] = [];
  const unansweredByMe: StanceQuestion[] = [];

  const seen = new Set<string>();
  for (const qId of candidateIds) {
    if (seen.has(qId)) continue;
    seen.add(qId);
    const question = byId.get(qId);
    if (!question) continue;
    const theirChoice = params.targetStances[qId];
    if (!theirChoice) continue;

    const myChoice = params.myStances[qId];
    if (!myChoice) {
      unansweredByMe.push(question);
      continue;
    }

    if (myChoice === theirChoice) {
      sameWavelength.push({ question, myChoice, theirChoice });
    } else {
      instantWarZone.push({ question, myChoice, theirChoice });
    }
  }

  const overlapCount = sameWavelength.length + instantWarZone.length;
  const matchPercent =
    overlapCount > 0 ? Math.round((sameWavelength.length / overlapCount) * 100) : 0;
  const { stamp, note } = computeVerdictStamp(matchPercent, overlapCount);

  return {
    targetName: params.targetName,
    targetHandle: params.targetHandle,
    targetColor: params.targetColor,
    ...(params.targetAvatar ? { targetAvatar: params.targetAvatar } : {}),
    matchPercent,
    verdictStamp: stamp,
    verdictNote: note,
    overlapCount,
    sameWavelength,
    instantWarZone,
    unansweredByMe,
  };
}

function formatNameList(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

function shortDisplayLabel(displayName: string, handle: string): string {
  const rawFirst = displayName.trim().split(/\s+/)[0] ?? '';
  if (!rawFirst || rawFirst.includes('@') || rawFirst.length > 16) {
    return `@${handle}`;
  }
  return rawFirst;
}

const REJECTION_PATTERNS = new Set([
  'Criminal offense',
  'Neither',
  'Completely wrong',
  'OFF',
  'Instant skip',
  'Ghost silently',
  'No not a sandwich',
]);

export function computeDiscoveryInsights(params: {
  user: UserProfile;
  myStances: Record<string, string>;
  friends: FriendRecord[];
  questions: StanceQuestion[];
}): DiscoveryInsight[] {
  const accepted = params.friends.filter((f) => f.status === 'accepted');
  const insights: DiscoveryInsight[] = [];

  for (const q of params.questions) {
    const participants: Array<{
      handle: string;
      firstName: string;
      choice: string;
      isMe: boolean;
    }> = [];

    const myPick = params.myStances[q.id];
    if (myPick) {
      participants.push({
        handle: params.user.handle,
        firstName: 'u',
        choice: myPick,
        isMe: true,
      });
    }

    for (const friend of accepted) {
      const pick = friend.stances[q.id];
      if (pick) {
        participants.push({
          handle: friend.profile.handle,
          firstName: shortDisplayLabel(friend.profile.displayName, friend.profile.handle),
          choice: pick,
          isMe: false,
        });
      }
    }

    if (participants.length < 2 || !myPick) continue;

    const groups = new Map<string, typeof participants>();
    for (const p of participants) {
      const arr = groups.get(p.choice) ?? [];
      arr.push(p);
      groups.set(p.choice, arr);
    }

    const matching = groups.get(myPick) ?? [];
    const friendNames = matching.filter((m) => !m.isMe).map((m) => m.firstName);

    // 1. Collective rejection ("None of u mess with...")
    if (REJECTION_PATTERNS.has(myPick) && matching.length >= 3 && matching.length === participants.length) {
      const subject = q.question.replace(/ yes or crime$/i, '').replace(/ on or off$/i, '');
      insights.push({
        id: `rej-${q.id}`,
        kind: 'rejection',
        questionId: q.id,
        questionText: q.question,
        category: q.category,
        headline:
          myPick === 'Criminal offense'
            ? `None of u mess with ${subject}`
            : `All ${matching.length} of u picked ${myPick}`,
        detail: `U and ${formatNameList(friendNames)} all picked "${myPick}".`,
        choiceLabel: myPick,
        participantHandles: matching.map((m) => m.handle),
        highlightWords: [myPick],
      });
      continue;
    }

    // 2. Group Pick (3+ people agree including me)
    if (matching.length >= 3) {
      const headlineNames = matching.map((m) => m.firstName);
      insights.push({
        id: `cons-${q.id}`,
        kind: 'consensus',
        questionId: q.id,
        questionText: q.question,
        category: q.category,
        headline: `Did u know ${formatNameList(headlineNames)} all picked ${myPick}?`,
        detail: `${matching.length} of ${participants.length} picked ${myPick}.`,
        choiceLabel: myPick,
        participantHandles: matching.map((m) => m.handle),
        highlightWords: [myPick, ...friendNames.slice(0, 2)],
      });
      continue;
    }

    // 3. Just Us Two (only me and 1 friend out of 3+ respondents)
    if (matching.length === 2 && participants.length >= 3) {
      const other = matching.find((m) => !m.isMe);
      if (other) {
        insights.push({
          id: `twin-${q.id}`,
          kind: 'twins',
          questionId: q.id,
          questionText: q.question,
          category: q.category,
          headline: `Only u and ${other.firstName} backed ${myPick}`,
          detail: `Everyone else split away on "${capitalizePrompt(q.question)}".`,
          choiceLabel: myPick,
          participantHandles: matching.map((m) => m.handle),
          highlightWords: [other.firstName, myPick],
        });
        continue;
      }
    }

    // 4. Lone wolf take (I am the only one out of 3+ respondents)
    if (matching.length === 1 && participants.length >= 3) {
      const otherFriends = participants.filter((p) => !p.isMe).length;
      insights.push({
        id: `wolf-${q.id}`,
        kind: 'lone_wolf',
        questionId: q.id,
        questionText: q.question,
        category: q.category,
        headline: `Only u picked ${myPick}`,
        detail: `${formatPlural(otherFriends, 'friend')} went the other way on "${capitalizePrompt(q.question)}".`,
        choiceLabel: myPick,
        participantHandles: [params.user.handle],
        highlightWords: [myPick],
      });
    }
  }

  return insights;
}
