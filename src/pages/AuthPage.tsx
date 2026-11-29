import { TelegramIcon } from '@hugeicons/core-free-icons';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AvatarPicker } from '../components/AvatarPicker';
import { CreatorLinks } from '../components/CreatorLinks';
import { BackButton, Icon, Sticker } from '../components/kit';
import { pickRandomSwatch, randomAvatarSpec } from '../lib/avatar';
import { sanitizeHandle } from '../lib/format';
import { buildTelegramMiniAppUrl, getRuntime, nextPathToStartParam } from '../lib/runtime';
import { copyTextSafe } from '../lib/share';
import { isMobileDevice } from '../lib/telegram';
import { useAppStore } from '../store/useAppStore';
import { AVATAR_SWATCHES } from '../theme/palette';

type Mode = 'up' | 'in' | 'reset';

/** Shows a recovery code once, with copy. The player must confirm they saved it. */
function RecoveryCode({ code, onDone, title }: { code: string; onDone: () => void; title: string }) {
  const copy = async () => {
    if (await copyTextSafe(code)) {
      toast.success('Code copied');
    } else {
      toast.error('Could not copy. Write it down instead.');
    }
  };
  return (
    <div className="mt-8 rounded-[24px] bg-ink-2 p-5" role="status">
      <h2 className="poster text-3xl">{title}</h2>
      <p className="mt-2 text-dust">There is no email reset. If u forget ur password, this code is the only way back in. Save it in ur password manager or notes.</p>
      <p className="mt-4 select-all break-all rounded-[14px] bg-ink p-4 text-center font-mono text-lg tracking-wider text-volt">{code}</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => void copy()} className="btn btn-ghost">
          Copy
        </button>
        <button type="button" onClick={onDone} className="btn btn-volt">
          I saved it
        </button>
      </div>
    </div>
  );
}

