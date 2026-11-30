import {
  FireIcon,
  Layers01Icon,
  LayoutIcon,
  ShuffleIcon,
  SparklesIcon,
} from '@hugeicons/core-free-icons';
import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { CircleCardView } from '../components/CircleCardView';
import { DiscoverFeedCard, DiscoverStackDeck } from '../components/DiscoverCards';
import { SegmentedTabs, type SegmentedOption } from '../components/SegmentedTabs';
import { Empty, Icon } from '../components/kit';
import {
  loadFeedSignals,
  recordFeedImpressions,
  recordFeedInteraction,
  resetFeedSessionNoise,
  saveFeedSignals,
  type FeedSignals,
} from '../lib/feedSignals';
import {
  computeCirclePulse,
  rankDiscoveryFeed,
  type FeedEntry,
  type FeedFilter,
} from '../lib/fypRanker';
import { formatPlural } from '../lib/format';
import { getRuntime } from '../lib/runtime';
import { shareLink } from '../lib/share';
import { haptic, setVerticalSwipesEnabled } from '../lib/telegram';
import { useCircle } from '../lib/useCircle';
import { useAppStore } from '../store/useAppStore';

type ViewMode = 'feed' | 'stack';

const VIEW_MODES: ReadonlyArray<SegmentedOption<ViewMode>> = [
  { value: 'feed', label: 'Feed' },
  { value: 'stack', label: 'Stack' },
];

const FILTERS: Array<{ id: FeedFilter; label: string }> = [
  { id: 'for_you', label: 'For u' },
  { id: 'tiebreaker', label: 'Needs u' },
  { id: 'consensus', label: 'Group pick' },
  { id: 'twins', label: 'Just u two' },
  { id: 'lone_wolf', label: 'Lone wolf' },
  { id: 'rejection', label: 'Nobody' },
];

