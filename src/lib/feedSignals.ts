import { getRuntime } from './runtime';

export type FeedInteractionKind = 'open' | 'share' | 'vote' | 'more' | 'less';

export interface ImpressionEntry {
  count: number;
  lastSeenAt: number;
}

export interface FeedSignals {
  version: 1;
  impressions: Record<string, ImpressionEntry>;
  reactions: Record<string, 'more' | 'less'>;
  opens: Record<string, number>;
  shares: Record<string, number>;
  votes: Record<string, number>;
  categoryAffinity: Record<string, number>;
  friendAffinity: Record<string, number>;
  kindAffinity: Record<string, number>;
  lastResetAt: number;
}

export interface FeedInteractionEvent {
  itemKey: string;
  type: FeedInteractionKind;
  category: string;
  kind: string;
  handles: string[];
}

const STORAGE_PREFIX = 'stance_feed_signals_v1';
const MAX_IMPRESSIONS = 140;
const MAX_EVENTS = 120;
const AFFINITY_MIN = -4;
const AFFINITY_MAX = 8;

const INTERACTION_WEIGHTS: Record<
  FeedInteractionKind,
  { category: number; kind: number; friend: number }
> = {
  vote: { category: 1.6, kind: 0.9, friend: 0.7 },
  share: { category: 2.0, kind: 1.2, friend: 1.0 },
  open: { category: 1.1, kind: 0.7, friend: 0.5 },
  more: { category: 2.2, kind: 1.4, friend: 0.9 },
  less: { category: -2.0, kind: -1.4, friend: -0.5 },
};

function sanitizeSegment(raw: string | null | undefined): string {
  const cleaned = (raw ?? 'guest').trim().toLowerCase().replace(/[^a-z0-9:_-]/g, '');
  return cleaned.slice(0, 40) || 'guest';
}

export function feedSignalsStorageKey(ownerKey?: string | null): string {
  const rt = getRuntime();
  const ns = sanitizeSegment(rt.authNamespace ?? 'web');
  const owner = sanitizeSegment(ownerKey ?? 'guest');
  return `${STORAGE_PREFIX}:${ns}:${owner}`;
}

export function createEmptyFeedSignals(now = Date.now()): FeedSignals {
  return {
    version: 1,
    impressions: {},
    reactions: {},
    opens: {},
    shares: {},
    votes: {},
    categoryAffinity: {},
    friendAffinity: {},
    kindAffinity: {},
    lastResetAt: now,
  };
}

function clampAffinity(value: number): number {
  return Math.max(AFFINITY_MIN, Math.min(AFFINITY_MAX, Number(value.toFixed(3))));
}

function bumpAffinity(
  map: Record<string, number>,
  key: string,
  delta: number,
): Record<string, number> {
  if (!key || !Number.isFinite(delta) || delta === 0) return map;
  const next = clampAffinity((map[key] ?? 0) + delta);
  if (next === 0) {
    const copy = { ...map };
    delete copy[key];
    return copy;
  }
  return { ...map, [key]: next };
}

function pruneImpressions(
  map: Record<string, ImpressionEntry>,
  limit = MAX_IMPRESSIONS,
): Record<string, ImpressionEntry> {
  const entries = Object.entries(map);
  if (entries.length <= limit) return map;
  entries.sort((a, b) => b[1].lastSeenAt - a[1].lastSeenAt);
  return Object.fromEntries(entries.slice(0, limit));
}

function pruneNumberMap(
  map: Record<string, number>,
  limit = MAX_EVENTS,
): Record<string, number> {
  const entries = Object.entries(map);
  if (entries.length <= limit) return map;
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, limit));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cleanNumberRecord(raw: unknown): Record<string, number> {
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

function cleanImpressions(raw: unknown): Record<string, ImpressionEntry> {
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, ImpressionEntry> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (
      isPlainRecord(v) &&
      typeof v.count === 'number' &&
      Number.isFinite(v.count) &&
      typeof v.lastSeenAt === 'number' &&
      Number.isFinite(v.lastSeenAt)
    ) {
      out[k] = { count: Math.max(0, Math.round(v.count)), lastSeenAt: v.lastSeenAt };
    }
  }
  return pruneImpressions(out);
}

function cleanReactions(raw: unknown): Record<string, 'more' | 'less'> {
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, 'more' | 'less'> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === 'more' || v === 'less') out[k] = v;
  }
  return out;
}

