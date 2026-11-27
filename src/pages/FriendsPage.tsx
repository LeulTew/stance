import { Cancel01Icon, Link01Icon, Logout03Icon, Tick02Icon, UserAdd01Icon } from '@hugeicons/core-free-icons';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { InstallButton } from '../components/InstallPrompt';
import { SyncBadge } from '../components/SyncBadge';
import { Avatar, Empty, Icon, PageHead } from '../components/kit';
import { buildTelegramShareLink } from '../lib/challenge';
import { formatPlural, sanitizeHandle } from '../lib/format';
import { computeComparison } from '../lib/insights';
import { useAppStore } from '../store/useAppStore';

export function FriendsPage() {
  const { user, accountsEnabled, friends, stances, allQuestions, addFriendByHandle, acceptFriend, declineFriend, removeFriend, signOut, createRecoveryCode, needsRecoveryCode } = useAppStore();
  const [recovery, setRecovery] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const invitedBy = sanitizeHandle(params.get('add') ?? '');
  const [handle, setHandle] = useState(invitedBy);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState<string | null>(null);

  useEffect(() => {
    if (invitedBy) setHandle(invitedBy);
  }, [invitedBy]);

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
      if (invitedBy) setParams({}, { replace: true });
    } else setError(res.message);
  };

  const act = async (id: string, fn: (id: string) => Promise<void>, done: string) => {
    setWorking(id);
    try {
      await fn(id);
      toast.success(done);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWorking(null);
    }
  };

  const invite = async () => {
    const url = user ? `${location.origin}/friends?add=${user.handle}` : `${location.origin}/`;
    const text = user ? `Add me on Stance, I'm @${user.handle}. I wanna know where u stand?` : 'I wanna know where u stand?';
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Stance', text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast.success('Invite link copied');
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      window.open(buildTelegramShareLink(url, text), '_blank', 'noopener');
    }
  };

  const leave = async () => {
    const res = await signOut();
    if (res.unsynced > 0) {
      const ok = window.confirm(`${formatPlural(res.unsynced, 'pick')} on this device ${res.unsynced === 1 ? 'has' : 'have'} not reached ur account yet. Sign out anyway and lose ${res.unsynced === 1 ? 'it' : 'them'}?`);
      if (ok) await signOut({ force: true });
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

      {user && (
        <div className="-mt-2 mb-5 flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2.5">
            <Avatar name={user.displayName} handle={user.handle} color={user.monogramColor} size={36} />
            <span className="truncate font-mono text-sm text-dust">@{user.handle}</span>
          </span>
          <SyncBadge />
        </div>
      )}

      {user && needsRecoveryCode && !recovery && (
        <div className="mb-5 rounded-[24px] bg-hot/15 p-4">
          <p className="font-semibold text-bone">Ur account has no recovery code yet. Without one, a forgotten password means a lost account.</p>
          <button
            type="button"
            className="btn btn-volt mt-3 w-full"
            onClick={async () => {
              try {
                setRecovery(await createRecoveryCode());
              } catch {
                toast.error('Could not make a code. Try again online.');
              }
            }}
          >
            Make my recovery code
          </button>
        </div>
      )}
      {!user && !accountsEnabled && (
        <p className="mb-5 rounded-[24px] bg-ink-2 p-4 font-semibold text-dust">Friends open once accounts are on. U can keep playing.</p>
      )}
      {!user && accountsEnabled && (
        <Link to={`/auth?next=${encodeURIComponent(`/friends${invitedBy ? `?add=${invitedBy}` : ''}`)}`} className="lift mb-5 flex items-center justify-between gap-3 rounded-[24px] bg-volt p-4 text-ink">
          <span className="font-semibold">{invitedBy ? `Make an account to add @${invitedBy}` : 'Grab a handle so friends can find u'}</span>
          <span className="poster shrink-0 text-xl">Join</span>
        </Link>
      )}

      {user && (
        <form onSubmit={add} noValidate className="mb-8">
          <label htmlFor="add-handle" className="mb-2 block text-sm font-semibold text-dust">
            {invitedBy ? `@${invitedBy} invited u` : 'Add by handle'}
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
      )}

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
                <button type="button" disabled={working === f.profile.id} aria-label={`Accept ${f.profile.displayName}`} onClick={() => act(f.profile.id, acceptFriend, `U and @${f.profile.handle} are friends`)} className="grid h-11 w-11 place-items-center rounded-full bg-volt text-ink active:scale-95 disabled:opacity-50">
                  <Icon icon={Tick02Icon} />
                </button>
                <button type="button" disabled={working === f.profile.id} aria-label={`Decline ${f.profile.displayName}`} onClick={() => act(f.profile.id, declineFriend, 'Request declined')} className="grid h-11 w-11 place-items-center rounded-full bg-ink-3 active:scale-95 disabled:opacity-50">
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
          <Empty art="/assets/obj/couch-and-lamp.png" title="Nobody here yet" body={user ? 'Add someone by handle or send ur invite link.' : 'Real friends only. Make an account, then add them by handle.'} />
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
          <div className="mt-6">
            <h3 className="mb-2 text-sm font-semibold text-dust">Waiting on</h3>
            <ul className="flex flex-wrap gap-2">
              {outgoing.map((f) => (
                <li key={f.profile.id} className="flex items-center gap-1 rounded-full bg-ink-2 py-1 pl-3 pr-1">
                  <span className="font-mono text-sm">@{f.profile.handle}</span>
                  <button type="button" disabled={working === f.profile.id} aria-label={`Cancel request to @${f.profile.handle}`} onClick={() => act(f.profile.id, removeFriend, 'Request cancelled')} className="grid h-9 w-9 place-items-center rounded-full active:scale-95">
                    <Icon icon={Cancel01Icon} size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <div className="mt-12 space-y-1">
        <InstallButton />
        {user && !recovery && (
          <button
            type="button"
            onClick={async () => {
              if (!window.confirm('Make a new recovery code? The old one stops working.')) return;
              try {
                setRecovery(await createRecoveryCode());
              } catch {
                toast.error('Could not make a code. Try again online.');
              }
            }}
            className="flex min-h-11 items-center text-sm font-semibold text-dust"
          >
            New recovery code
          </button>
        )}
        {recovery && (
          <div className="rounded-[20px] bg-ink-2 p-4" role="status">
            <p className="text-sm text-dust">Ur new recovery code. Save it now; it is shown only once.</p>
            <p className="mt-2 select-all break-all font-mono text-lg tracking-wider text-volt">{recovery}</p>
            <div className="mt-3 flex gap-2">
              <button type="button" className="btn btn-ghost flex-1" onClick={() => void navigator.clipboard.writeText(recovery).then(() => toast.success('Code copied'), () => toast.error('Could not copy'))}>
                Copy
              </button>
              <button type="button" className="btn btn-volt flex-1" onClick={() => setRecovery(null)}>
                I saved it
              </button>
            </div>
          </div>
        )}
        {user && (
          <button type="button" onClick={() => void leave()} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust">
            <Icon icon={Logout03Icon} size={18} /> Sign out @{user.handle}
          </button>
        )}
      </div>
    </div>
  );
}
