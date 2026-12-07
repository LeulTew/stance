import { useCallback, useEffect, useState } from 'react';
import type { TelegramHomeScreenStatus, TelegramWebApp } from '../types/telegram';
import { getRuntime } from './runtime';

const DEFAULT_CHROME_COLOR = '#15120f';
const TELEGRAM_SDK_URL = 'https://telegram.org/js/telegram-web-app.js';
const SDK_LOAD_TIMEOUT_MS = 3000;
const HOMESCREEN_CHECK_TIMEOUT_MS = 1500;
const CONFIRM_MAX_LENGTH = 250;

let desiredChromeColor = DEFAULT_CHROME_COLOR;
let desiredVerticalSwipes = true;
const backHandlers: Array<() => void> = [];

let hydratedWa: TelegramWebApp | null = null;
let boundBackWa: TelegramWebApp | null = null;
let bridgePromise: Promise<TelegramWebApp | null> | null = null;
const bridgeListeners = new Set<() => void>();

function tryCall(fn: () => void): void {
  try {
    fn();
  } catch {
    // ignore unsupported Telegram client method errors
  }
}

function getActiveWebApp(): TelegramWebApp | null {
  if (typeof window === 'undefined' || !getRuntime().isTma) return null;
  return window.Telegram?.WebApp ?? null;
}

function isVersionAtLeast(wa: TelegramWebApp, minVersion: string): boolean {
  if (typeof wa.isVersionAtLeast === 'function') {
    try {
      return wa.isVersionAtLeast(minVersion);
    } catch {
      return false;
    }
  }
  const actual = (wa.version ?? '').split('.').map(Number);
  const required = minVersion.split('.').map(Number);
  const len = Math.max(actual.length, required.length);
  for (let i = 0; i < len; i++) {
    const a = Number.isFinite(actual[i]) ? actual[i] : 0;
    const b = Number.isFinite(required[i]) ? required[i] : 0;
    if (a > b) return true;
    if (a < b) return false;
  }
  return len > 0;
}

function px(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? `${value}px` : '0px';
}

const onViewportOrSafeAreaChange = () => {
  if (hydratedWa) syncTelegramViewportVars(hydratedWa);
};

const dispatchBackButton = () => {
  const top = backHandlers[backHandlers.length - 1];
  if (top) top();
};

function applyChromeColor(wa: TelegramWebApp, hex: string): void {
  tryCall(() => {
    if (typeof wa.setHeaderColor === 'function') {
      wa.setHeaderColor(isVersionAtLeast(wa, '6.9') ? hex : 'bg_color');
    }
  });
  tryCall(() => {
    if (typeof wa.setBackgroundColor === 'function') {
      wa.setBackgroundColor(hex);
    }
  });
  tryCall(() => {
    if (typeof wa.setBottomBarColor === 'function' && isVersionAtLeast(wa, '7.10')) {
      wa.setBottomBarColor(hex);
    }
  });
}

function applyVerticalSwipes(wa: TelegramWebApp, enabled: boolean): void {
  tryCall(() => {
    if (enabled) wa.enableVerticalSwipes?.();
    else wa.disableVerticalSwipes?.();
  });
}

function syncBackButton(wa: TelegramWebApp): void {
  if (!wa?.BackButton) return;
  if (backHandlers.length > 0) {
    if (boundBackWa !== wa) {
      if (boundBackWa?.BackButton) {
        tryCall(() => boundBackWa!.BackButton.offClick(dispatchBackButton));
      }
      tryCall(() => wa.BackButton.onClick(dispatchBackButton));
      boundBackWa = wa;
    }
    tryCall(() => wa.BackButton.show());
  } else {
    if (boundBackWa === wa) {
      tryCall(() => wa.BackButton.offClick(dispatchBackButton));
      boundBackWa = null;
    }
    tryCall(() => wa.BackButton.hide());
  }
}