export function AuthPage() {
  const {
    signUp,
    signIn,
    accountsEnabled,
    user,
    isHandleAvailable,
    createRecoveryCode,
    resetPassword,
    tgBootState,
    tgHint,
    tgError,
    bootTelegram,
    completeTelegramSignUp,
    signInAndLinkTelegram,
  } = useAppStore();
  const runtime = getRuntime();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const rawNext = params.get('next');
  const next = rawNext?.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/';
  const [mode, setMode] = useState<Mode>('up');
  const [showManualTma, setShowManualTma] = useState(false);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [color, setColor] = useState(() => pickRandomSwatch(AVATAR_SWATCHES));
  const [avatar, setAvatar] = useState<string | null>(() => randomAvatarSpec());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState<boolean | null>(null);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [wantCode, setWantCode] = useState(false);
  const prefilledHintRef = useRef(false);

  const isTmaUnlinked = runtime.isTma && tgBootState === 'unlinked' && Boolean(tgHint);
  const needsPasswordField = !(isTmaUnlinked && mode === 'up');

  const openMiniAppUrl = !runtime.isTma ? buildTelegramMiniAppUrl(nextPathToStartParam(next)) : null;
  const mobileLinkProps = isMobileDevice() ? {} : { target: '_blank' as const, rel: 'noopener noreferrer' };

  useEffect(() => {
    if (isTmaUnlinked && tgHint && !prefilledHintRef.current) {
      prefilledHintRef.current = true;
      setName((prev) => prev || tgHint.firstName);
      setHandle((prev) => prev || tgHint.suggestedHandle);
    }
  }, [isTmaUnlinked, tgHint]);

  // Leave once signed in, except while a fresh password account still has to see its recovery code.
  useEffect(() => {
    if (user && !wantCode && !newCode) nav(next, { replace: true });
  }, [user, wantCode, newCode, next, nav]);

  const asked = useRef(false);
  useEffect(() => {
    if (!user || !wantCode || asked.current) return;
    asked.current = true;
    void createRecoveryCode()
      .then((c) => {
        setNewCode(c);
        setWantCode(false);
      })
      .catch(() => {
        toast.error('Could not make a recovery code. Make one later on ur account page.');
        nav(next, { replace: true });
      });
  }, [user, wantCode, createRecoveryCode, nav, next]);

  useEffect(() => {
    const h = sanitizeHandle(handle);
    setTaken(null);
    if (mode !== 'up' || h.length < 3) return;
    const t = window.setTimeout(() => {
      void isHandleAvailable(h).then((ok) => setTaken(ok === null ? null : !ok));
    }, 350);
    return () => window.clearTimeout(t);
  }, [handle, mode, isHandleAvailable]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const h = sanitizeHandle(handle);
    if (mode === 'up') {
      if (!name.trim()) errs.name = 'What do ur friends call u?';
      if (h.length < 3) errs.handle = '3+ letters, numbers or _';
      else if (taken) errs.handle = 'Taken. Try another.';
      if (needsPasswordField && password.length < 10) errs.password = '10+ characters';
    } else {
      if (h.length < 3) errs.handle = 'Type ur handle';
      if (mode === 'reset' && code.replace(/[^a-z0-9]/gi, '').length < 20) errs.code = 'The code has 20 letters and numbers';
      if (mode === 'reset' ? password.length < 10 : !password) errs.password = mode === 'reset' ? '10+ characters' : 'Type ur password';
    }
    setErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) return document.getElementById(`a-${first}`)?.focus();

    setBusy(true);
    try {
      if (mode === 'up') {
        if (isTmaUnlinked) {
          const res = await completeTelegramSignUp({
            displayName: name.trim(),
            handle: h,
            monogramColor: color,
            avatar: avatar ?? undefined,
          });
          if (res.error) return setErrors({ form: res.error });
          toast.success(`U're in, @${h}`);
          return;
        }
        setWantCode(true);
        const res = await signUp({
          displayName: name.trim(),
          handle: h,
          monogramColor: color,
          avatar: avatar ?? undefined,
          password,
        });
        if (res.error) {
          if (!res.timedOut) setWantCode(false);
          return setErrors({ form: res.error });
        }
        toast.success(`U're in, @${h}`);
      } else if (mode === 'in') {
        const res = isTmaUnlinked
          ? await signInAndLinkTelegram({ handle: h, password })
          : await signIn({ handle: h, password });
        if (res.error) return setErrors({ form: res.error });
        toast.success(isTmaUnlinked ? `Linked @${h}` : 'Welcome back');
      } else {
        const res = await resetPassword(h, code, password);
        if (res.error) return setErrors({ form: res.error });
        setNewCode(res.newCode!);
        toast.success('Password changed');
        const signed = isTmaUnlinked
          ? await signInAndLinkTelegram({ handle: h, password })
          : await signIn({ handle: h, password });
        if (signed.error) toast.error(`Password changed, but signing in failed: ${signed.error} Sign in after saving ur code.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const field = (id: string, label: string, input: React.ReactNode) => (
    <div>
      <label htmlFor={`a-${id}`} className="mb-2 block text-sm font-semibold text-dust">
        {label}
      </label>
      {input}
      {errors[id] && (
        <p id={`e-${id}`} className="mt-1.5 text-sm text-hot">
          {errors[id]}
        </p>
      )}
    </div>
  );
  const aria = (id: string) => ({ 'aria-invalid': Boolean(errors[id]), 'aria-describedby': errors[id] ? `e-${id}` : undefined });
  const switchMode = (m: Mode) => {
    setMode(m);
    setErrors({});
  };

  const showTmaBootLoading = runtime.isTma && tgBootState === 'booting';
  const showTmaQuickReturn =
    runtime.isTma &&
    !user &&
    !isTmaUnlinked &&
    tgBootState !== 'booting' &&
    tgBootState !== 'expired' &&
    tgBootState !== 'unavailable' &&
    Boolean(runtime.telegram?.initData) &&
    !showManualTma;

  return (
    <div
      className="mx-auto flex min-h-[var(--app-vh)] w-full max-w-[480px] flex-col px-4 pb-10"
      style={{ paddingTop: 'max(14px, var(--safe-top))', paddingBottom: 'max(40px, var(--safe-bottom))' }}
    >
      {user && <BackButton />}
      <div className={`relative ${user ? 'mt-6' : 'mt-4'}`}>
        <h1 className="poster pr-16 text-[clamp(54px,16vw,84px)]">
          I wanna know where <span className="text-volt">u</span> stand?
        </h1>
        <span className="absolute -top-4 right-0">
          <Sticker src="/assets/obj/crossed-swords.png" size={78} tilt={12} eager />
        </span>
      </div>

      {!accountsEnabled ? (
        <div className="mt-8 rounded-[24px] bg-ink-2 p-5">
          <h2 className="poster text-3xl">Accounts are not on yet</h2>
          <p className="mt-2 text-dust">U can still play. Ur picks stay on this device and move to ur account once accounts open.</p>
          <Link to="/" className="btn btn-volt mt-5 w-full">
            Keep playing
          </Link>
        </div>
      ) : newCode ? (
        <RecoveryCode
          code={newCode}
          title={mode === 'reset' ? 'Ur new recovery code' : 'Save ur recovery code'}
          onDone={() => {
            if (user) return nav(next, { replace: true });
            setNewCode(null);
            setPassword('');
            switchMode('in');
          }}
        />
      ) : showTmaBootLoading ? (
        <div className="flex min-h-[45svh] flex-col items-center justify-center text-center" aria-busy="true" aria-live="polite">
          <span className="animate-pulse">
            <Sticker src="/assets/obj/crossed-swords.png" size={72} tilt={-6} eager />
          </span>
          <p className="poster mt-5 text-3xl">Getting ur Telegram</p>
        </div>
      ) : showTmaQuickReturn ? (
        <div className="mt-8 space-y-3 rounded-[24px] bg-ink-2 p-5">
          <h2 className="poster text-3xl">Jump back in</h2>
          {tgError ? (
            <p role="alert" className="rounded-[14px] bg-hot/15 p-3 text-sm text-hot">
              {tgError}
            </p>
          ) : (
            <p className="text-sm text-dust">Pick up right where u left off with Telegram.</p>
          )}
          <button
            type="button"
            onClick={() => void bootTelegram({ force: true })}
            className="btn btn-volt w-full text-lg"
          >
            Back in
          </button>
          <button
            type="button"
            onClick={() => {
              setShowManualTma(true);
              switchMode('in');
            }}
            className="btn btn-ghost w-full"
          >
            Use another handle
          </button>
        </div>
      ) : (
        <>
          {openMiniAppUrl && runtime.isTgInApp && (
            <div className="mt-6 rounded-[22px] bg-ink-2 p-4">
              <p className="text-sm font-semibold text-dust">Faster with 1 tap inside Telegram.</p>
              <a href={openMiniAppUrl} {...mobileLinkProps} className="btn btn-volt mt-3 w-full">
                <Icon icon={TelegramIcon} size={20} /> Open mini app
              </a>
            </div>
          )}

          {tgError && (
            <p role="alert" className="mt-5 rounded-[14px] bg-ink-2 px-4 py-3 text-sm text-dust">
              {tgError}
            </p>
          )}

          {mode === 'up' && !user && (
            <p className="mt-4 text-lg text-dust">
              {isTmaUnlinked
                ? 'Pick a name and handle so ur friends find u.'
                : 'Make an account to play. It takes 20 seconds, and ur friends find u by ur handle.'}
            </p>
          )}

          <div aria-label="Account" className="mt-6 grid grid-cols-2 gap-1.5 rounded-[18px] bg-ink-2 p-1.5">
            {(
              [
                ['up', isTmaUnlinked ? 'Start fresh' : 'New here'],
                ['in', isTmaUnlinked ? 'Link @handle' : 'Been here'],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                aria-pressed={mode === k || (k === 'in' && mode === 'reset')}
                onClick={() => switchMode(k)}
                className={`min-h-11 rounded-[13px] font-semibold transition-colors ${mode === k || (k === 'in' && mode === 'reset') ? 'bg-bone text-ink' : 'text-dust'}`}
              >
                {l}
              </button>
            ))}
          </div>

          <form onSubmit={submit} noValidate className="mt-6 space-y-5">
            {mode === 'reset' && <h2 className="poster text-3xl">Reset ur password</h2>}
            {mode === 'up' &&
              field('name', 'Name', <input id="a-name" className="field" autoComplete="nickname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} enterKeyHint="next" {...aria('name')} />)}
            {field(
              'handle',
              'Handle',
              <>
                <div className="relative">
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-mono text-dust">@</span>
                  <input id="a-handle" name="username" autoComplete="username" className="field pl-9 font-mono" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={24} value={handle} onChange={(e) => setHandle(sanitizeHandle(e.target.value))} enterKeyHint="next" {...aria('handle')} />
                </div>
                {mode === 'up' && (
                  <p className={`mt-1.5 min-h-5 text-sm ${taken ? 'text-hot' : 'text-volt'}`} aria-live="polite">
                    {!errors.handle && taken !== null ? (taken ? 'Taken. Try another.' : 'Free') : ''}
                  </p>
                )}
              </>
            )}
            {mode === 'reset' &&
              field(
                'code',
                'Recovery code',
                <input id="a-code" className="field font-mono uppercase" autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="one-time-code" value={code} maxLength={40} onChange={(e) => setCode(e.target.value)} {...aria('code')} />
              )}
            {needsPasswordField &&
              field(
                'password',
                mode === 'up' ? 'Password (10+ characters)' : mode === 'reset' ? 'New password (10+ characters)' : 'Password',
                <div className="relative">
                  <input
                    id="a-password"
                    name="password"
                    type={show ? 'text' : 'password'}
                    autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                    className="field pr-20"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    {...aria('password')}
                  />
                  <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} className="absolute right-1.5 top-1/2 min-h-11 -translate-y-1/2 rounded-[12px] px-3 text-sm font-semibold text-dust">
                    {show ? 'Hide' : 'Show'}
                  </button>
                </div>
              )}
            {mode === 'up' && (
              <div>
                <p className="mb-2 text-sm font-semibold text-dust">Ur sticker</p>
                <AvatarPicker
                  name={name}
                  handle={handle}
                  color={color}
                  avatar={avatar}
                  onChangeColor={setColor}
                  onChangeAvatar={setAvatar}
                  compact
                />
              </div>
            )}
            {errors.form && (
              <p role="alert" className="rounded-[14px] bg-hot/15 p-3 text-sm text-hot">
                {errors.form}
              </p>
            )}
            <button type="submit" disabled={busy} className="btn btn-volt w-full text-lg">
              {busy ? 'One sec' : mode === 'up' ? 'Get in' : mode === 'reset' ? 'Set new password' : 'Sign in'}
            </button>
            {mode === 'in' && (
              <button type="button" onClick={() => switchMode('reset')} className="mx-auto flex min-h-11 items-center text-sm font-semibold text-dust underline underline-offset-4">
                Forgot ur password?
              </button>
            )}
            {mode === 'reset' && (
              <button type="button" onClick={() => switchMode('in')} className="mx-auto flex min-h-11 items-center text-sm font-semibold text-dust underline underline-offset-4">
                Back to sign in
              </button>
            )}
          </form>

          {openMiniAppUrl && !runtime.isTgInApp && (
            <a href={openMiniAppUrl} {...mobileLinkProps} className="btn btn-ghost mt-4 w-full">
              <Icon icon={TelegramIcon} size={18} /> Open mini app
            </a>
          )}

          <p className="mt-5 text-center text-sm text-dust">
            {mode === 'reset'
              ? 'Use the recovery code u saved when u made ur account.'
              : isTmaUnlinked && mode === 'up'
                ? 'U can add a web password later in Ur account.'
                : 'Ur handle is how friends find u and how u sign in. No email needed. Picks u made before signing in move to ur account.'}
          </p>
        </>
      )}

      <CreatorLinks variant="strip" />
    </div>
  );
}
