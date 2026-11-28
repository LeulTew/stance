import { useEffect, useState } from 'react';
import {
  buildTelegramMiniAppUrl,
  getRuntime,
  hasTelegramBotConfig,
  nextPathToStartParam,
  type RuntimeSurface,
} from './runtime';
import { useHomeScreenShortcut } from './telegram';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'stance_install_dismissed_at';
const VISITS_KEY = 'stance_visits';
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage can be blocked
  }
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIos() {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Chrome fires this once, often before React mounts, so it is caught here at startup. */
export function captureInstallPrompt() {
  if (typeof window === 'undefined') return;
  const n = Number(read(VISITS_KEY) ?? '0') + 1;
  write(VISITS_KEY, String(n));
  window.addEventListener('beforeinstallprompt', (e) => {
    if (getRuntime().isTma) return;
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    notify();
  });
}

/** Chat and social apps open links in their own browser, which cannot add to the home screen. */
export function isInAppBrowser() {
  if (typeof navigator === 'undefined') return false;
  return /FBAN|FBAV|Instagram|Line\/|Twitter|TikTok|Snapchat|Telegram|WhatsApp|LinkedInApp|GSA\//i.test(navigator.userAgent);
}

export type InstallMode = 'prompt' | 'ios' | 'ios-inapp' | 'tg-inapp' | 'tma' | null;

/** Computes install prompt mode across all four surfaces while preserving non-TG in-app behavior. */
export function resolveInstallMode(opts: {
  surface: RuntimeSurface;
  installed: boolean;
  hasDeferredPrompt: boolean;
  ios: boolean;
  inAppBrowser: boolean;
  tgHomeReady: boolean;
  hasTgBotConfig: boolean;
}): InstallMode {
  if (opts.installed || opts.surface === 'standalone') return null;
  if (opts.surface === 'tma') return opts.tgHomeReady ? 'tma' : null;
  if (opts.surface === 'tg-inapp') {
    if (opts.hasTgBotConfig) return 'tg-inapp';
    return opts.ios ? 'ios-inapp' : null;
  }
  if (opts.hasDeferredPrompt) return 'prompt';
  if (opts.ios) return opts.inAppBrowser ? 'ios-inapp' : 'ios';
  return null;
}

function currentRoutePath(): string {
  if (typeof location === 'undefined') return '/';
  const pathname = typeof location.pathname === 'string' && location.pathname ? location.pathname : '/';
  const search = typeof location.search === 'string' ? location.search : '';
  return `${pathname}${search}`;
}

export function useInstall() {
  const [, force] = useState(0);
  const tgHome = useHomeScreenShortcut();

  useEffect(() => {
    const fn = () => force((x) => x + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  const rt = getRuntime();
  const botConfigured = hasTelegramBotConfig();
  const mode = resolveInstallMode({
    surface: rt.surface,
    installed: installed || isStandalone(),
    hasDeferredPrompt: Boolean(deferred),
    ios: isIos(),
    inAppBrowser: isInAppBrowser(),
    tgHomeReady: tgHome.ready,
    hasTgBotConfig: botConfigured,
  });

  const dismissedAt = Number(read(DISMISS_KEY) ?? '0');
  const snoozed = Date.now() - dismissedAt < SNOOZE_MS;
  const visits = Number(read(VISITS_KEY) ?? '1');
  const tgMiniAppUrl = buildTelegramMiniAppUrl();
  const openInTelegramUrlForCurrentRoute = buildTelegramMiniAppUrl(nextPathToStartParam(currentRoutePath()));

  return {
    mode,
    surface: rt.surface,
    snoozed,
    visits,
    tgMiniAppUrl,
    tgHomeReady: tgHome.ready,
    addToTgHomeScreen: tgHome.add,
    openInTelegramUrlForCurrentRoute,
    openTelegramUrl: openInTelegramUrlForCurrentRoute ?? tgMiniAppUrl,
    canAddTgHome: tgHome.ready,
    addTgHome: tgHome.add,
    async install(): Promise<boolean> {
      if (!deferred) return false;
      const e = deferred;
      deferred = null;
      await e.prompt();
      const { outcome } = await e.userChoice;
      if (outcome === 'dismissed') write(DISMISS_KEY, String(Date.now()));
      notify();
      return outcome === 'accepted';
    },
    dismiss() {
      write(DISMISS_KEY, String(Date.now()));
      notify();
    },
  };
}
