import type { StanceQuestion } from '../types/stance';
import { GUEST, type LocalStore } from './localDb';
import { isValidChoice, isValidCustomQuestion } from './validate';

const LEGACY_KEY = 'where_u_stand_state_v1';

/** Picks the old handle-only sign-in filled in for demo players. They were never the player's own. */
const OLD_DEMO_PICKS: Record<string, string> = {
  Q001: 'Team Iron Man',
  Q002: 'Slytherin',
  Q014: 'Vegeta',
  Q026: 'Kendrick',
  Q037: 'Ronaldo',
  Q047: 'iPhone',
  Q052: 'Dark mode',
  Q059: 'Criminal offense',
  Q060: 'Coffee',
  Q072: 'Night owl',
  Q073: 'Texting',
  Q084: 'Brutal honesty',
  Q085: 'Keep receipts',
  Q096: 'More wheels',
  Q097: '1 silverback gorilla',
  Q098: 'Cereal first',
};
const OLD_SAMPLE_QUESTION_IDS = new Set(['C001', 'C002']);

/**
 * Moves the player's own picks and questions out of the old localStorage blob into the device
 * database as guest data, and drops the sample friends and sample picks. Runs once.
 */
export async function migrateLegacyStorage(store: LocalStore): Promise<void> {
  if (await store.getKv<boolean>('legacyMigrated')) return;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LEGACY_KEY);
  } catch {
    // storage can be blocked
  }
  let parsed: { user?: { handle?: string } | null; stances?: Record<string, string>; customQuestions?: StanceQuestion[] } | null = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  if (parsed) {
    const picks = { ...(parsed.stances ?? {}) };
    const allDemo = Object.entries(OLD_DEMO_PICKS).every(([id, c]) => picks[id] === c);
    if (allDemo) for (const id of Object.keys(OLD_DEMO_PICKS)) delete picks[id];

    // Oldest possible time: an old device's picks never beat picks an account made anywhere else.
    const at = 1;
    await store.putStances(
      Object.entries(picks)
        .filter(([id, c]) => /^Q\d{3}$|^C[0-9A-Z]{4,32}$/.test(id) && isValidChoice(c))
        .map(([questionId, choice]) => ({ owner: GUEST, questionId, choice, at, dirty: false }))
    );
    const mine = (parsed.customQuestions ?? []).filter(
      (q) => isValidCustomQuestion(q) && !OLD_SAMPLE_QUESTION_IDS.has(q.id) && Boolean(parsed.user?.handle) && q.creatorHandle === parsed.user!.handle
    );
    await store.putCustoms(mine.map((question) => ({ owner: GUEST, question, source: 'mine' as const, dirty: false })));
  }
  await store.setKv('legacyMigrated', true);
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // ignore
  }
}
