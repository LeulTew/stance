import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAppStore } from '../store/useAppStore';
import { Sticker } from './kit';

/**
 * Everything but sign-in needs an account. Signed-out visitors go to sign-up, and come back to
 * the page they opened (a shared verdict or invite link) once they are in.
 */
export function RequireAccount() {
  const { authState } = useAppStore();
  const location = useLocation();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (authState !== 'loading') return setSlow(false);
    const t = window.setTimeout(() => setSlow(true), 10_000);
    return () => window.clearTimeout(t);
  }, [authState]);

  if (authState === 'signedIn' || authState === 'guest') return <Outlet />;

  if (authState === 'signedOut') {
    const here = `${location.pathname}${location.search}`;
    return <Navigate to={here === '/' ? '/auth' : `/auth?next=${encodeURIComponent(here)}`} replace />;
  }

  return (
    <div className="flex min-h-[70svh] flex-col items-center justify-center text-center" aria-busy="true" aria-live="polite">
      <span className="animate-pulse">
        <Sticker src="/assets/obj/crossed-swords.png" size={84} tilt={-8} eager />
      </span>
      <p className="poster mt-5 text-3xl">Getting ur account</p>
      {slow && (
        <div className="mt-4 max-w-[30ch] text-dust">
          <p>This is taking a while. Check ur connection.</p>
          <button type="button" onClick={() => window.location.reload()} className="btn btn-ghost mt-4">
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
