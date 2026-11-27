import { useEffect, useState } from 'react';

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

export type InstallMode = 'prompt' | 'ios' | 'ios-inapp' | null;

export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((x) => x + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);

  const mode: InstallMode = installed || isStandalone() ? null : deferred ? 'prompt' : isIos() ? (isInAppBrowser() ? 'ios-inapp' : 'ios') : null;
  const dismissedAt = Number(read(DISMISS_KEY) ?? '0');
  const snoozed = Date.now() - dismissedAt < SNOOZE_MS;
  const visits = Number(read(VISITS_KEY) ?? '1');

  return {
    mode,
    snoozed,
    visits,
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