export function DiscoverPage() {
  const { user, friends, stances, setStance } = useAppStore();
  const { people: circlePeople, circle, insights, questionsById } = useCircle();
  const ownerKey = user?.handle ?? 'guest';

  const [viewMode, setViewMode] = useState<ViewMode>('feed');
  const [filter, setFilter] = useState<FeedFilter>('for_you');
  const [seed, setSeed] = useState(7);
  const [orderVersion, setOrderVersion] = useState(0);
  const [pinnedTiebreakers, setPinnedTiebreakers] = useState<Set<string>>(() => new Set());
  const [signals, setSignals] = useState<FeedSignals>(() => loadFeedSignals(ownerKey));
  const [orderSignals, setOrderSignals] = useState<FeedSignals>(() => loadFeedSignals(ownerKey));

  useEffect(() => {
    const loaded = loadFeedSignals(ownerKey);
    setSignals(loaded);
    setOrderSignals(loaded);
  }, [ownerKey]);

  // Prevent Telegram pull-down minimize gesture while swiping through full-height vertical stack cards.
  useEffect(() => {
    if (!getRuntime().isTma) return;
    if (viewMode !== 'stack') return;
    setVerticalSwipesEnabled(false);
    return () => setVerticalSwipesEnabled(true);
  }, [viewMode]);

  const acceptedFriends = useMemo(
    () => friends.filter((f) => f.status === 'accepted'),
    [friends],
  );
  const me = circlePeople[0];

  const pulse = useMemo(
    () => computeCirclePulse(circlePeople, questionsById, stances),
    [circlePeople, questionsById, stances],
  );

  // Order only refreshes on filter, shuffle, explicit mute, or new friend data so cards never jump mid-tap.
  const orderKeys = useMemo(() => {
    const ranked = rankDiscoveryFeed({
      people: circlePeople,
      questionsById,
      insights,
      signals: orderSignals,
      filter,
      seed,
      limit: 28,
      pinnedTiebreakers,
    });
    return ranked.map((e) => e.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circlePeople.length, insights, questionsById, orderSignals, filter, seed, orderVersion]);

  const shown = useMemo(() => {
    const fresh = rankDiscoveryFeed({
      people: circlePeople,
      questionsById,
      insights,
      signals: orderSignals,
      filter,
      seed,
      limit: 40,
      pinnedTiebreakers,
    });
    const byKey = new Map(fresh.map((e) => [e.key, e]));
    const ordered = orderKeys
      .map((k) => byKey.get(k))
      .filter((e): e is FeedEntry => Boolean(e))
      .filter((e) => signals.reactions[e.key] !== 'less');

    for (const item of fresh) {
      if (!ordered.some((o) => o.key === item.key) && signals.reactions[item.key] !== 'less') {
        if (ordered.length < 28) ordered.push(item);
      }
    }
    return ordered;
  }, [
    circlePeople,
    questionsById,
    insights,
    orderSignals,
    filter,
    seed,
    pinnedTiebreakers,
    orderKeys,
    signals.reactions,
  ]);

  // Record top visible feed impressions once per batch without triggering re-sort loops.
  useEffect(() => {
    if (viewMode !== 'feed' || shown.length === 0) return;
    const keys = shown.slice(0, 6).map((e) => e.key);
    setSignals((prev) => {
      const next = recordFeedImpressions(prev, keys);
      if (next !== prev) saveFeedSignals(next, ownerKey);
      return next;
    });
  }, [viewMode, shown, ownerKey]);

  const handleSlideActive = useCallback(
    (entry: FeedEntry) => {
      setSignals((prev) => {
        const next = recordFeedImpressions(prev, [entry.key]);
        if (next !== prev) saveFeedSignals(next, ownerKey);
        return next;
      });
    },
    [ownerKey],
  );

  const commitInteraction = useCallback(
    (
      entry: FeedEntry,
      type: 'open' | 'share' | 'vote' | 'more' | 'less',
      reRankNow = false,
    ) => {
      setSignals((prev) => {
        const next = recordFeedInteraction(prev, {
          itemKey: entry.key,
          type,
          category: entry.category,
          kind: entry.kind,
          handles: entry.participantHandles,
        });
        saveFeedSignals(next, ownerKey);
        if (reRankNow) setOrderSignals(next);
        return next;
      });
    },
    [ownerKey],
  );

  const handleVote = useCallback(
    (entry: FeedEntry, choice: string) => {
      const ok = setStance(entry.questionId, choice);
      if (!ok) {
        if (getRuntime().isTma) haptic('error');
        toast.error('Could not save that pick.');
        return;
      }
      if (getRuntime().isTma) haptic('pick');
      setPinnedTiebreakers((prev) => {
        const next = new Set(prev);
        next.add(entry.questionId);
        return next;
      });
      commitInteraction(entry, 'vote', false);
    },
    [setStance, commitInteraction],
  );

  const handleReact = useCallback(
    (entry: FeedEntry, type: 'more' | 'less') => {
      if (getRuntime().isTma) haptic('tap');
      const wasActive = signals.reactions[entry.key] === type;
      commitInteraction(entry, type, type === 'less');
      if (type === 'less' && !wasActive) {
        toast('Tuning ur feed mix');
      } else if (type === 'more' && !wasActive) {
        toast.success('More picks like this queued');
      }
    },
    [signals.reactions, commitInteraction],
  );

  const handleOpen = useCallback(
    (entry: FeedEntry) => {
      if (getRuntime().isTma) haptic('tap');
      commitInteraction(entry, 'open', false);
    },
    [commitInteraction],
  );

  const handleShare = useCallback(
    async (entry: FeedEntry) => {
      if (getRuntime().isTma) haptic('tap');
      commitInteraction(entry, 'share', false);
      const url = `${window.location.origin}/play/${entry.questionId}`;
      await shareLink({
        title: 'Stance',
        text: `${entry.headline}. Drop ur pick on "${entry.question.question}"`,
        url,
      });
    },
    [commitInteraction],
  );

  const handleShuffle = useCallback(() => {
    if (getRuntime().isTma) haptic('tap');
    setSeed((s) => s + 1);
    setOrderVersion((v) => v + 1);
    setSignals((prev) => {
      const reset = resetFeedSessionNoise(prev);
      saveFeedSignals(reset, ownerKey);
      setOrderSignals(reset);
      return reset;
    });
  }, [ownerKey]);

  const count = me ? Object.keys(me.stances).length : 0;

  return (
    <div>
      <header className="flex items-center justify-between gap-2 pb-4 pt-2">
        <h1 className="poster whitespace-nowrap text-[38px] sm:text-[54px]">Did u know</h1>
        {acceptedFriends.length > 0 && (
          <div className="w-[126px] shrink-0 sm:w-[148px]">
            <SegmentedTabs
              options={VIEW_MODES}
              value={viewMode}
              onChange={setViewMode}
              ariaLabel="Discover layout"
              mode="group"
            />
          </div>
        )}
      </header>

      {acceptedFriends.length === 0 ? (
        <Empty
          art="/assets/obj/mirror.png"
          title="Answer with a friend to unlock did u know"
          body={
            count
              ? `U picked ${formatPlural(count, 'question')}. Add a friend to see where u line up and break group ties.`
              : 'Pick a deck, add one friend, and come back.'
          }
          action={
            <Link to="/friends" className="btn btn-volt">
              Add a friend
            </Link>
          }
        />
      ) : (
        <>
          {viewMode === 'feed' && circle.length > 0 && (
            <section className="mb-5" aria-label="Ur circle">
              <div className="mb-2.5 flex items-baseline justify-between gap-2">
                <h2 className="poster text-2xl text-bone">Ur circle</h2>
                <span className="font-mono text-[11px] uppercase tracking-wider text-dust">
                  {circle.length} cards
                </span>
              </div>
              <div className="relative">
                <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 pr-8">
                  {circle.map((c) => (
                    <li
                      key={c.id}
                      className="w-[62%] max-w-[238px] shrink-0 snap-start"
                    >
                      <Link
                        to={`/card/${c.id}`}
                        className="lift block rounded-[22px] focus-visible:outline-none"
                      >
                        <CircleCardView
                          card={c}
                          questionsById={questionsById}
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 -right-4 w-8 bg-gradient-to-l from-ink to-transparent"
                />
              </div>
            </section>
          )}

          {viewMode === 'feed' && (pulse.tiebreakerCount > 0 || pulse.unanimousCount > 0 || pulse.splitCount > 0) && (
            <section
              aria-label="Circle groupthink pulse"
              className="mb-4 grid grid-cols-3 gap-2"
            >
              <button
                type="button"
                onClick={() => {
                  if (getRuntime().isTma) haptic('tap');
                  setFilter(pulse.tiebreakerCount > 0 ? 'tiebreaker' : 'for_you');
                }}
                className="flex min-h-14 flex-col justify-between rounded-[18px] bg-ink-2 px-2.5 py-2.5 text-left transition-colors active:bg-ink-3 sm:px-3"
              >
                <span className="flex items-center gap-1 whitespace-nowrap font-mono text-[9px] uppercase tracking-wider text-volt sm:text-[10px]">
                  <Icon icon={FireIcon} size={12} stroke={2.3} />
                  <span>Need u</span>
                </span>
                <span className="poster tnum text-2xl text-bone">
                  {pulse.tiebreakerCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (getRuntime().isTma) haptic('tap');
                  setFilter('consensus');
                }}
                className="flex min-h-14 flex-col justify-between rounded-[18px] bg-ink-2 px-2.5 py-2.5 text-left transition-colors active:bg-ink-3 sm:px-3"
              >
                <span className="flex items-center gap-1 whitespace-nowrap font-mono text-[9px] uppercase tracking-wider text-dust sm:text-[10px]">
                  <Icon icon={SparklesIcon} size={12} stroke={2.1} />
                  <span>Locks</span>
                </span>
                <span className="poster tnum text-2xl text-bone">
                  {pulse.unanimousCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (getRuntime().isTma) haptic('tap');
                  setFilter('for_you');
                }}
                className="flex min-h-14 flex-col justify-between rounded-[18px] bg-ink-2 px-2.5 py-2.5 text-left transition-colors active:bg-ink-3 sm:px-3"
              >
                <span className="flex items-center gap-1 whitespace-nowrap font-mono text-[9px] uppercase tracking-wider text-dust sm:text-[10px]">
                  <Icon icon={Layers01Icon} size={12} stroke={2.1} />
                  <span>Splits</span>
                </span>
                <span className="poster tnum text-2xl text-bone">
                  {pulse.splitCount}
                </span>
              </button>
            </section>
          )}

          <div className="mb-4 flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <div
                className="no-scrollbar flex gap-2 overflow-x-auto pb-1 pr-6"
                role="tablist"
                aria-label="Feed mix filter"
              >
                {FILTERS.map((f) => {
                  const selected = filter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => {
                        if (getRuntime().isTma) haptic('tap');
                        setFilter(f.id);
                      }}
                      className="chip shrink-0"
                    >
                      <span>{f.label}</span>
                      {f.id === 'tiebreaker' && pulse.tiebreakerCount > 0 && (
                        <span
                          className={`tnum grid h-5 min-w-5 place-items-center rounded-full px-1 font-mono text-[10px] ${
                            selected ? 'bg-ink text-volt' : 'bg-volt text-ink'
                          }`}
                        >
                          {pulse.tiebreakerCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-ink to-transparent"
              />
            </div>

            <button
              type="button"
              onClick={handleShuffle}
              aria-label="Shuffle mix"
              title="Fresh mix"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-ink-2 text-bone transition-transform active:scale-95"
            >
              <Icon icon={ShuffleIcon} size={18} stroke={2.1} />
            </button>
          </div>

          {shown.length === 0 ? (
            <Empty
              art="/assets/obj/sparkles.png"
              title="No picks in this mix yet"
              body={
                filter === 'tiebreaker'
                  ? 'U answered every split ur friends started so far. Switch to For u or play a new deck.'
                  : 'Play another deck with friends or reset ur tuned mix.'
              }
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  {filter !== 'for_you' ? (
                    <button
                      type="button"
                      onClick={() => setFilter('for_you')}
                      className="btn btn-volt"
                    >
                      Back to For u
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleShuffle}
                      className="btn btn-volt"
                    >
                      Reset mix
                    </button>
                  )}
                  <Link to="/play/all-106" className="btn btn-ghost">
                    <Icon icon={LayoutIcon} size={18} />
                    <span>Play deck</span>
                  </Link>
                </div>
              }
            />
          ) : viewMode === 'stack' ? (
            <DiscoverStackDeck
              entries={shown}
              reactions={signals.reactions}
              onVote={handleVote}
              onReact={handleReact}
              onOpen={handleOpen}
              onShare={handleShare}
              onActiveSlideChange={handleSlideActive}
            />
          ) : (
            <ul className="space-y-3.5" aria-label="Ranked discovery feed">
              <AnimatePresence initial={false}>
                {shown.map((entry, idx) => (
                  <DiscoverFeedCard
                    key={entry.key}
                    entry={entry}
                    reaction={signals.reactions[entry.key]}
                    index={idx}
                    onVote={handleVote}
                    onReact={handleReact}
                    onOpen={handleOpen}
                    onShare={handleShare}
                  />
                ))}
              </AnimatePresence>
            </ul>
          )}
        </>
      )}
    </div>
  );
}
