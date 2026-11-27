import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { Shell } from './components/Shell';
import { HomePage } from './pages/HomePage';
import { AccountProvider } from './store/account';

const page = <T extends string>(load: () => Promise<Record<T, React.ComponentType>>, name: T) =>
  lazy(() => load().then((m) => ({ default: m[name] })));

const AuthPage = page(() => import('./pages/AuthPage'), 'AuthPage');
const PlayPage = page(() => import('./pages/PlayPage'), 'PlayPage');
const CreatePage = page(() => import('./pages/CreatePage'), 'CreatePage');
const DiscoverPage = page(() => import('./pages/DiscoverPage'), 'DiscoverPage');
const FriendsPage = page(() => import('./pages/FriendsPage'), 'FriendsPage');
const FriendProfilePage = page(() => import('./pages/FriendProfilePage'), 'FriendProfilePage');
const VerdictPage = page(() => import('./pages/VerdictPage'), 'VerdictPage');
const CardPage = page(() => import('./pages/CardPage'), 'CardPage');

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
        <Shell>
          <Suspense fallback={<div className="min-h-[60svh]" aria-busy="true" />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/auth" element={<AuthPage />} />
              <Route path="/play/:deckId" element={<PlayPage />} />
              <Route path="/discover" element={<DiscoverPage />} />
              <Route path="/friends" element={<FriendsPage />} />
              <Route path="/friends/:handle" element={<FriendProfilePage />} />
              <Route path="/create" element={<CreatePage />} />
              <Route path="/verdict/:payload" element={<VerdictPage />} />
              <Route path="/compare/:handle" element={<VerdictPage />} />
              <Route path="/card/:id" element={<CardPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </Shell>
      </BrowserRouter>
    </AccountProvider>
  );
}

export default App;