/** Syncs Telegram viewport and safe-area insets to CSS custom properties on `:root`. */
export function syncTelegramViewportVars(wa: TelegramWebApp | null = getActiveWebApp()): void {
  if (!wa || typeof document === 'undefined') return;
  const style = document.documentElement?.style;
  if (!style || typeof style.setProperty !== 'function') return;

  const height =
    typeof wa.viewportStableHeight === 'number' && Number.isFinite(wa.viewportStableHeight) && wa.viewportStableHeight > 0
      ? wa.viewportStableHeight
      : typeof wa.viewportHeight === 'number' && Number.isFinite(wa.viewportHeight) && wa.viewportHeight > 0
        ? wa.viewportHeight
        : null;
  if (height !== null) {
    style.setProperty('--tg-viewport-stable-height', `${height}px`);
  }

  const safe = wa.safeAreaInset;
  style.setProperty('--tg-safe-area-inset-top', px(safe?.top));
  style.setProperty('--tg-safe-area-inset-right', px(safe?.right));
  style.setProperty('--tg-safe-area-inset-bottom', px(safe?.bottom));
  style.setProperty('--tg-safe-area-inset-left', px(safe?.left));

  const contentSafe = wa.contentSafeAreaInset;
  style.setProperty('--tg-content-safe-area-inset-top', px(contentSafe?.top));
  style.setProperty('--tg-content-safe-area-inset-right', px(contentSafe?.right));
  style.setProperty('--tg-content-safe-area-inset-bottom', px(contentSafe?.bottom));
  style.setProperty('--tg-content-safe-area-inset-left', px(contentSafe?.left));
}

/** Replays desired bridge state and subscribes to Telegram viewport/safe-area events once per client instance. */
export function hydrateBridge(wa: TelegramWebApp): void {
  if (hydratedWa === wa) return;
  if (hydratedWa) {
    tryCall(() => hydratedWa!.offEvent?.('viewportChanged', onViewportOrSafeAreaChange));
    tryCall(() => hydratedWa!.offEvent?.('safeAreaChanged', onViewportOrSafeAreaChange));
    tryCall(() => hydratedWa!.offEvent?.('contentSafeAreaChanged', onViewportOrSafeAreaChange));
  }
  hydratedWa = wa;

  tryCall(() => wa.ready?.());
  tryCall(() => wa.expand?.());
  syncTelegramViewportVars(wa);

  tryCall(() => wa.onEvent?.('viewportChanged', onViewportOrSafeAreaChange));
  tryCall(() => wa.onEvent?.('safeAreaChanged', onViewportOrSafeAreaChange));
  tryCall(() => wa.onEvent?.('contentSafeAreaChanged', onViewportOrSafeAreaChange));

  applyChromeColor(wa, desiredChromeColor);
  applyVerticalSwipes(wa, desiredVerticalSwipes);
  syncBackButton(wa);

  bridgeListeners.forEach((fn) => fn());
}

/**
 * Conditionally injects Telegram's WebApp SDK only inside a Telegram Mini App launch (`isTma`).
 * Resolves to null cleanly after 3000ms or when offline without throwing.
 */
export function initTelegramBridge(): Promise<TelegramWebApp | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  if (!getRuntime().isTma) {
    return Promise.resolve(null);
  }
  const existing = getActiveWebApp();
  if (existing) {
    hydrateBridge(existing);
    return Promise.resolve(existing);
  }
  if (bridgePromise) {
    return bridgePromise;
  }

  let settled = false;
  const pending = new Promise<TelegramWebApp | null>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const finish = (wa: TelegramWebApp | null) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (bridgePromise === pending) bridgePromise = null;
      if (wa) hydrateBridge(wa);
      resolve(wa);
    };

    try {
      const script = document.createElement('script');
      script.src = TELEGRAM_SDK_URL;
      script.async = true;
      if (script.dataset) script.dataset.tgWebapp = 'true';
      script.onload = () => finish(getActiveWebApp());
      script.onerror = () => finish(null);

      timer = setTimeout(() => finish(getActiveWebApp()), SDK_LOAD_TIMEOUT_MS);

      const parent = document.head ?? document.documentElement;
      if (!parent || typeof parent.appendChild !== 'function') {
        finish(null);
        return;
      }
      parent.appendChild(script);
    } catch {
      finish(null);
    }
  });

  if (!settled) bridgePromise = pending;
  return pending;
}

/** Sets desired Telegram chrome colors (replayed automatically once SDK loads). */
export function setChromeColor(hex: string): void {
  desiredChromeColor = hex;
  const wa = getActiveWebApp();
  if (wa) applyChromeColor(wa, hex);
}

/** Resets Telegram chrome colors back to Stance's fight-night ink `#15120f`. */
export function resetChromeColor(): void {
  setChromeColor(DEFAULT_CHROME_COLOR);
}

/** Toggles Telegram vertical swipe-to-minimize (replayed on bridge load). */
export function setVerticalSwipesEnabled(enabled: boolean): void {
  desiredVerticalSwipes = enabled;
  const wa = getActiveWebApp();
  if (wa) applyVerticalSwipes(wa, enabled);
}

/**
 * Registers a handler on a LIFO Telegram BackButton stack and returns an idempotent unregister fn.
 * Only the topmost handler runs on back press, and the button hides when the stack empties.
 */
