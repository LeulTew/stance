import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { FriendFilterBar } from '../components/FriendFilterBar';
import { Avatar, BackButton, Empty } from '../components/kit';
import { MIN_SHARED } from '../lib/circleCards';
import { formatPlural } from '../lib/format';
import { resolveFriendScope, type CategoryFilterId, type PackFilterId } from '../lib/friendFilters';
import { computeComparison } from '../lib/insights';
import { confirmDialog } from '../lib/telegram';
import { useAppStore } from '../store/useAppStore';
import { CATEGORY_ORDER, tone } from '../theme/palette';
import { PickRow } from './VerdictPage';

type Filter = 'all' | 'same' | 'war' | 'unplayed';

export function FriendProfilePage() {
  const { handle } = useParams();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const { authState, sync, friends, stances, packs, allQuestions, customQuestions, refreshCircle, removeFriend } = useAppStore();
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [removing, setRemoving] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (cat: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });

  useEffect(() => {
    if (authState === 'signedIn' && sync.online) void refreshCircle();
  }, [authState, sync.online, refreshCircle]);

  const friend = friends.find((f) => f.profile.handle === handle && f.status === 'accepted');
  const pairStanceSets = useMemo(() => (friend ? [stances, friend.stances] : [stances]), [stances, friend]);

  const { packScopes, activePack, categoryScopes, activeCat, scopedQuestions, scopedIds } = useMemo(
    () =>
      resolveFriendScope({
        rawPack: params.get('pack'),
        rawCat: params.get('cat'),
        packs,
        allQuestions,
        customQuestions,
        stanceSets: pairStanceSets,
      }),
    [params, packs, allQuestions, customQuestions, pairStanceSets]
  );

  const setScope = (nextPack: PackFilterId, nextCat: CategoryFilterId) => {
    const next = new URLSearchParams();
    if (nextPack !== 'all') next.set('pack', nextPack);
    if (nextCat !== 'all') next.set('cat', nextCat);
    setParams(next, { replace: true });
  };

  const c = useMemo(
    () =>
      friend &&
      computeComparison({
        myStances: stances,
        targetName: friend.profile.displayName,
        targetHandle: friend.profile.handle,
        targetColor: friend.profile.monogramColor,
        targetAvatar: friend.profile.avatar,
        targetStances: friend.stances,
        questionPool: allQuestions,
        focusQuestionIds: scopedIds,
      }),
    [friend, stances, allQuestions, scopedIds]
  );

  if (!friend || !c) {
    return (
      <Empty
        art="/assets/obj/dotted-line-face.png"
        title="Not in ur circle"
        body={`No friend called @${handle ?? ''} yet.`}
        action={
          <Link to="/friends" className="btn btn-volt">
            Back to friends
          </Link>
        }
      />
    );
  }

  const playedInScope = scopedQuestions.filter((q) => Boolean(friend.stances[q.id]));
  const unplayedInScope = scopedQuestions.filter((q) => !friend.stances[q.id]);
  const scopedFiltered = activePack !== 'all' || activeCat !== 'all';
  const showMatchPct = c.overlapCount > 0 && (!scopedFiltered || playedInScope.length >= scopedQuestions.length);

  const sourceQuestions =
    filter === 'unplayed'
      ? unplayedInScope
      : filter === 'all' && activePack !== 'all'
        ? scopedQuestions
        : playedInScope;

  const rows = sourceQuestions
    .map((q) => ({ q, theirs: friend.stances[q.id], mine: stances[q.id] }))
    .filter((r) =>
      filter === 'same'
        ? Boolean(r.theirs && r.mine === r.theirs)
        : filter === 'war'
          ? Boolean(r.theirs && r.mine && r.mine !== r.theirs)
          : true
    );

  const groups = [...CATEGORY_ORDER, 'Custom' as const]
    .map((cat) => {
      const items = rows.filter((r) => r.q.category === cat);
      const sameCount = items.filter((r) => r.theirs && r.mine === r.theirs).length;
      const sharedCount = items.filter((r) => r.theirs && r.mine).length;
      const playedCount = items.filter((r) => Boolean(r.theirs)).length;
      return { cat, items, sameCount, sharedCount, playedCount };
    })
    .filter((g) => g.items.length);

  const first = friend.profile.displayName.split(' ')[0];
  const backSuffix = location.search;
  const missingIds = c.unansweredByMe.slice(0, 15).map((q) => q.id).join(',');

  const formatScopedLabel = (label: string, questionIds: string[]) => {
    const theirs = questionIds.filter((id) => Boolean(friend.stances[id])).length;
    if (theirs > 0) return `${label} (${theirs}/${questionIds.length})`;
    const mine = questionIds.filter((id) => Boolean(stances[id])).length;
    return `${label} (0/${questionIds.length}, u ${mine})`;
  };

  return (
    <div>
      <div className="stance-sticky-top flex items-start justify-between gap-2 pb-3">
        <BackButton to={`/friends${backSuffix}`} />
        <span className="flex flex-wrap justify-end gap-2">
          {c.unansweredByMe.length > 0 && (
            <Link
              to={`/play/challenge?ids=${missingIds}&then=${encodeURIComponent(`${location.pathname}${location.search}`)}`}
              className="chip tnum border-volt/50 text-volt"
            >
              Play {Math.min(15, c.unansweredByMe.length)} missing
            </Link>
          )}
          {c.overlapCount >= MIN_SHARED && (
            <Link to={`/card/me-${friend.profile.handle}`} className="chip">
              Share card
            </Link>
          )}
          <Link to={`/compare/${friend.profile.handle}`} className="chip">
            Full verdict
          </Link>
        </span>
      </div>

      <header className="flex items-center gap-4">
        <Avatar
          name={friend.profile.displayName}
          handle={friend.profile.handle}
          color={friend.profile.monogramColor}
          avatar={friend.profile.avatar}
          size={76}
        />
        <div className="min-w-0 flex-1">
          <h1 className="poster text-[40px] [overflow-wrap:anywhere]">{friend.profile.displayName}</h1>
          <p className="tnum flex flex-wrap items-center gap-x-2 font-mono text-xs text-dust [overflow-wrap:anywhere]">
            <span>@{friend.profile.handle}</span>
            <span>{playedInScope.length}/{scopedQuestions.length}</span>
            <span>{formatPlural(c.overlapCount, 'shared', 'shared')}</span>
          </p>
        </div>
        <span className={`poster tnum shrink-0 text-5xl ${showMatchPct ? 'text-volt' : 'text-dust'}`}>
          {showMatchPct ? `${c.matchPercent}%` : '?'}
        </span>
      </header>

      {playedInScope.length > 0 && (
        <Link
          to={`/guess/${friend.profile.handle}?ids=${playedInScope.map((q) => q.id).join(',')}`}
          className="mt-5 flex min-h-[74px] items-center gap-3 rounded-[22px] border-[1.5px] border-volt/50 bg-ink-2 px-3.5 py-2.5 shadow-[0_4px_0_#0c0a08] transition-[transform,box-shadow] duration-150 active:translate-y-[3px] active:shadow-[0_1px_0_#0c0a08]"
        >
          <img src="/assets/obj/crystal-ball.png" alt="" className="h-11 w-11 shrink-0 object-contain" />
          <span className="min-w-0 flex-1">
            <span className="poster block text-2xl leading-none text-volt">Guess {first}'s picks</span>
            <span className="mt-0.5 block text-sm text-dust">
              {Math.min(10, playedInScope.length)} cards
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center rounded-full bg-volt px-3.5 py-2 text-xs font-extrabold uppercase tracking-wide text-ink">
            Play
          </span>
        </Link>
      )}

      <div className="mt-5 space-y-2.5">
        <FriendFilterBar
          packScopes={packScopes}
          activePack={activePack}
          categoryScopes={categoryScopes}
          activeCat={activeCat}
          onPackChange={(nextPack) => setScope(nextPack, 'all')}
          onCategoryChange={(nextCat) => setScope(activePack, nextCat)}
          formatPackLabel={(s) => formatScopedLabel(s.label, s.questionIds)}
          formatCategoryLabel={(s) => formatScopedLabel(s.label, s.questions.map((q) => q.id))}
        />

        <div role="tablist" aria-label="Filter picks" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {(
            [
              ['all', activePack === 'all' ? `Picked ${playedInScope.length}` : `In pack ${scopedQuestions.length}`],
              ['same', `Same ${c.sameWavelength.length}`],
              ['war', `War zone ${c.instantWarZone.length}`],
              ['unplayed', `Not yet ${unplayedInScope.length}`],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className="chip tnum">
              {label}
            </button>
          ))}
        </div>
      </div>

      {groups.length === 0 && (
        <p className="py-10 text-center text-dust">
          {filter === 'unplayed'
            ? `${first} answered everything here.`
            : filter === 'all'
              ? `${first} has not picked anything in this filter yet.`
              : 'Nothing here yet.'}
        </p>
      )}
      {groups.map((g) => {
        // Categories start closed so long friend lists stay short. A lone category is always open.
        const isOpen = groups.length === 1 || open.has(g.cat);
        const panelId = `picks-${tone(g.cat).slug}`;
        return (
          <section key={g.cat} className="mt-3 first:mt-6">
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              disabled={groups.length === 1}
              onClick={() => toggle(g.cat)}
              className="flex min-h-14 w-full items-center justify-between gap-2 rounded-[20px] bg-ink-2 px-4 py-2 text-left transition-transform duration-150 active:scale-[0.98] disabled:active:scale-100"
            >
              <span className="poster min-w-0 truncate text-2xl" style={{ color: tone(g.cat).bg }}>
                {tone(g.cat).short}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="tnum rounded-full bg-ink px-2.5 py-1 font-mono text-xs text-dust">
                  {g.sharedCount > 0 ? `${g.sameCount}/${g.sharedCount} same` : `${g.playedCount}/${g.items.length} played`}
                </span>
                {groups.length > 1 && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className={`h-5 w-5 text-dust transition-transform duration-200 ease-out ${isOpen ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                )}
              </span>
            </button>
            <div
              id={panelId}
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
              }`}
              inert={!isOpen}
            >
              <ul className="min-h-0 space-y-2.5 overflow-hidden pt-2.5">
                {g.items.map((r) => (
                  <PickRow key={r.q.id} q={r.q} left={r.mine} right={r.theirs} rightName={first} />
                ))}
              </ul>
            </div>
          </section>
        );
      })}

      {activePack === 'all' && filter === 'all' && unplayedInScope.length > 0 && (
        <div className="mt-8 flex items-center justify-between gap-3 rounded-[20px] bg-ink-2 p-4">
          <span className="tnum text-sm text-dust">
            {playedInScope.length} of {scopedQuestions.length} picked by {first}, {unplayedInScope.length} not played yet
          </span>
          <button type="button" onClick={() => setFilter('unplayed')} className="chip shrink-0">
            Show unplayed
          </button>
        </div>
      )}

      <button
        type="button"
        disabled={removing}
        onClick={async () => {
          if (removing) return;
          setRemoving(true);
          try {
            const ok = await confirmDialog(`Remove ${friend.profile.displayName} from ur circle? U both stop seeing each other's picks.`);
            if (!ok) return;
            await removeFriend(friend.profile.id);
            toast.success('Removed');
            nav('/friends', { replace: true });
          } catch (e) {
            toast.error((e as Error).message);
          } finally {
            setRemoving(false);
          }
        }}
        className="mt-12 min-h-11 text-sm font-semibold text-dust disabled:opacity-50"
      >
        Remove from circle
      </button>
    </div>
  );
}
