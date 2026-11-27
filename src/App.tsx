import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import { RequireAccount } from './components/RequireAccount';
import { forgetReturn, isStandalone, takeReturnPath } from './lib/share';
import { Shell } from './components/Shell';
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
const PlayPage = page(() => import('./pages/PlayPage'), 'PlayPage');
const CreatePage = page(() => import('./pages/CreatePage'), 'CreatePage');
const DiscoverPage = page(() => import('./pages/DiscoverPage'), 'DiscoverPage');
const FriendsPage = page(() => import('./pages/FriendsPage'), 'FriendsPage');
const FriendProfilePage = page(() => import('./pages/FriendProfilePage'), 'FriendProfilePage');
const VerdictPage = page(() => import('./pages/VerdictPage'), 'VerdictPage');
const CardPage = page(() => import('./pages/CardPage'), 'CardPage');
const MePage = page(() => import('./pages/MePage'), 'MePage');
const ShortLinkPage = page(() => import('./pages/ShortLinkPage'), 'ShortLinkPage');
const InvitePage = page(() => import('./pages/ShortLinkPage'), 'InvitePage');

/**
 * If the phone closed the installed app while the player was sharing, it reopens on Home.
 * This puts them back on the page they shared from. A normal return just forgets it.
 */
function ReturnAfterShare() {
  const nav = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    const path = takeReturnPath();
    if (path && isStandalone() && pathname === '/' && path !== '/') nav(path, { replace: true });
    const back = () => document.visibilityState === 'visible' && window.setTimeout(forgetReturn, 2000);
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

export function App() {
  return (
    <AccountProvider>
      <BrowserRouter>
        <Toaster
          position="top-center"
          theme="dark"
          offset={{ top: 'max(16px, env(safe-area-inset-top))' }}
          toastOptions={{ style: { background: '#2b2621', border: '1.5px solid #3a332c', color: '#f4eee4', borderRadius: 16, fontFamily: 'var(--font-sans)' } }}
        />
        <ReturnAfterShare />
        <Shell>
          <Suspense fallback={<div className="min-h-[60svh]" aria-busy="true" />}>
            <Routes>
              <Route path="/auth" element={<AuthPage />} />
              <Route element={<RequireAccount />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/play/:deckId" element={<PlayPage />} />
                <Route path="/discover" element={<DiscoverPage />} />
                <Route path="/friends" element={<FriendsPage />} />
                <Route path="/friends/:handle" element={<FriendProfilePage />} />
                <Route path="/me" element={<MePage />} />
                <Route path="/create" element={<CreatePage />} />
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
  );
}

export default App;
