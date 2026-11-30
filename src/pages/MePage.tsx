import { Logout03Icon, TelegramIcon } from '@hugeicons/core-free-icons';
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { AvatarPicker } from '../components/AvatarPicker';
import { CreatorLinks } from '../components/CreatorLinks';
import { InstallButton } from '../components/InstallPrompt';
import { SyncBadge } from '../components/SyncBadge';
import { Avatar, Icon, PageHead } from '../components/kit';
import { formatPlural } from '../lib/format';
import { buildTelegramMiniAppUrl, getRuntime } from '../lib/runtime';
import { copyTextSafe } from '../lib/share';
import { confirmDialog, isMobileDevice, openExternalLink } from '../lib/telegram';
import { useAppStore } from '../store/useAppStore';

/** Ur account: who u are, sync, web password, Telegram link, recovery code, install and sign out. */
export function MePage() {
  const {
    accountsEnabled,
    user,
    authState,
    hasPassword,
    telegramLinked,
    botDigestOptOut,
    stances,
    friends,
    signOut,
    createRecoveryCode,
    needsRecoveryCode,
    updateProfile,
    setWebPassword,
    unlinkTelegram,
    setDigestPreference,
  } = useAppStore();
  const runtime = getRuntime();
  const location = useLocation();
  const [code, setCode] = useState<string | null>(null);
  const [webPassword, setWebPasswordInput] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lookDraft, setLookDraft] = useState<{ userId: string; color: string; avatar: string | null } | null>(null);
  const nav = useNavigate();

  const userId = user?.id;
  const activeDraft = lookDraft && lookDraft.userId === userId ? lookDraft : null;
  const draftColor = activeDraft ? activeDraft.color : (user?.monogramColor ?? '#D6F84A');
  const draftAvatar = activeDraft ? activeDraft.avatar : (user?.avatar ?? null);

  useEffect(() => {
    if (!userId) return;
    if (location.hash === '#sticker' || location.search.includes('sticker')) {
      document.getElementById('sticker')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash, location.search, userId]);

  if (authState === 'guest' && !runtime.isTma) return <Navigate to="/" replace />;
  if (runtime.isTma && !accountsEnabled) {
    return (
      <div>
        <PageHead title="Ur account" back />
        <div className="rounded-[26px] bg-ink-2 p-5">
          <p className="poster text-2xl">Accounts are off here</p>
          <p className="mt-1 text-sm text-dust">Picks stay on this device until accounts switch on.</p>
          <div className="mt-4">
            <InstallButton />
            <button type="button" onClick={() => openExternalLink(window.location.origin)} className="btn btn-ghost mt-3 w-full">
              Open web
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-[50svh] items-center justify-center text-dust" aria-busy="true">
        Loading ur account
      </div>
    );
  }

  const circle = friends.filter((f) => f.status === 'accepted').length;
  const miniAppUrl = !runtime.isTma ? buildTelegramMiniAppUrl() : null;
  const mobileLinkProps = isMobileDevice() ? {} : { target: '_blank' as const, rel: 'noopener noreferrer' };
  const dirty =
    draftColor.toLowerCase() !== user.monogramColor.toLowerCase() ||
    (draftAvatar ?? null) !== (user.avatar ?? null);

  const handleSaveLook = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    try {
      const res = await updateProfile({ color: draftColor, avatar: draftAvatar });
      if (res.error) toast.error(res.error);
      else {
        setLookDraft(null);
        toast.success('Sticker saved');
      }
    } finally {
      setBusy(false);
    }
  };

  const makeCode = async (confirmNeeded: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      if (confirmNeeded && !(await confirmDialog('Make a new recovery code? The old one stops working.'))) return;
      setCode(await createRecoveryCode());
    } catch {
      toast.error('Could not make a code. Try again online.');
    } finally {
      setBusy(false);
    }
  };

  const leave = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let res = await signOut();
      if (res.unsynced > 0) {
        const ok = await confirmDialog(
          `${formatPlural(res.unsynced, 'pick')} on this device ${res.unsynced === 1 ? 'has' : 'have'} not reached ur account yet. Sign out anyway and lose ${res.unsynced === 1 ? 'it' : 'them'}?`
        );
        if (!ok) return;
        res = await signOut({ force: true });
      }
      nav(runtime.isTma ? '/auth' : '/', { replace: true });
    } finally {
      setBusy(false);
    }
  };

  const submitWebPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (webPassword.length < 10) {
      setPwError('Password needs 10+ characters.');
      return;
    }
    setBusy(true);
    setPwError(null);
    try {
      const res = await setWebPassword(webPassword);
      if (res.error) {
        setPwError(res.error);
        return;
      }
      setWebPasswordInput('');
      if (res.recoveryCode) setCode(res.recoveryCode);
      toast.success('Web password saved');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    if (busy) return;
    if (!hasPassword) {
      toast.error('Set a web password first so u never lose this account.');
      return;
    }
    setBusy(true);
    try {
      const ok = await confirmDialog(`Unlink Telegram from @${user.handle}? U can still sign in with ur password.`);
      if (!ok) return;
      const res = await unlinkTelegram();
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success('Telegram unlinked');
      if (runtime.isTma) nav('/auth', { replace: true });
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!code) return;
    if (await copyTextSafe(code)) {
      toast.success('Code copied');
    } else {
      toast.error('Could not copy. Write it down instead.');
    }
  };

  return (
    <div>
      <PageHead title="Ur account" back />

      <section className="flex items-center gap-4 rounded-[26px] bg-ink-2 p-4">
        <Avatar
          name={user.displayName}
          handle={user.handle}
          color={user.monogramColor}
          avatar={user.avatar}
          size={64}
          sticker
        />
        <div className="min-w-0 flex-1">
          <p className="poster truncate text-3xl" dir="auto">{user.displayName}</p>
          <p className="truncate font-mono text-sm text-dust">@{user.handle}</p>
          <div className="mt-2 flex gap-5">
            {(
              [
                [Object.keys(stances).length, 'PICKS'],
                [circle, 'FRIENDS'],
              ] as const
            ).map(([n, label]) => (
              <span key={label} className="flex flex-col">
                <span className="poster tnum text-3xl leading-none">{n}</span>
                <span className="font-mono text-[11px] text-dust">{label}</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      <div className="mt-3 flex justify-end">
        <SyncBadge />
      </div>

      <section id="sticker" className="mt-6 rounded-[26px] bg-ink-2 p-4" aria-labelledby="sticker-h">
        <h2 id="sticker-h" className="poster text-2xl">Ur sticker</h2>
        <div className="mt-3">
          <AvatarPicker
            key={user.id}
            name={user.displayName}
            handle={user.handle}
            color={draftColor}
            avatar={draftAvatar}
            onChangeColor={(nextColor) =>
              setLookDraft({ userId: user.id, color: nextColor, avatar: draftAvatar })
            }
            onChangeAvatar={(nextAvatar) =>
              setLookDraft({ userId: user.id, color: draftColor, avatar: nextAvatar })
            }
            allowInitials
            compact
          />
        </div>
        <button
          type="button"
          disabled={busy || !dirty}
          onClick={() => void handleSaveLook()}
          className={`btn mt-3 w-full ${dirty ? 'btn-volt' : 'btn-ghost opacity-60'}`}
        >
          {busy ? 'Saving' : dirty ? 'Save look' : 'Saved'}
        </button>
      </section>

      {!hasPassword && (
        <section className="mt-6 rounded-[26px] bg-ink-2 p-4" aria-labelledby="web-pw-h">
          <h2 id="web-pw-h" className="poster text-2xl">
            Play outside Telegram
          </h2>
          <p className="mt-1 text-sm text-dust">Use a password to sign in on web or PWA.</p>
          <form onSubmit={submitWebPassword} noValidate className="mt-3 space-y-3">
            <label htmlFor="me-web-pw" className="sr-only">
              Password (10+ characters)
            </label>
            <div className="relative">
              <input
                id="me-web-pw"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="10+ character password"
                className="field pr-20"
                value={webPassword}
                onChange={(e) => {
                  setWebPasswordInput(e.target.value);
                  setPwError(null);
                }}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-1.5 top-1/2 min-h-11 -translate-y-1/2 rounded-[12px] px-3 text-sm font-semibold text-dust"
              >
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>
            {pwError && (
              <p role="alert" className="text-sm text-hot">
                {pwError}
              </p>
            )}
            <button type="submit" disabled={busy} className="btn btn-volt w-full">
              Set password
            </button>
          </form>
        </section>
      )}

      {(hasPassword || code) && (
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
              <p className="mt-1 text-sm text-hot">U don&apos;t have one yet. Without it, a forgotten password means a lost account.</p>
              <button type="button" disabled={busy} onClick={() => void makeCode(false)} className="btn btn-volt mt-3 w-full">
                Make my recovery code
              </button>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-dust">It resets ur password if u forget it. Lost it? Make a new one; the old one stops working.</p>
              <button type="button" disabled={busy} onClick={() => void makeCode(true)} className="btn btn-ghost mt-3 w-full">
                Make a new code
              </button>
            </>
          )}
        </section>
      )}

      {(runtime.isTma || telegramLinked || miniAppUrl) && (
        <section className="mt-6 rounded-[26px] bg-ink-2 p-4" aria-labelledby="tg-h">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 id="tg-h" className="poster text-2xl">
                Telegram
              </h2>
              <p className="mt-0.5 text-sm text-dust">
                {telegramLinked
                  ? 'Connected. Picks sync across web and Telegram.'
                  : runtime.isTma
                    ? 'Not linked to this Telegram yet.'
                    : 'Open in Telegram to connect.'}
              </p>
            </div>
            {telegramLinked && (
              <span className="shrink-0 rounded-full bg-volt/15 px-3 py-1 font-mono text-xs font-semibold text-volt">
                Connected
              </span>
            )}
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {runtime.isTma && (
              <button
                type="button"
                onClick={() => openExternalLink(window.location.origin)}
                className="btn btn-ghost w-full"
              >
                Open web
              </button>
            )}
            {!runtime.isTma && miniAppUrl && (
              <a href={miniAppUrl} {...mobileLinkProps} className="btn btn-ghost w-full">
                <Icon icon={TelegramIcon} size={18} /> Open mini app
              </a>
            )}
            {telegramLinked && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const nextOptOut = !botDigestOptOut;
                      const r = await setDigestPreference(nextOptOut);
                      if (r.error) toast.error(r.error);
                      else toast.success(nextOptOut ? 'Weekly Telegram stats paused' : 'Weekly Telegram stats enabled');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="btn btn-ghost w-full justify-between px-4 text-sm"
                >
                  <span>Weekly friend stats in Telegram</span>
                  <span className={`font-mono text-xs ${botDigestOptOut ? 'text-dust' : 'text-volt'}`}>
                    {botDigestOptOut ? 'Off' : 'On'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busy || !hasPassword}
                  onClick={() => void handleUnlinkTelegram()}
                  className="min-h-11 rounded-[14px] text-sm font-semibold text-dust disabled:opacity-45"
                >
                  {!hasPassword ? 'Set a password before unlinking' : 'Unlink Telegram'}
                </button>
              </>
            )}
          </div>
        </section>
      )}

      <CreatorLinks variant="card" />

      <div className="mt-6 space-y-1">
        <InstallButton />
        {authState === 'guest' && (
          <Link to="/auth" className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust">
            Sign in
          </Link>
        )}
        <button type="button" disabled={busy} onClick={() => void leave()} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-dust disabled:opacity-45">
          <Icon icon={Logout03Icon} size={18} /> Sign out
        </button>
      </div>
    </div>
  );
}
