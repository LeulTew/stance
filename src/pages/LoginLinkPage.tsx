import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAppStore } from '../store/useAppStore';

/** Opens a one-time sign-in link made in Telegram (Mini App or the bot's /web). */
export function LoginLinkPage() {
  const { token = '' } = useParams();
  const { redeemWebLogin } = useAppStore();
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void redeemWebLogin(token).then((r) => {
      if (r.error) setError(r.error);
      else nav('/', { replace: true });
    });
  }, [token, redeemWebLogin, nav]);

  if (!error) {
    return (
      <div className="flex min-h-[60svh] items-center justify-center text-dust" aria-busy="true">
        Signing u in
      </div>
    );
  }
  return (
    <div className="flex min-h-[60svh] flex-col items-center justify-center px-6 text-center">
      <p className="poster text-3xl">Link didn't work</p>
      <p className="mt-2 max-w-[30ch] text-dust">{error}</p>
      <Link to="/auth" className="btn btn-volt mt-5">Sign in</Link>
    </div>
  );
}

/** Links a web/PWA account directly when opened in Telegram Mini App via `startapp=link_<code>`. */
export function ConnectTelegramPage() {
  const { code = '' } = useParams();
  const { redeemConnectCode } = useAppStore();
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'telegram_taken' | 'error'>('loading');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void redeemConnectCode(code).then((r) => {
      if (r.status === 'linked') {
        nav('/me', { replace: true });
        return;
      }
      setStatus(r.status === 'telegram_taken' ? 'telegram_taken' : 'error');
      setError(r.error ?? 'Could not link Telegram.');
    });
  }, [code, redeemConnectCode, nav]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-[60svh] items-center justify-center text-dust" aria-busy="true">
        Linking Telegram
      </div>
    );
  }
  return (
    <div className="flex min-h-[60svh] flex-col items-center justify-center px-6 text-center">
      <p className="poster text-3xl">{status === 'telegram_taken' ? 'Telegram already linked' : "Link didn't work"}</p>
      <p className="mt-2 max-w-[34ch] text-dust">{error}</p>
      <Link to="/me" className="btn btn-volt mt-5">
        {status === 'telegram_taken' ? 'Open Ur account' : 'Continue'}
      </Link>
    </div>
  );
}
