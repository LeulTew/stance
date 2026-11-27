import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BackButton, Sticker } from '../components/kit';
import { sanitizeHandle } from '../lib/format';
import { isSupabaseConfigured } from '../lib/supabase';
import { useAppStore } from '../store/useAppStore';
import { AVATAR_SWATCHES } from '../theme/palette';

export function AuthPage() {
  const { signUp, signIn } = useAppStore();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next')?.startsWith('/') ? params.get('next')! : '/';
  const [mode, setMode] = useState<'up' | 'in'>('up');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [color, setColor] = useState(AVATAR_SWATCHES[7]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (mode === 'up') {
      if (!name.trim()) errs.name = 'What do ur friends call u?';
      if (sanitizeHandle(handle).length < 3) errs.handle = '3+ letters, numbers or _';
    } else if (!email.trim() && !handle.trim()) errs.handle = 'Type ur handle';
    if (isSupabaseConfigured) {
      if (!email.includes('@')) errs.email = 'Need a real email';
      if (password.length < 6) errs.password = '6+ characters';
    }
    setErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) return document.getElementById(`a-${first}`)?.focus();

    setBusy(true);
    const res =
      mode === 'up'
        ? await signUp({
            displayName: name.trim(),
            handle: sanitizeHandle(handle),
            monogramColor: color,
            email: email || undefined,
            password: password || undefined,
            seedDemo: false,
          })
        : await signIn({ handleOrEmail: isSupabaseConfigured ? email : handle, password: password || undefined });
    setBusy(false);
    if (res.error) {
      setErrors({ form: res.error });
      return;
    }
    toast.success(mode === 'up' ? `U're in, @${sanitizeHandle(handle)}` : 'Welcome back');
    nav(next, { replace: true });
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

  return (
    <div className="mx-auto flex min-h-[100svh] w-full max-w-[480px] flex-col px-4 pb-10" style={{ paddingTop: 'max(14px, env(safe-area-inset-top))' }}>
      <BackButton />
      <div className="relative mt-6">
        <h1 className="poster pr-16 text-[clamp(54px,16vw,84px)]">
          I wanna know where <span className="text-volt">u</span> stand?
        </h1>
        <span className="absolute -top-4 right-0">
          <Sticker src="/assets/obj/crossed-swords.png" size={78} tilt={12} eager />
        </span>
      </div>

      <div role="tablist" aria-label="Account" className="mt-8 grid grid-cols-2 gap-1.5 rounded-[18px] bg-ink-2 p-1.5">
        {(
          [
            ['up', 'New here'],
            ['in', 'Been here'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setErrors({}); }} className={`min-h-11 rounded-[13px] font-semibold transition-colors ${mode === k ? 'bg-bone text-ink' : 'text-dust'}`}>
            {l}
          </button>
        ))}
      </div>

      <form onSubmit={submit} noValidate className="mt-6 space-y-5">
        {mode === 'up' &&
          field('name', 'Name', <input id="a-name" className="field" autoComplete="nickname" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} enterKeyHint="next" {...aria('name')} />)}
        {(mode === 'up' || !isSupabaseConfigured) &&
          field(
            'handle',
            'Handle',
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-mono text-dust">@</span>
              <input id="a-handle" className="field pl-9 font-mono" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={20} value={handle} onChange={(e) => setHandle(sanitizeHandle(e.target.value))} enterKeyHint="next" {...aria('handle')} />
            </div>
          )}
        {isSupabaseConfigured && (
          <>
            {field('email', 'Email', <input id="a-email" type="email" inputMode="email" autoComplete="email" spellCheck={false} className="field" value={email} onChange={(e) => setEmail(e.target.value)} {...aria('email')} />)}
            {field('password', 'Password', <input id="a-password" type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} className="field" value={password} onChange={(e) => setPassword(e.target.value)} {...aria('password')} />)}
          </>
        )}
        {mode === 'up' && (
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-dust">Ur color</legend>
            <div className="flex flex-wrap gap-2.5">
              {AVATAR_SWATCHES.map((c) => (
                <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} className="h-11 w-11 rounded-full transition-transform active:scale-90" style={{ background: c, boxShadow: color === c ? '0 0 0 3px #15120f, 0 0 0 5.5px #f4eee4' : undefined }} />
              ))}
            </div>
          </fieldset>
        )}
        {errors.form && <p role="alert" className="rounded-[14px] bg-hot/15 p-3 text-sm text-hot">{errors.form}</p>}
        <button type="submit" disabled={busy} className="btn btn-volt w-full text-lg">
          {busy ? 'One sec' : mode === 'up' ? 'Get in' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
