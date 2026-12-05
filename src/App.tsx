import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RequireAccount } from './components/RequireAccount';
import { Shell } from './components/Shell';
import { consumeStartParam, getRuntime, startParamToPath } from './lib/runtime';
import { forgetReturn, isStandalone, takeReturnPath } from './lib/share';
import { registerTelegramBackButton } from './lib/telegram';
import { HomePage } from './pages/HomePage';
import { AccountProvider } from './store/account';

/** A screen shown when a page's code can't load (offline, or an old tab after a new release). */
function PageLoadFailed() {
  return (
    <div className="flex min-h-[60svh] flex-col items-center justify-center px-6 text-center">
      <p className="poster text-3xl">{navigator.onLine ? 'This page needs a refresh' : 'U are offline'}</p>
      <p className="mt-2 max-w-[30ch] text-dust">{navigator.onLine ? 'A newer version of Stance is out.' : 'This page has not been saved on this device yet. Connect and try again.'}</p>
      <button type="button" onClick={() => window.location.reload()} className="btn btn-volt mt-5">
        Try again
      </button>
    </div>
  );
}

const page = <T extends string>(load: () => Promise<Record<T, React.ComponentType>>, name: T) =>
  lazy(async (): Promise<{ default: React.ComponentType }> => {
    try {
      return { default: (await load())[name] };
    } catch {
      return { default: PageLoadFailed };
    }
  });

const AuthPage = page(() => import('./pages/AuthPage'), 'AuthPage');
const LoginLinkPage = page(() => import('./pages/LoginLinkPage'), 'LoginLinkPage');
const ConnectTelegramPage = page(() => import('./pages/LoginLinkPage'), 'ConnectTelegramPage');
const PlayPage = page(() => import('./pages/PlayPage'), 'PlayPage');
const CreatePage = page(() => import('./pages/CreatePage'), 'CreatePage');
const CreateOnePage = page(() => import('./pages/CreateOnePage'), 'CreateOnePage');
const CreateStackPage = page(() => import('./pages/CreateStackPage'), 'CreateStackPage');
const DiscoverPage = page(() => import('./pages/DiscoverPage'), 'DiscoverPage');
const FriendsPage = page(() => import('./pages/FriendsPage'), 'FriendsPage');
const FriendProfilePage = page(() => import('./pages/FriendProfilePage'), 'FriendProfilePage');
const VerdictPage = page(() => import('./pages/VerdictPage'), 'VerdictPage');
const CardPage = page(() => import('./pages/CardPage'), 'CardPage');
const GuessPage = page(() => import('./pages/GuessPage'), 'GuessPage');
const GuessedPage = page(() => import('./pages/GuessedPage'), 'GuessedPage');
const MePage = page(() => import('./pages/MePage'), 'MePage');
const ShortLinkPage = page(() => import('./pages/ShortLinkPage'), 'ShortLinkPage');
const InvitePage = page(() => import('./pages/ShortLinkPage'), 'InvitePage');

const TOP_LEVEL_TABS = new Set(['/', '/discover', '/friends', '/create']);

/**
 * Resolves Telegram `startapp` deep links cleanly before standalone return-after-share restoration,
 * and ensures TMA back button mirrors nested-route navigation on subpages.
 */
function LaunchRouter() {
  const nav = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    const startTarget = startParamToPath(consumeStartParam());
    if (startTarget) {
      forgetReturn();
      if (pathname !== startTarget) {
        nav(startTarget, { replace: true });
      }
      return;
    }

    if (getRuntime().isTma) {
      forgetReturn();
      return;
    }

    const path = takeReturnPath();
    if (path && isStandalone() && pathname === '/' && path !== '/') {
      nav(path, { replace: true });
    }
    const back = () => document.visibilityState === 'visible' && window.setTimeout(forgetReturn, 2000);
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!getRuntime().isTma) return;
    if (TOP_LEVEL_TABS.has(pathname) || pathname.startsWith('/play')) return;
    if (pathname === '/auth') {
      return;
    }
    return registerTelegramBackButton(() => {
      if (window.history.length > 1) nav(-1);
      else nav('/');
    });
  }, [pathname, nav]);

  return null;
}

export function App() {
  return (
    <ErrorBoundary>
      <AccountProvider>
        <BrowserRouter>
          <Toaster
            position="top-center"
            theme="dark"
            offset={{ top: 'max(16px, var(--safe-top))' }}
            toastOptions={{ style: { background: '#2b2621', border: '1.5px solid #3a332c', color: '#f4eee4', borderRadius: 16, fontFamily: 'var(--font-sans)' } }}
          />
          <LaunchRouter />
          <Shell>
            <Suspense fallback={<div className="min-h-[var(--app-vh)]" aria-busy="true" />}>
              <Routes>
                <Route path="/auth" element={<AuthPage />} />
                <Route path="/l/:token" element={<LoginLinkPage />} />
                <Route path="/connect/:code" element={<ConnectTelegramPage />} />
                <Route element={<RequireAccount />}>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/play/:deckId" element={<PlayPage />} />
                  <Route path="/discover" element={<DiscoverPage />} />
                  <Route path="/friends" element={<FriendsPage />} />
                  <Route path="/friends/:handle" element={<FriendProfilePage />} />
                  <Route path="/guess/:handle" element={<GuessPage />} />
                  <Route path="/guessed" element={<GuessedPage />} />
                  <Route path="/me" element={<MePage />} />
                  <Route path="/create" element={<CreatePage />} />
                  <Route path="/create/one" element={<CreateOnePage />} />
                  <Route path="/create/stack" element={<CreateStackPage />} />
                  <Route path="/create/stack/:stackId" element={<CreateStackPage />} />
                  <Route path="/verdict/:payload" element={<VerdictPage />} />
                  <Route path="/compare/:handle" element={<VerdictPage />} />
                  <Route path="/card/:id" element={<CardPage />} />
                  <Route path="/v/:code" element={<ShortLinkPage />} />
                  <Route path="/i/:handle" element={<InvitePage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </Shell>
        </BrowserRouter>
      </AccountProvider>
    </ErrorBoundary>
  );
}

export default App;