export function registerTelegramBackButton(handler: () => void): () => void {
  backHandlers.push(handler);
  const wa = getActiveWebApp();
  if (wa) syncBackButton(wa);

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const idx = backHandlers.lastIndexOf(handler);
    if (idx !== -1) backHandlers.splice(idx, 1);
    const currentWa = getActiveWebApp();
    if (currentWa) syncBackButton(currentWa);
  };
}

/** Triggers native Telegram haptic feedback inside TMA; no-ops safely elsewhere. */
export function haptic(kind: 'pick' | 'tap' | 'error' | 'success'): void {
  const wa = getActiveWebApp();
  if (!wa?.HapticFeedback) return;
  tryCall(() => {
    switch (kind) {
      case 'pick':
        wa.HapticFeedback.selectionChanged?.();
        break;
      case 'tap':
        wa.HapticFeedback.impactOccurred?.('light');
        break;
      case 'error':
        wa.HapticFeedback.notificationOccurred?.('error');
        break;
      case 'success':
        wa.HapticFeedback.notificationOccurred?.('success');
        break;
    }
  });
}

function truncateConfirmMessage(msg: string): string {
  return msg.length > CONFIRM_MAX_LENGTH ? `${msg.slice(0, CONFIRM_MAX_LENGTH - 3)}...` : msg;
}

function fallbackConfirm(msg: string): boolean {
  if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
    return Boolean(window.confirm(msg));
  }
  return false;
}

/**
 * Shows a native Telegram confirmation dialog when Bot API >= 6.2, falling back to `window.confirm`
 * on older clients, errors, or non-TMA browsers.
 */
export function confirmDialog(msg: string): Promise<boolean> {
  const safeMsg = truncateConfirmMessage(msg);
  const wa = getActiveWebApp();
  if (!wa || typeof wa.showConfirm !== 'function' || !isVersionAtLeast(wa, '6.2')) {
    return Promise.resolve(fallbackConfirm(safeMsg));
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      wa.showConfirm(safeMsg, (confirmed) => done(Boolean(confirmed)));
    } catch {
      done(fallbackConfirm(safeMsg));
    }
  });
}

function sanitizeHttpUrl(raw: string): URL | null {
  try {
    const origin = typeof location !== 'undefined' && location.origin ? location.origin : 'https://whereustand.app';
    const parsed = new URL(raw, origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed;
  } catch {
    return null;
  }
}

function isTelegramHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 't.me' || host.endsWith('.t.me') || host === 'telegram.me' || host.endsWith('.telegram.me');
}

/** Opens an external HTTP/HTTPS link using Telegram's native bridge in TMA or a safe new tab elsewhere. */
export function openExternalLink(url: string): void {
  const parsed = sanitizeHttpUrl(url);
  if (!parsed) return;
  const href = parsed.toString();
  const wa = getActiveWebApp();

  if (wa) {
    if (isTelegramHost(parsed.hostname) && typeof wa.openTelegramLink === 'function') {
      try {
        wa.openTelegramLink(href);
        return;
      } catch {
        // fall through to openLink / window.open
      }
    }
    if (typeof wa.openLink === 'function') {
      try {
        wa.openLink(href);
        return;
      } catch {
        // fall through to window.open
      }
    }
  }

  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(href, '_blank', 'noopener,noreferrer');
    return;
  }
  if (typeof document !== 'undefined' && document.body) {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  }
}

