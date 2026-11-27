import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar, BackButton, Empty } from '../components/kit';
import { MIN_SHARED } from '../lib/circleCards';
import { formatPlural } from '../lib/format';
import {
  buildCategoryScopes,
  buildPackScopes,
  normalizeCategoryFilter,
  normalizePackFilter,
  questionsInPack,
  type CategoryFilterId,
  type PackFilterId,
} from '../lib/friendFilters';
import { computeComparison } from '../lib/insights';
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

  useEffect(() => {
    if (authState === 'signedIn' && sync.online) void refreshCircle();
  }, [authState, sync.online, refreshCircle]);

  const friend = friends.find((f) => f.profile.handle === handle && f.status === 'accepted');

  const packScopes = useMemo(() => buildPackScopes(packs, allQuestions, customQuestions), [packs, allQuestions, customQuestions]);
  const activePack = normalizePackFilter(params.get('pack'), packScopes);
  const packQuestions = useMemo(
    () => questionsInPack(activePack, packs, allQuestions, customQuestions),
    [activePack, packs, allQuestions, customQuestions]
  );
  const categoryScopes = useMemo(() => buildCategoryScopes(packQuestions), [packQuestions]);
  const activeCat = normalizeCategoryFilter(params.get('cat'), categoryScopes);
  const scopedQuestions = useMemo(
    () => (activeCat === 'all' ? packQuestions : (categoryScopes.find((s) => s.id === activeCat)?.questions ?? packQuestions)),
    [activeCat, categoryScopes, packQuestions]
  );
  const scopedIds = useMemo(() => scopedQuestions.map((q) => q.id), [scopedQuestions]);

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

  return (
    <div>
      <div className="flex items-center justify-between gap-2 pb-4">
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
        <Avatar name={friend.profile.displayName} handle={friend.profile.handle} color={friend.profile.monogramColor} size={76} />
        <div className="min-w-0 flex-1">
          <h1 className="poster text-[40px] [overflow-wrap:anywhere]">{friend.profile.displayName}</h1>
          <p className="tnum truncate font-mono text-xs text-dust">
            @{friend.profile.handle} · {playedInScope.length}/{scopedQuestions.length} played · {formatPlural(c.overlapCount, 'shared')}
          </p>
        </div>
        <span className="poster tnum shrink-0 text-5xl text-volt">{c.overlapCount ? `${c.matchPercent}%` : '?'}</span>
      </header>

      <div className="mt-5 space-y-2">
        <div role="tablist" aria-label="Filter by pack" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5">
          {packScopes.map((s) => {
            const count = s.questionIds.filter((id) => Boolean(friend.stances[id])).length;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={activePack === s.id}
                onClick={() => setScope(s.id, 'all')}
                className="chip tnum"
              >
                <span>{s.label}</span>
                <span className="font-mono text-xs opacity-70">
                  {count}/{s.questionIds.length}
                </span>
              </button>
            );
          })}
        </div>

        <div role="tablist" aria-label="Filter by category" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5">
          {categoryScopes.map((s) => {
            const count = s.questions.filter((q) => Boolean(friend.stances[q.id])).length;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={activeCat === s.id}
                onClick={() => setScope(activePack, s.id)}
                className="chip tnum"
              >
                {s.color && <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} aria-hidden="true" />}
                <span>{s.label}</span>
                <span className="font-mono text-xs opacity-70">
                  {count}/{s.questions.length}
                </span>
              </button>
            );
          })}
        </div>

        <div role="tablist" aria-label="Filter picks" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {(
            [
              ['all', 'All'],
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
      {groups.map((g) => (
        <section key={g.cat} className="mt-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="poster flex items-center gap-2 text-2xl" style={{ color: tone(g.cat).bg }}>
              <span className="inline-block h-3 w-3 shrink-0 rounded-[3px]" style={{ background: tone(g.cat).bg }} aria-hidden="true" />
              {g.cat}
            </h2>
            <span className="tnum rounded-full bg-ink-2 px-2.5 py-1 font-mono text-xs text-dust">
              {g.sharedCount > 0 ? `${g.sameCount}/${g.sharedCount} same` : `${g.playedCount}/${g.items.length} played`}
            </span>
          </div>
          <ul className="space-y-2.5">
            {g.items.map((r) => (
              <PickRow key={r.q.id} q={r.q} left={r.mine} right={r.theirs} rightName={first} />
            ))}
          </ul>
        </section>
      ))}

      {activePack === 'all' && filter === 'all' && unplayedInScope.length > 0 && (
        <div className="mt-8 flex items-center justify-between gap-3 rounded-[20px] bg-ink-2 p-4">
          <span className="tnum text-sm text-dust">
            {playedInScope.length} of {scopedQuestions.length} picked by {first} · {unplayedInScope.length} not played yet
          </span>
          <button type="button" onClick={() => setFilter('unplayed')} className="chip shrink-0">
            Show unplayed
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={async () => {
          if (!window.confirm(`Remove ${friend.profile.displayName} from ur circle? U both stop seeing each other's picks.`)) return;
          try {
            await removeFriend(friend.profile.id);
            toast.success('Removed');
            nav('/friends', { replace: true });
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
        className="mt-12 min-h-11 text-sm font-semibold text-dust"
      >
        Remove from circle
      </button>
    </div>
  );
}