/** Loads scoped FYP preference signals safely from localStorage. */
export function loadFeedSignals(ownerKey?: string | null): FeedSignals {
  const fallback = createEmptyFeedSignals();
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(feedSignalsStorageKey(ownerKey));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<FeedSignals> | null;
    if (!parsed || parsed.version !== 1) return fallback;
    return {
      version: 1,
      impressions: cleanImpressions(parsed.impressions),
      reactions: cleanReactions(parsed.reactions),
      opens: pruneNumberMap(cleanNumberRecord(parsed.opens)),
      shares: pruneNumberMap(cleanNumberRecord(parsed.shares)),
      votes: pruneNumberMap(cleanNumberRecord(parsed.votes)),
      categoryAffinity: cleanNumberRecord(parsed.categoryAffinity),
      friendAffinity: cleanNumberRecord(parsed.friendAffinity),
      kindAffinity: cleanNumberRecord(parsed.kindAffinity),
      lastResetAt:
        typeof parsed.lastResetAt === 'number' && Number.isFinite(parsed.lastResetAt)
          ? parsed.lastResetAt
          : fallback.lastResetAt,
    };
  } catch {
    return fallback;
  }
}

/** Persists scoped FYP preference signals safely to localStorage. */
export function saveFeedSignals(signals: FeedSignals, ownerKey?: string | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(feedSignalsStorageKey(ownerKey), JSON.stringify(signals));
  } catch {
    // Ignore private webview or storage-full errors cleanly.
  }
}

/** Records batched card impressions without mutating affinity vectors. */
export function recordFeedImpressions(
  signals: FeedSignals,
  itemKeys: ReadonlyArray<string>,
  now = Date.now(),
): FeedSignals {
  if (itemKeys.length === 0) return signals;
  let changed = false;
  const impressions = { ...signals.impressions };

  for (const key of itemKeys) {
    if (!key) continue;
    const prev = impressions[key];
    // Debounce repeat impressions within 2 minutes to prevent scroll churn spikes.
    if (prev && now - prev.lastSeenAt < 120_000) continue;
    impressions[key] = {
      count: Math.min(20, (prev?.count ?? 0) + 1),
      lastSeenAt: now,
    };
    changed = true;
  }

  if (!changed) return signals;
  return {
    ...signals,
    impressions: pruneImpressions(impressions),
  };
}

/** Applies weighted implicit or explicit user engagement to the local taste vector. */
export function recordFeedInteraction(
  signals: FeedSignals,
  event: FeedInteractionEvent,
  now = Date.now(),
): FeedSignals {
  const weights = INTERACTION_WEIGHTS[event.type];
  const isToggleOff =
    (event.type === 'more' || event.type === 'less') &&
    signals.reactions[event.itemKey] === event.type;
  const mult = isToggleOff ? -1 : 1;

  const categoryAffinity = bumpAffinity(
    signals.categoryAffinity,
    event.category,
    weights.category * mult,
  );
  const kindAffinity = bumpAffinity(
    signals.kindAffinity,
    event.kind,
    weights.kind * mult,
  );
  let friendAffinity = signals.friendAffinity;

  for (const handle of event.handles) {
    if (handle) {
      friendAffinity = bumpAffinity(friendAffinity, handle, weights.friend * mult);
    }
  }

  const reactions = { ...signals.reactions };
  const opens = { ...signals.opens };
  const shares = { ...signals.shares };
  const votes = { ...signals.votes };

  if (isToggleOff) {
    delete reactions[event.itemKey];
  } else if (event.type === 'more' || event.type === 'less') {
    reactions[event.itemKey] = event.type;
  } else if (event.type === 'open') {
    opens[event.itemKey] = now;
  } else if (event.type === 'share') {
    shares[event.itemKey] = now;
  } else if (event.type === 'vote') {
    votes[event.itemKey] = now;
  }

  return {
    ...signals,
    reactions,
    opens: pruneNumberMap(opens),
    shares: pruneNumberMap(shares),
    votes: pruneNumberMap(votes),
    categoryAffinity,
    friendAffinity,
    kindAffinity,
  };
}

/** Softens recent impression fatigue and clears negative item hides when the user reshuffles. */
export function resetFeedSessionNoise(signals: FeedSignals, now = Date.now()): FeedSignals {
  const softened: Record<string, ImpressionEntry> = {};
  for (const [key, entry] of Object.entries(signals.impressions)) {
    const nextCount = Math.floor(entry.count / 2);
    if (nextCount > 0) {
      softened[key] = { count: nextCount, lastSeenAt: entry.lastSeenAt };
    }
  }

  const reactions: Record<string, 'more' | 'less'> = {};
  for (const [key, value] of Object.entries(signals.reactions)) {
    if (value === 'more') reactions[key] = value;
  }

  return {
    ...signals,
    impressions: softened,
    reactions,
    lastResetAt: now,
  };
}