/** Opens Telegram's native share picker for `url` and optional `text`; returns false if unavailable. */
export function openTelegramShare(url: string, text?: string): boolean {
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}${text ? `&text=${encodeURIComponent(text)}` : ''}`;
  const wa = getActiveWebApp();
  if (wa) {
    if (typeof wa.openTelegramLink === 'function') {
      try {
        wa.openTelegramLink(shareUrl);
        return true;
      } catch {
        // fall through
      }
    }
    if (typeof wa.openLink === 'function') {
      try {
        wa.openLink(shareUrl);
        return true;
      } catch {
        // fall through
      }
    }
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    return Boolean(window.open(shareUrl, '_blank', 'noopener,noreferrer'));
  }
  return false;
}

/** True on phone/tablet form factors (checking Telegram platform first, then user agent). */
export function isMobileDevice(): boolean {
  const platform = getRuntime().telegram?.platform?.toLowerCase();
  if (platform) {
    if (platform === 'ios' || platform === 'android' || platform === 'android_x') return true;
    if (platform === 'tdesktop' || platform === 'macos' || platform === 'web' || platform === 'weba' || platform === 'webk') {
      return false;
    }
  }
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent ?? '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Prompts Telegram's native Bot API 6.9+ write-access sheet once per user so the bot can send DMs. */
export function requestTelegramWriteAccess(): Promise<boolean | null> {
  const rt = getRuntime();
  if (!rt.isTma) return Promise.resolve(null);
  const wa = getActiveWebApp();
  if (!wa || typeof wa.requestWriteAccess !== 'function' || !isVersionAtLeast(wa, '6.9')) {
    return Promise.resolve(null);
  }
  const key = `stance_tg_write_asked:${rt.telegram?.tgUserId ?? 'anon'}`;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1') {
      return Promise.resolve(null);
    }
  } catch {
    // ignore storage errors
  }

  return new Promise<boolean | null>((resolve) => {
    let settled = false;
    const finish = (granted: boolean | null) => {
      if (settled) return;
      settled = true;
      resolve(granted);
    };
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, '1');
    } catch {
      // ignore storage errors
    }
    try {
      wa.requestWriteAccess!((granted) => finish(Boolean(granted)));
    } catch {
      finish(null);
    }
  });
}

/** Queries Bot API 8.0 home-screen shortcut status inside TMA, resolving safely on older clients. */
export function checkHomeScreenStatus(): Promise<TelegramHomeScreenStatus> {
  const wa = getActiveWebApp();
  if (!wa || typeof wa.checkHomeScreenStatus !== 'function' || !isVersionAtLeast(wa, '8.0')) {
    return Promise.resolve('unsupported');
  }
  return new Promise<TelegramHomeScreenStatus>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const done = (status: TelegramHomeScreenStatus) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      resolve(status);
    };
    timer = setTimeout(() => done('unknown'), HOMESCREEN_CHECK_TIMEOUT_MS);
    try {
      wa.checkHomeScreenStatus!((status) => done(status ?? 'unknown'));
    } catch {
      done('unsupported');
    }
  });
}

/** Prompts Telegram's native Bot API 8.0 Add to Home Screen sheet inside TMA. */
export function addToHomeScreen(): boolean {
  const wa = getActiveWebApp();
  if (!wa || typeof wa.addToHomeScreen !== 'function' || !isVersionAtLeast(wa, '8.0')) {
    return false;
  }
  try {
    wa.addToHomeScreen();
    return true;
  } catch {
    return false;
  }
}

/** React hook tracking Bot API 8.0 home-screen shortcut availability and completion events. */
export function useHomeScreenShortcut() {
  const [status, setStatus] = useState<TelegramHomeScreenStatus>('unsupported');

  useEffect(() => {
    if (!getRuntime().isTma) {
      setStatus('unsupported');
      return;
    }
    let active = true;

    const refresh = () => {
      void checkHomeScreenStatus().then((next) => {
        if (active) setStatus(next);
      });
    };

    const onAdded = () => {
      if (active) setStatus('added');
    };

    const bindAddedEvent = () => {
      const wa = getActiveWebApp();
      tryCall(() => wa?.onEvent?.('homeScreenAdded', onAdded));
    };

    refresh();
    bindAddedEvent();

    const onBridge = () => {
      refresh();
      bindAddedEvent();
    };
    bridgeListeners.add(onBridge);

    return () => {
      active = false;
      bridgeListeners.delete(onBridge);
      const wa = getActiveWebApp();
      tryCall(() => wa?.offEvent?.('homeScreenAdded', onAdded));
    };
  }, []);

  const add = useCallback(() => {
    const ok = addToHomeScreen();
    if (ok) {
      void checkHomeScreenStatus().then((next) => {
        if (next === 'added') setStatus('added');
      });
    }
    return ok;
  }, []);

  return {
    status,
    ready: status === 'missed',
    added: status === 'added',
    add,
  };
}

/** Resets Telegram bridge singleton state for isolated unit tests. */
export function resetTelegramBridgeForTests(): void {
  if (hydratedWa) {
    tryCall(() => hydratedWa!.offEvent?.('viewportChanged', onViewportOrSafeAreaChange));
    tryCall(() => hydratedWa!.offEvent?.('safeAreaChanged', onViewportOrSafeAreaChange));
    tryCall(() => hydratedWa!.offEvent?.('contentSafeAreaChanged', onViewportOrSafeAreaChange));
  }
  if (boundBackWa?.BackButton) {
    tryCall(() => boundBackWa!.BackButton.offClick(dispatchBackButton));
  }
  desiredChromeColor = DEFAULT_CHROME_COLOR;
  desiredVerticalSwipes = true;
  backHandlers.length = 0;
  hydratedWa = null;
  boundBackWa = null;
  bridgePromise = null;
  bridgeListeners.clear();
}
