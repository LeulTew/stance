import { Cancel01Icon, Link01Icon, Logout03Icon, Tick02Icon, UserAdd01Icon } from '@hugeicons/core-free-icons';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar, Empty, Icon, PageHead } from '../components/kit';
import { buildTelegramShareLink } from '../lib/challenge';
import { formatPlural } from '../lib/format';
import { computeComparison } from '../lib/insights';
import { useAppStore } from '../store/useAppStore';

export function FriendsPage() {
  const { user, friends, stances, allQuestions, addFriendByHandle, acceptFriend, declineFriend, signOut } = useAppStore();
  const [handle, setHandle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const circle = useMemo(
    () =>
      friends
        .filter((f) => f.status === 'accepted')
        .map((f) => {
          const c = computeComparison({
            myStances: stances,
            targetName: f.profile.displayName,
            targetHandle: f.profile.handle,
            targetColor: f.profile.monogramColor,
            targetStances: f.stances,
            questionPool: allQuestions,
          });
          return { f, pct: c.overlapCount ? c.matchPercent : null, answered: Object.keys(f.stances).length };
        })
        .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)),
    [friends, stances, allQuestions]
  );
  const incoming = friends.filter((f) => f.status === 'pending_incoming');
  const outgoing = friends.filter((f) => f.status === 'pending_outgoing');

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handle.trim()) return setError('Type their @handle');
    setBusy(true);
    const res = await addFriendByHandle(handle);
    setBusy(false);
    if (res.ok) {
      toast.success(res.message);
      setHandle('');
      setError(null);
    } else setError(res.message);
  };

  const invite = async () => {
    const url = `${location.origin}/auth${user ? `?ref=${user.handle}` : ''}`;
    try {
      await navigator.clipboard.writeText(`I wanna know where u stand? ${url}`);
      toast.success('Invite link copied');
    } catch {
      window.open(buildTelegramShareLink(url, 'I wanna know where u stand?'), '_blank', 'noopener');
    }
  };

  return (
    <div>
      <PageHead
        title="Friends"
        right={
          <button type="button" onClick={invite} className="chip shrink-0">
            <Icon icon={Link01Icon} size={18} /> Invite
          </button>
        }
      />

      {!user && (
        <Link to="/auth?next=/friends" className="lift mb-5 flex items-center justify-between gap-3 rounded-[24px] bg-volt p-4 text-ink">
          <span className="font-semibold">Grab a handle so friends can find u</span>
          <span className="poster shrink-0 text-xl">Join</span>
        </Link>
      )}

      <form onSubmit={add} noValidate className="mb-8">
        <label htmlFor="add-handle" className="mb-2 block text-sm font-semibold text-dust">
          Add by handle
        </label>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-mono text-dust">@</span>
            <input
              id="add-handle"
              className="field pl-9"
              value={handle}
              onChange={(e) => {
                setHandle(e.target.value);
                setError(null);
              }}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="send"
              placeholder="their handle"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'add-err' : undefined}
            />
          </div>
          <button type="submit" disabled={busy} aria-label="Add friend" className="btn btn-volt w-14 shrink-0 px-0">
            <Icon icon={UserAdd01Icon} />
          </button>
        </div>
        {error && (
          <p id="add-err" className="mt-2 text-sm text-hot">
            {error}
          </p>
        )}
      </form>

      {incoming.length > 0 && (
        <section className="mb-8">
          <h2 className="poster mb-3 text-2xl">Wants in</h2>
          <ul className="space-y-2">
            {incoming.map((f) => (
              <li key={f.profile.id} className="flex items-center gap-3 rounded-[22px] bg-ink-2 p-3">
                <Avatar name={f.profile.displayName} handle={f.profile.handle} color={f.profile.monogramColor} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{f.profile.displayName}</span>
                  <span className="block truncate font-mono text-xs text-dust">@{f.profile.handle}</span>
                </span>
                <button type="button" aria-label={`Accept ${f.profile.displayName}`} onClick={() => acceptFriend(f.profile.id)} className="grid h-11 w-11 place-items-center rounded-full bg-volt text-ink active:scale-95">
                  <Icon icon={Tick02Icon} />
                </button>
                <button type="button" aria-label={`Decline ${f.profile.displayName}`} onClick={() => declineFriend(f.profile.id)} className="grid h-11 w-11 place-items-center rounded-full bg-ink-3 active:scale-95">
                  <Icon icon={Cancel01Icon} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="poster mb-3 text-2xl">Ur circle</h2>
        {circle.length === 0 ? (
          <Empty art="/assets/obj/couch-and-lamp.png" title="Nobody here yet" body="Add someone by handle or send the invite." />
        ) : (
          <ul className="space-y-2">
            {circle.map(({ f, pct, answered }) => (
              <li key={f.profile.id}>
                <Link to={`/friends/${f.profile.handle}`} className="lift flex min-h-[76px] items-center gap-3 rounded-[22px] bg-ink-2 px-3 py-3">
                  <Avatar name={f.profile.displayName} handle={f.profile.handle} color={f.profile.monogramColor} size={48} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{f.profile.displayName}</span>
                    <span className="tnum block truncate text-sm text-dust">{formatPlural(answered, 'pick')}</span>
                  </span>
                  <span className={`poster tnum shrink-0 text-4xl ${pct === null ? 'text-dust' : pct >= 60 ? 'text-volt' : pct < 40 ? 'text-hot' : 'text-bone'}`}>
                    {pct === null ? '?' : `${pct}%`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {outgoing.length > 0 && (
          <p className="mt-4 text-sm text-dust">
            Waiting on {outgoing.map((f) => `@${f.profile.handle}`).join(', ')}
          </p>
        )}
      </section>

      {user && (
        <button type="button" onClick={signOut} className="mt-12 flex min-h-11 items-center gap-2 text-sm font-semibold text-dust">
          <Icon icon={Logout03Icon} size={18} /> Sign out @{user.handle}
        </button>
      )}
    </div>
  );
}
