import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { MIN_SHARED } from '../lib/circleCards';
import { Avatar, BackButton, Empty } from '../components/kit';
import { formatPlural } from '../lib/format';
import { computeComparison } from '../lib/insights';
import { useAppStore } from '../store/useAppStore';
import { CATEGORY_ORDER, tone } from '../theme/palette';
import { PickRow } from './VerdictPage';

type Filter = 'all' | 'same' | 'war';

export function FriendProfilePage() {
  const { handle } = useParams();
  const { friends, stances, allQuestions, removeFriend } = useAppStore();
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const friend = friends.find((f) => f.profile.handle === handle && f.status === 'accepted');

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
      }),
    [friend, stances, allQuestions]
  );

  if (!friend || !c) {
    return <Empty art="/assets/obj/dotted-line-face.png" title="Not in ur circle" body={`No friend called @${handle ?? ''} yet.`} action={<Link to="/friends" className="btn btn-volt">Back to friends</Link>} />;
  }

  const rows = allQuestions
    .filter((q) => friend.stances[q.id])
    .map((q) => ({ q, theirs: friend.stances[q.id], mine: stances[q.id] }))
    .filter((r) => (filter === 'all' ? true : filter === 'same' ? r.mine === r.theirs : r.mine && r.mine !== r.theirs));

  const groups = [...CATEGORY_ORDER, 'Custom' as const]
    .map((cat) => ({ cat, items: rows.filter((r) => r.q.category === cat) }))
    .filter((g) => g.items.length);

  const first = friend.profile.displayName.split(' ')[0];

  return (
    <div>
      <div className="flex items-center justify-between pb-4">
        <BackButton to="/friends" />
        <span className="flex gap-2">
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
            @{friend.profile.handle} · {formatPlural(Object.keys(friend.stances).length, 'pick')}
          </p>
        </div>
        <span className="poster tnum shrink-0 text-5xl text-volt">{c.overlapCount ? `${c.matchPercent}%` : '?'}</span>
      </header>

      <div role="tablist" aria-label="Filter picks" className="no-scrollbar -mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1">
        {(
          [
            ['all', 'All'],
            ['same', `Same wavelength ${c.sameWavelength.length}`],
            ['war', `War zone ${c.instantWarZone.length}`],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className="chip tnum">
            {label}
          </button>
        ))}
      </div>

      {groups.length === 0 && <p className="py-10 text-center text-dust">Nothing here yet.</p>}
      {groups.map((g) => (
        <section key={g.cat} className="mt-7">
          <h2 className="poster mb-3 text-2xl" style={{ color: tone(g.cat).bg }}>
            {g.cat}
          </h2>
          <ul className="space-y-2.5">
            {g.items.map((r) => (
              <PickRow key={r.q.id} q={r.q} left={r.mine} right={r.theirs} rightName={first} />
            ))}
          </ul>
        </section>
      ))}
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
