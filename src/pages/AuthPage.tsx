import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BackButton, Sticker } from '../components/kit';
import { sanitizeHandle } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import { AVATAR_SWATCHES } from '../theme/palette';

const SWATCH_NAMES = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Pink', 'Lime'];

type Mode = 'up' | 'in' | 'reset';

/** Shows a recovery code once, with copy. The player must confirm they saved it. */
function RecoveryCode({ code, onDone, title }: { code: string; onDone: () => void; title: string }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Code copied');
    } catch {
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
  const { signUp, signIn, accountsEnabled, user, isHandleAvailable, createRecoveryCode, resetPassword } = useAppStore();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next')?.startsWith('/') ? params.get('next')! : '/';
  const [mode, setMode] = useState<Mode>('up');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [color, setColor] = useState(AVATAR_SWATCHES[7]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState<boolean | null>(null);
  /** After sign-up or a reset, the code to show before leaving this page. */
  const [newCode, setNewCode] = useState<string | null>(null);
  const [wantCode, setWantCode] = useState(false);

  // Leave once signed in, except while a fresh account still has to see its recovery code.
  useEffect(() => {
    if (user && !wantCode && !newCode) nav(next, { replace: true });
  }, [user, wantCode, newCode, next, nav]);

  // A new account gets its recovery code as soon as the account is ready. `wantCode` stays set
  // until the code is shown, so the redirect above can't fire in between.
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
        toast.error('Could not make a recovery code. Make one later on the Friends page.');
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
      if (password.length < 10) errs.password = '10+ characters';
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
        // Set first: the account can become ready before signUp returns, and the page must not leave without the code.
        setWantCode(true);
        const res = await signUp({ displayName: name.trim(), handle: h, monogramColor: color, password });
        if (res.error) {
          // A slow sign-up may still finish on the server; keep waiting to show its code if it does.
          if (!res.timedOut) setWantCode(false);
          return setErrors({ form: res.error });
        }
        toast.success(`U're in, @${h}`);
      } else if (mode === 'in') {
        const res = await signIn({ handle: h, password });
        if (res.error) return setErrors({ form: res.error });
        toast.success('Welcome back');
      } else {
        const res = await resetPassword(h, code, password);
        if (res.error) return setErrors({ form: res.error });
        // The old code is used up: show the new one even if signing in right after fails.
        setNewCode(res.newCode!);
        toast.success('Password changed');
        const signed = await signIn({ handle: h, password });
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

  return (
    <div className="mx-auto flex min-h-[100svh] w-full max-w-[480px] flex-col px-4 pb-10" style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}>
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
      ) : (
        <>
          {mode === 'up' && !user && (
            <p className="mt-4 text-lg text-dust">Make an account to play. It takes 20 seconds, and ur friends find u by ur handle.</p>
          )}
          <div aria-label="Account" className="mt-8 grid grid-cols-2 gap-1.5 rounded-[18px] bg-ink-2 p-1.5">
            {(
              [
                ['up', 'New here'],
                ['in', 'Been here'],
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
            {field(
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
              <fieldset>
                <legend className="mb-2 text-sm font-semibold text-dust">Ur color</legend>
                <div className="flex flex-wrap gap-2.5">
                  {AVATAR_SWATCHES.map((c, i) => (
                    <button key={c} type="button" aria-label={SWATCH_NAMES[i] ?? `Color ${i + 1}`} aria-pressed={color === c} onClick={() => setColor(c)} className="h-11 w-11 rounded-full transition-transform active:scale-90" style={{ background: c, boxShadow: color === c ? '0 0 0 3px #15120f, 0 0 0 5.5px #f4eee4' : undefined }} />
                  ))}
                </div>
              </fieldset>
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
          <p className="mt-5 text-center text-sm text-dust">
            {mode === 'reset'
              ? 'Use the recovery code u saved when u made ur account.'
              : 'Ur handle is how friends find u and how u sign in. No email needed. Picks u made before signing in move to ur account.'}
          </p>
        </>
      )}
    </div>
  );
}
