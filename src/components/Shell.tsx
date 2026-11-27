import {
  GameController03Icon,
  Home09Icon,
  PlusSignIcon,
  SparklesIcon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import { motion } from 'motion/react';
import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAppStore } from '../store/useAppStore';
import { InstallPrompt, useKeyboardOpen } from './InstallPrompt';
import { Icon } from './kit';

const TABS = [
  { to: '/', label: 'Decks', icon: Home09Icon },
  { to: '/discover', label: 'Did u know', icon: SparklesIcon },
  { to: 'PLAY', label: 'Play', icon: GameController03Icon },
  { to: '/friends', label: 'Friends', icon: UserGroupIcon },
  { to: '/create', label: 'Create', icon: PlusSignIcon },
] as const;

function Dock() {
  const { pathname } = useLocation();
  const { packs, stances, friends } = useAppStore();
  const requests = friends.filter((f) => f.status === 'pending_incoming').length;
  const keyboard = useKeyboardOpen();
  const nextDeck = packs.find((p) => p.questionIds.some((id) => !stances[id]))?.id ?? 'all-106';
  const active = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to));

  if (keyboard) return null;
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-3"
      style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
    >
      <ul className="flex h-16 w-full max-w-[440px] items-center justify-between rounded-[24px] border-[1.5px] border-line bg-ink-2 px-1.5">
        {TABS.map((t) => {
          if (t.to === 'PLAY') {
            return (
              <li key="play" className="-mt-7">
                <Link
                  to={`/play/${nextDeck}`}
                  aria-label="Play next deck"
                  className="grid h-[62px] w-[62px] -rotate-6 place-items-center rounded-[20px] bg-volt text-ink shadow-[0_5px_0_#8aa60b] transition-transform duration-150 active:translate-y-1 active:shadow-[0_1px_0_#8aa60b]"
                >
                  <Icon icon={t.icon} size={30} stroke={2.2} />
                </Link>
              </li>
            );
          }
          const on = active(t.to);
          return (
            <li key={t.to} className="flex-1">
              <Link
                to={t.to}
                aria-current={on ? 'page' : undefined}
                className={`relative mx-auto flex h-14 max-w-[76px] flex-col items-center justify-center gap-0.5 rounded-[18px] text-[11px] font-semibold transition-colors ${on ? 'text-bone' : 'text-dust'}`}
              >
                {on && (
                  <motion.span
                    layoutId="dock-pill"
                    className="absolute inset-0 rounded-[18px] bg-ink-3"
                    transition={{ type: 'spring', duration: 0.4, bounce: 0.15 }}
                  />
                )}
                <span className="relative">
                  <Icon icon={t.icon} size={22} stroke={on ? 2.3 : 1.8} />
                  {t.to === '/friends' && requests > 0 && (
                    <span className="tnum absolute -right-2.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-hot px-1 font-mono text-[10px] text-ink">
                      {requests}
                      <span className="sr-only"> friend requests</span>
                    </span>
                  )}
                </span>
                <span className="relative whitespace-nowrap">{t.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { authState } = useAppStore();
  const inApp = authState === 'signedIn' || authState === 'guest';
  const immersive = !inApp || pathname.startsWith('/play') || pathname.startsWith('/auth') || pathname.startsWith('/card');
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-volt focus:px-4 focus:py-3 focus:text-ink">
        Skip to content
      </a>
      <main
        id="main"
        className={immersive ? '' : 'mx-auto w-full max-w-[640px] px-4 pb-32'}
        style={immersive ? undefined : { paddingTop: 'max(16px, env(safe-area-inset-top))' }}
      >
        {children}
      </main>
      {!immersive && <InstallPrompt />}
      {!immersive && <Dock />}
    </>
  );
}
