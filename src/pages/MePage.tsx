import { Logout03Icon } from '@hugeicons/core-free-icons';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { InstallButton } from '../components/InstallPrompt';
import { SyncBadge } from '../components/SyncBadge';
import { Avatar, Icon, PageHead } from '../components/kit';
import { formatPlural } from '../lib/format';
import { useAppStore } from '../store/useAppStore';

/** Ur account: who u are, sync, the recovery code, install and sign out. */
export function MePage() {
  const { user, authState, stances, friends, signOut, createRecoveryCode, needsRecoveryCode } = useAppStore();
  const [code, setCode] = useState<string | null>(null);
  const nav = useNavigate();
  if (authState === 'guest') return <Navigate to="/" replace />;
  if (!user) {
    return (
      <div className="flex min-h-[50svh] items-center justify-center text-dust" aria-busy="true">
        Loading ur account
      </div>
    );
  }
  const circle = friends.filter((f) => f.status === 'accepted').length;

  const makeCode = async (confirm: boolean) => {
    if (confirm && !window.confirm('Make a new recovery code? The old one stops working.')) return;
    try {
      setCode(await createRecoveryCode());
    } catch {
      toast.error('Could not make a code. Try again online.');
    }
  };

  const leave = async () => {
    // Go Home first, so whoever signs in next doesn't land on this account page.
    let res = await signOut();
    if (res.unsynced > 0) {
      const ok = window.confirm(`${formatPlural(res.unsynced, 'pick')} on this device ${res.unsynced === 1 ? 'has' : 'have'} not reached ur account yet. Sign out anyway and lose ${res.unsynced === 1 ? 'it' : 'them'}?`);
      if (!ok) return;
      res = await signOut({ force: true });
    }
    nav('/', { replace: true });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code!);
      toast.success('Code copied');
    } catch {
      toast.error('Could not copy. Write it down instead.');
    }
  };

  return (
    <div>
      <PageHead title="Ur account" back />

      <section className="flex items-center gap-4 rounded-[26px] bg-ink-2 p-4">
        <Avatar name={user.displayName} handle={user.handle} color={user.monogramColor} size={64} />
        <div className="min-w-0 flex-1">
          <p className="poster truncate text-3xl">{user.displayName}</p>
          <p className="truncate font-mono text-sm text-dust">@{user.handle}</p>
          <p className="tnum mt-1 text-sm text-dust">
            {formatPlural(Object.keys(stances).length, 'pick')} · {formatPlural(circle, 'friend')}
          </p>
        </div>
      </section>

      <div className="mt-3 flex justify-end">
        <SyncBadge />
      </div>

      <section className="mt-6 rounded-[26px] bg-ink-2 p-4" aria-labelledby="rec-h">
        <h2 id="rec-h" className="poster text-2xl">
          Recovery code
        </h2>
        {code ? (
          <div role="status">
            <p className="mt-1 text-sm text-dust">Save it now. It is shown only once.</p>
            <p className="mt-3 select-all break-all rounded-[14px] bg-ink p-3 text-center font-mono text-lg tracking-wider text-volt">{code}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => void copy()} className="btn btn-ghost">
                Copy
              </button>
              <button type="button" onClick={() => setCode(null)} className="btn btn-volt">
                I saved it
              </button>
            </div>
          </div>
        ) : needsRecoveryCode ? (
          <>
            <p className="mt-1 text-sm text-hot">U don't have one yet. Without it, a forgotten password means a lost account.</p>
            <button type="button" onClick={() => void makeCode(false)} className="btn btn-volt mt-3 w-full">
              Make my recovery code
            </button>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-dust">It resets ur password if u forget it. Lost it? Make a new one; the old one stops working.</p>
            <button type="button" onClick={() => void makeCode(true)} className="btn btn-ghost mt-3 w-full">
              Make a new code
            </button>
          </>
        )}
      </section>

      <div className="mt-6 space-y-1">
        <InstallButton />
        <button type="button" onClick={() => void leave()} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust">
          <Icon icon={Logout03Icon} size={18} /> Sign out
        </button>
      </div>
    </div>
  );
}
