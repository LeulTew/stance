import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { resolveInstallMode } from '../src/lib/install';
import {
  bootRuntime,
  buildTelegramMiniAppUrl,
  consumeStartParam,
  getRuntime,
  getSignedOutSuppressionKey,
  hasTelegramBotConfig,
  nextPathToStartParam,
  resetRuntimeForTests,
  startParamToPath,
} from '../src/lib/runtime';
import { copyTextSafe, extractShareTarget, rememberReturn, shareLink, takeReturnPath } from '../src/lib/share';
import {
  confirmDialog,
  haptic,
  initTelegramBridge,
  openExternalLink,
  registerTelegramBackButton,
  requestTelegramWriteAccess,
  resetChromeColor,
  resetTelegramBridgeForTests,
  setChromeColor,
  setVerticalSwipesEnabled,
} from '../src/lib/telegram';
import type { TelegramWebApp } from '../src/types/telegram';

interface EnvSetup {
  hash?: string;
  search?: string;
  pathname?: string;
  origin?: string;
  userAgent?: string;
  referrer?: string;
  standaloneMedia?: boolean;
  navigatorStandalone?: boolean;
  telegramWebApp?: Partial<TelegramWebApp>;
  telegramWebviewProxy?: boolean;
  confirmResult?: boolean;
  clipboardWrite?: (text: string) => Promise<void>;
  execCommandResult?: boolean;
}

function createStorageMock(map: Map<string, string>) {
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

let sessionMap: Map<string, string>;
let localMap: Map<string, string>;
let appendedScripts: Array<Record<string, unknown>>;
let cssVars: Map<string, string>;
let dataset: Record<string, string>;

function setupEnv(opts: EnvSetup = {}) {
  appendedScripts = [];
  cssVars = new Map();
  dataset = {};

  const win: Record<string, unknown> = {
    matchMedia: (query: string) => ({
      matches: query === '(display-mode: standalone)' ? Boolean(opts.standaloneMedia) : false,
      media: query,
    }),
    confirm: vi.fn(() => opts.confirmResult ?? true),
    open: vi.fn(() => ({})),
  };

  if (opts.telegramWebApp) {
    win.Telegram = { WebApp: opts.telegramWebApp };
  }
  if (opts.telegramWebviewProxy) {
    win.TelegramWebviewProxy = { postEvent: vi.fn() };
  }

  const nav: Record<string, unknown> = {
    userAgent: opts.userAgent ?? 'Mozilla/5.0 (Linux; Android 14)',
    platform: 'Linux',
    maxTouchPoints: 0,
    standalone: opts.navigatorStandalone,
  };
  if (opts.clipboardWrite) {
    nav.clipboard = { writeText: opts.clipboardWrite };
  }

  const head = {
    appendChild: vi.fn((node: Record<string, unknown>) => {
      appendedScripts.push(node);
      return node;
    }),
  };
  const body = {
    appendChild: vi.fn(),
    removeChild: vi.fn(),
  };

  const doc = {
    referrer: opts.referrer ?? '',
    head,
    body,
    documentElement: {
      dataset,
      style: {
        setProperty: (k: string, v: string) => cssVars.set(k, v),
      },
    },
    createElement: vi.fn((tag: string) => {
      if (tag === 'script') {
        return { src: '', async: false, dataset: {}, onload: null, onerror: null };
      }
      if (tag === 'textarea') {
        const el: Record<string, unknown> = {
          value: '',
          style: {},
          parentNode: body,
          setAttribute: vi.fn(),
          focus: vi.fn(),
          select: vi.fn(),
          setSelectionRange: vi.fn(),
        };
        return el;
      }
      return { style: {}, click: vi.fn() };
    }),
    execCommand: vi.fn(() => opts.execCommandResult ?? true),
  };

  vi.stubGlobal('window', win);
  vi.stubGlobal('navigator', nav);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', {
    origin: opts.origin ?? 'https://whereustand.app',
    pathname: opts.pathname ?? '/',
    search: opts.search ?? '',
    hash: opts.hash ?? '',
  });
  vi.stubGlobal('sessionStorage', createStorageMock(sessionMap));
  vi.stubGlobal('localStorage', createStorageMock(localMap));

  return { win, doc, nav };
}

function encodeTgInitData(user: { id: number; first_name: string; username?: string }, extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({
    user: JSON.stringify(user),
    auth_date: '1700000000',
    hash: 'deadbeef',
    ...extra,
  });
  return params.toString();
}

beforeEach(() => {
  sessionMap = new Map();
  localMap = new Map();
  resetTelegramBridgeForTests();
  resetRuntimeForTests();
});

afterEach(() => {
  resetTelegramBridgeForTests();
  resetRuntimeForTests();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('4-surface runtime detection', () => {
  it('classifies default browser and preserves authNamespace === undefined', () => {
    setupEnv();
    const rt = bootRuntime();
    expect(rt.surface).toBe('browser');
    expect(rt.isBrowser).toBe(true);
    expect(rt.isTma).toBe(false);
    expect(rt.isStandalone).toBe(false);
    expect(rt.isTgInApp).toBe(false);
    expect(rt.authNamespace).toBeUndefined();
    expect(rt.lastOwnerKey).toBe('lastOwner');
    expect(rt.guestOwnerKey).toBe('guest');
    expect(getSignedOutSuppressionKey(rt)).toBe('stance_signed_out');
    expect(dataset.surface).toBe('browser');
  });

  it('classifies standalone PWA via display-mode or navigator.standalone', () => {
    setupEnv({ standaloneMedia: true });
    const rt1 = bootRuntime();
    expect(rt1.surface).toBe('standalone');
    expect(rt1.isStandalone).toBe(true);
    expect(rt1.authNamespace).toBeUndefined();
    expect(dataset.surface).toBe('standalone');

    resetRuntimeForTests();
    setupEnv({ navigatorStandalone: true });
    const rt2 = bootRuntime();
    expect(rt2.surface).toBe('standalone');
    expect(rt2.authNamespace).toBeUndefined();
  });

  it('classifies Telegram in-app browser via UA or t.me referrer only', () => {
    setupEnv({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Telegram/11.0' });
    const rtUa = bootRuntime();
    expect(rtUa.surface).toBe('tg-inapp');
    expect(rtUa.isTgInApp).toBe(true);
    expect(rtUa.authNamespace).toBeUndefined();

    resetRuntimeForTests();
    setupEnv({ referrer: 'https://t.me/stancebot' });
    const rtRef = bootRuntime();
    expect(rtRef.surface).toBe('tg-inapp');
    expect(rtRef.authNamespace).toBeUndefined();

    resetRuntimeForTests();
    setupEnv({ referrer: 'https://not-t.me/foo' });
    expect(bootRuntime().surface).toBe('browser');
  });

  it('classifies TMA from URL hash, query param, WebApp.initData, or TelegramWebviewProxy', () => {
    setupEnv({ hash: '#tgWebAppPlatform=ios&tgWebAppVersion=8.0', standaloneMedia: true, userAgent: 'Telegram' });
    expect(bootRuntime().surface).toBe('tma');

    resetRuntimeForTests();
    sessionMap.clear();
    setupEnv({ search: '?tgWebAppStartParam=v_AbCdEf123' });
    expect(bootRuntime().surface).toBe('tma');

    resetRuntimeForTests();
    sessionMap.clear();
    setupEnv({ telegramWebApp: { initData: 'auth_date=1&hash=abc', version: '8.0', platform: 'tdesktop' } });
    expect(bootRuntime().surface).toBe('tma');

    resetRuntimeForTests();
    sessionMap.clear();
    setupEnv({ telegramWebviewProxy: true });
    expect(bootRuntime().surface).toBe('tma');
  });
});

describe('initData extraction, sessionStorage reload persistence, and namespace isolation', () => {
  it('extracts user hints, persists TMA context across hash-stripped reloads, and lets fresh URL hash override', () => {
    const initA = encodeTgInitData({ id: 987654, first_name: 'Leul', username: 'leul_t' });
    const hashA = `#${new URLSearchParams({
      tgWebAppData: initA,
      tgWebAppVersion: '8.0',
      tgWebAppPlatform: 'ios',
      tgWebAppStartParam: 'v_AbCdEf123',
    }).toString()}`;

    setupEnv({ hash: hashA });
    const rt1 = bootRuntime();
    expect(rt1.surface).toBe('tma');
    expect(rt1.telegram?.tgUserId).toBe('987654');
    expect(rt1.telegram?.tgFirstName).toBe('Leul');
    expect(rt1.telegram?.tgUsername).toBe('leul_t');
    expect(rt1.telegram?.platform).toBe('ios');
    expect(rt1.telegram?.version).toBe('8.0');
    expect(rt1.authNamespace).toBe('tma:987654');
    expect(rt1.lastOwnerKey).toBe('lastOwner:tg:987654');
    expect(rt1.guestOwnerKey).toBe('guest:tg:987654');
    expect(consumeStartParam()).toBe('v_AbCdEf123');
    expect(consumeStartParam()).toBeNull();

    // Simulate Router stripping hash + in-session reload.
    resetRuntimeForTests();
    setupEnv({ hash: '', pathname: '/v/AbCdEf123' });
    const rtReload = bootRuntime();
    expect(rtReload.surface).toBe('tma');
    expect(rtReload.telegram?.tgUserId).toBe('987654');
    expect(rtReload.authNamespace).toBe('tma:987654');
    expect(consumeStartParam()).toBeNull();

    // Fresh URL hash for a switched Telegram account must override sessionStorage.
    const initB = encodeTgInitData({ id: 222333, first_name: 'Sam', username: 'sam_b' });
    const hashB = `#${new URLSearchParams({
      tgWebAppData: initB,
      tgWebAppVersion: '8.1',
      tgWebAppPlatform: 'android',
      tgWebAppStartParam: 'i_sam_b',
    }).toString()}`;

    resetRuntimeForTests();
    setupEnv({ hash: hashB });
    const rtSwitch = bootRuntime();
    expect(rtSwitch.telegram?.tgUserId).toBe('222333');
    expect(rtSwitch.authNamespace).toBe('tma:222333');
    expect(rtSwitch.lastOwnerKey).toBe('lastOwner:tg:222333');
    expect(rtSwitch.guestOwnerKey).toBe('guest:tg:222333');
    expect(getSignedOutSuppressionKey(rtSwitch)).not.toBe(getSignedOutSuppressionKey(rt1));
    expect(consumeStartParam()).toBe('i_sam_b');
  });

  it('uses anonymous TMA namespace when initData lacks a user id', () => {
    setupEnv({ hash: '#tgWebAppPlatform=weba&tgWebAppVersion=7.10' });
    const rt = bootRuntime();
    expect(rt.surface).toBe('tma');
    expect(rt.authNamespace).toBe('tma:anon');
    expect(rt.lastOwnerKey).toBe('lastOwner:tg:anon');
    expect(rt.guestOwnerKey).toBe('guest:tg:anon');
  });
});

describe('startapp validation and Telegram Mini App URL builder', () => {
  it('validates startParam formats strictly', () => {
    expect(startParamToPath('v_AbCd12345')).toBe('/v/AbCd12345');
    expect(startParamToPath('i_leul_99')).toBe('/i/leul_99');
    expect(startParamToPath('d_quick-15')).toBe('/play/quick-15');
    expect(startParamToPath('d_Q001')).toBe('/play/Q001');
    expect(startParamToPath('d_C1234ABCD')).toBe('/play/C1234ABCD');

    expect(startParamToPath(null)).toBeNull();
    expect(startParamToPath('')).toBeNull();
    expect(startParamToPath('v_short')).toBeNull();
    expect(startParamToPath('v_1234567890')).toBeNull();
    expect(startParamToPath('i_ab')).toBeNull();
    expect(startParamToPath('i_UPPER')).toBeNull();
    expect(startParamToPath('d_bad/path')).toBeNull();
    expect(startParamToPath('../etc')).toBeNull();
    expect(startParamToPath('v_AbCd12345/extra')).toBeNull();
  });

  it('maps allowlisted next paths back to startParam and rejects /verdict and invalid paths', () => {
    expect(nextPathToStartParam('/v/AbCd12345')).toBe('v_AbCd12345');
    expect(nextPathToStartParam('/i/leul_99')).toBe('i_leul_99');
    expect(nextPathToStartParam('/friends?add=leul_99')).toBe('i_leul_99');
    expect(nextPathToStartParam('/play/quick-15')).toBe('d_quick-15');
    expect(nextPathToStartParam('/play/Q001')).toBe('d_Q001');
    expect(nextPathToStartParam('/play/C1234ABCD')).toBe('d_C1234ABCD');

    expect(nextPathToStartParam('/verdict/compressed')).toBeNull();
    expect(nextPathToStartParam('/friends')).toBeNull();
    expect(nextPathToStartParam('/friends?add=BAD!')).toBeNull();
    expect(nextPathToStartParam('/me')).toBeNull();
    expect(nextPathToStartParam('//evil.com/v/AbCd12345')).toBeNull();
    expect(nextPathToStartParam('https://evil.com/v/AbCd12345')).toBeNull();
  });

  it('builds Telegram Mini App URLs only when VITE_TG_BOT_USERNAME is set', () => {
    vi.stubEnv('VITE_TG_BOT_USERNAME', '');
    vi.stubEnv('VITE_TG_APP_SHORT_NAME', '');
    expect(hasTelegramBotConfig()).toBe(false);
    expect(buildTelegramMiniAppUrl('v_AbCd12345')).toBeNull();

    vi.stubEnv('VITE_TG_BOT_USERNAME', 'stance_bot');
    expect(hasTelegramBotConfig()).toBe(true);
    expect(buildTelegramMiniAppUrl('v_AbCd12345')).toBe('https://t.me/stance_bot?startapp=v_AbCd12345');
    expect(buildTelegramMiniAppUrl()).toBe('https://t.me/stance_bot?startapp');

    vi.stubEnv('VITE_TG_BOT_USERNAME', '@stance_bot');
    vi.stubEnv('VITE_TG_APP_SHORT_NAME', 'app');
    expect(buildTelegramMiniAppUrl('i_leul_99')).toBe('https://t.me/stance_bot/app?startapp=i_leul_99');
    expect(buildTelegramMiniAppUrl()).toBe('https://t.me/stance_bot/app');
  });
});

describe('share helpers and TMA return suppression', () => {
  it('extracts share targets only for same-origin /v/ and /i/ routes', () => {
    setupEnv({ origin: 'https://whereustand.app' });
    expect(extractShareTarget('https://whereustand.app/v/AbCd12345')).toBe('v_AbCd12345');
    expect(extractShareTarget('https://whereustand.app/i/alice_1')).toBe('i_alice_1');
    expect(extractShareTarget('/v/AbCd12345')).toBe('v_AbCd12345');
    expect(extractShareTarget('https://evil.example/v/AbCd12345')).toBeNull();
    expect(extractShareTarget('https://whereustand.app/verdict/abc')).toBeNull();
    expect(extractShareTarget('https://whereustand.app/play/quick-15')).toBeNull();
  });

  it('suppresses rememberReturn and takeReturnPath inside TMA', () => {
    setupEnv({ hash: '#tgWebAppPlatform=ios&tgWebAppVersion=8.0', pathname: '/v/AbCd12345' });
    bootRuntime();
    rememberReturn();
    expect(localMap.size).toBe(0);
    localMap.set('stance_return', JSON.stringify({ path: '/v/AbCd12345', at: Date.now() }));
    expect(takeReturnPath()).toBeNull();
  });

  it('upgrades /v/ link to TMA Mini App share URL inside TMA and falls back copyTextSafe to execCommand', async () => {
    vi.stubEnv('VITE_TG_BOT_USERNAME', 'stance_bot');
    vi.stubEnv('VITE_TG_APP_SHORT_NAME', 'play');
    const openTelegramLink = vi.fn();
    setupEnv({
      hash: '#tgWebAppPlatform=ios&tgWebAppVersion=8.0',
      telegramWebApp: { initData: 'auth_date=1&hash=abc', version: '8.0', platform: 'ios', openTelegramLink },
      execCommandResult: true,
    });
    bootRuntime();

    const result = await shareLink({ url: 'https://whereustand.app/v/AbCd12345', text: 'Pick ur side' });
    expect(result).toBe('shared');
    expect(openTelegramLink).toHaveBeenCalledWith(
      `https://t.me/share/url?url=${encodeURIComponent('https://t.me/stance_bot/play?startapp=v_AbCd12345')}&text=${encodeURIComponent('Pick ur side')}`
    );

    expect(await copyTextSafe('hello stance')).toBe(true);
  });
});

describe('telegram bridge, back stack, script loading, and confirmDialog fallback', () => {
  it('never injects Telegram SDK outside TMA and times out offline in TMA without throwing', async () => {
    setupEnv();
    bootRuntime();
    expect(await initTelegramBridge()).toBeNull();
    expect(appendedScripts).toHaveLength(0);

    vi.useFakeTimers();
    resetRuntimeForTests();
    setupEnv({ hash: '#tgWebAppPlatform=android&tgWebAppVersion=8.0' });
    bootRuntime();
    const pending = initTelegramBridge();
    expect(appendedScripts).toHaveLength(1);
    expect(appendedScripts[0].async).toBe(true);

    await vi.advanceTimersByTimeAsync(3000);
    expect(await pending).toBeNull();
  });

  it('replays desired state and maintains LIFO BackButton stack across bridge hydration', async () => {
    const events = new Map<string, Array<() => void>>();
    const backClicks: Array<() => void> = [];
    const wa: Partial<TelegramWebApp> = {
      initData: 'auth_date=1&hash=abc',
      version: '8.0',
      platform: 'ios',
      viewportStableHeight: 712,
      safeAreaInset: { top: 44, bottom: 34, left: 0, right: 0 },
      contentSafeAreaInset: { top: 56, bottom: 0, left: 0, right: 0 },
      ready: vi.fn(),
      expand: vi.fn(),
      isVersionAtLeast: (v: string) => Number.parseFloat(v) <= 8.0,
      setHeaderColor: vi.fn(),
      setBackgroundColor: vi.fn(),
      setBottomBarColor: vi.fn(),
      disableVerticalSwipes: vi.fn(),
      enableVerticalSwipes: vi.fn(),
      BackButton: {
        isVisible: false,
        show: vi.fn(),
        hide: vi.fn(),
        onClick: vi.fn((cb) => backClicks.push(cb)),
        offClick: vi.fn((cb) => {
          const i = backClicks.indexOf(cb);
          if (i >= 0) backClicks.splice(i, 1);
        }),
      },
      onEvent: vi.fn((name, cb) => {
        const list = events.get(name) ?? [];
        list.push(cb as () => void);
        events.set(name, list);
      }),
      offEvent: vi.fn(),
    };

    const { win } = setupEnv({ hash: '#tgWebAppPlatform=ios&tgWebAppVersion=8.0' });
    bootRuntime();

    // Register desired state before SDK loads.
    setChromeColor('#d6f84a');
    setVerticalSwipesEnabled(false);
    const calls: string[] = [];
    const unregFirst = registerTelegramBackButton(() => calls.push('first'));
    const unregSecond = registerTelegramBackButton(() => calls.push('second'));

    const loadPromise = initTelegramBridge();
    win.Telegram = { WebApp: wa };
    (appendedScripts[0].onload as () => void)();
    await loadPromise;

    expect(wa.ready).toHaveBeenCalledTimes(1);
    expect(wa.expand).toHaveBeenCalledTimes(1);
    expect(wa.setHeaderColor).toHaveBeenCalledWith('#d6f84a');
    expect(wa.setBackgroundColor).toHaveBeenCalledWith('#d6f84a');
    expect(wa.setBottomBarColor).toHaveBeenCalledWith('#d6f84a');
    expect(wa.disableVerticalSwipes).toHaveBeenCalledTimes(1);
    expect(cssVars.get('--tg-viewport-stable-height')).toBe('712px');
    expect(cssVars.get('--tg-safe-area-inset-top')).toBe('44px');
    expect(cssVars.get('--tg-content-safe-area-inset-top')).toBe('56px');
    expect(wa.BackButton?.show).toHaveBeenCalled();

    backClicks[0]?.();
    expect(calls).toEqual(['second']);
    unregSecond();
    backClicks[0]?.();
    expect(calls).toEqual(['second', 'first']);
    unregFirst();
    expect(wa.BackButton?.hide).toHaveBeenCalled();

    resetChromeColor();
    expect(wa.setHeaderColor).toHaveBeenLastCalledWith('#15120f');
  });

  it('confirmDialog uses Bot API >= 6.2 with 250-char limit and single-resolve guard, falling back to window.confirm', async () => {
    const showConfirm = vi.fn((_msg: string, cb?: (ok: boolean) => void) => {
      cb?.(true);
      cb?.(false);
    });
    setupEnv({
      hash: '#tgWebAppPlatform=ios&tgWebAppVersion=6.2',
      telegramWebApp: {
        initData: 'auth_date=1&hash=abc',
        version: '6.2',
        platform: 'ios',
        isVersionAtLeast: (v: string) => Number.parseFloat(v) <= 6.2,
        showConfirm,
      },
    });
    bootRuntime();

    const longMsg = 'a'.repeat(300);
    expect(await confirmDialog(longMsg)).toBe(true);
    expect(showConfirm.mock.calls[0]?.[0].length).toBeLessThanOrEqual(250);

    // Bot API < 6.2 falls back to window.confirm.
    resetRuntimeForTests();
    const { win } = setupEnv({
      hash: '#tgWebAppPlatform=ios&tgWebAppVersion=6.0',
      confirmResult: false,
      telegramWebApp: {
        initData: 'auth_date=1&hash=abc',
        version: '6.0',
        platform: 'ios',
        isVersionAtLeast: () => false,
        showConfirm: vi.fn(),
      },
    });
    bootRuntime();
    expect(await confirmDialog('Leave match?')).toBe(false);
    expect(win.confirm).toHaveBeenCalledWith('Leave match?');

    // Thrown showConfirm falls back to window.confirm.
    resetRuntimeForTests();
    const { win: win2 } = setupEnv({
      hash: '#tgWebAppPlatform=ios&tgWebAppVersion=7.0',
      confirmResult: true,
      telegramWebApp: {
        initData: 'auth_date=1&hash=abc',
        version: '7.0',
        platform: 'ios',
        isVersionAtLeast: () => true,
        showConfirm: () => {
          throw new Error('WebAppMethodUnsupported');
        },
      },
    });
    bootRuntime();
    expect(await confirmDialog('Leave match?')).toBe(true);
    expect(win2.confirm).toHaveBeenCalled();
  });
});

describe('4-surface install mode resolution', () => {
  it('suppresses browser/iOS prompts in tma and standalone while keeping ios-inapp for non-TG apps', () => {
    expect(
      resolveInstallMode({
        surface: 'standalone',
        installed: false,
        hasDeferredPrompt: true,
        ios: true,
        inAppBrowser: true,
        tgHomeReady: true,
        hasTgBotConfig: true,
      })
    ).toBeNull();

    expect(
      resolveInstallMode({
        surface: 'tma',
        installed: false,
        hasDeferredPrompt: true,
        ios: true,
        inAppBrowser: true,
        tgHomeReady: false,
        hasTgBotConfig: true,
      })
    ).toBe('tma');

    expect(
      resolveInstallMode({
        surface: 'tma',
        installed: false,
        hasDeferredPrompt: true,
        ios: true,
        inAppBrowser: true,
        tgHomeReady: true,
        hasTgBotConfig: true,
      })
    ).toBe('tma');

    expect(
      resolveInstallMode({
        surface: 'tg-inapp',
        installed: false,
        hasDeferredPrompt: false,
        ios: true,
        inAppBrowser: true,
        tgHomeReady: false,
        hasTgBotConfig: true,
      })
    ).toBe('tg-inapp');

    expect(
      resolveInstallMode({
        surface: 'browser',
        installed: false,
        hasDeferredPrompt: false,
        ios: true,
        inAppBrowser: true,
        tgHomeReady: false,
        hasTgBotConfig: true,
      })
    ).toBe('ios-inapp');
  });
});

describe('runtime caching, haptics, external links, and ErrorBoundary', () => {
  it('lazily boots and caches getRuntime() until resetRuntimeForTests()', () => {
    setupEnv({ userAgent: 'Mozilla/5.0 Telegram/11.0' });
    const rt = getRuntime();
    expect(rt.surface).toBe('tg-inapp');
    expect(getRuntime()).toBe(rt);

    resetRuntimeForTests();
    setupEnv();
    expect(getRuntime().surface).toBe('browser');
  });

  it('dispatches Telegram haptics and routes external links safely', () => {
    const selectionChanged = vi.fn();
    const impactOccurred = vi.fn();
    const notificationOccurred = vi.fn();
    const openLink = vi.fn();
    const openTelegramLink = vi.fn();

    setupEnv({
      hash: '#tgWebAppPlatform=ios&tgWebAppVersion=8.0',
      telegramWebApp: {
        initData: 'auth_date=1&hash=abc',
        version: '8.0',
        platform: 'ios',
        HapticFeedback: { selectionChanged, impactOccurred, notificationOccurred },
        openLink,
        openTelegramLink,
      },
    });
    bootRuntime();

    haptic('pick');
    haptic('tap');
    haptic('error');
    haptic('success');
    expect(selectionChanged).toHaveBeenCalledTimes(1);
    expect(impactOccurred).toHaveBeenCalledWith('light');
    expect(notificationOccurred).toHaveBeenCalledWith('error');
    expect(notificationOccurred).toHaveBeenCalledWith('success');

    openExternalLink('https://t.me/stance_bot');
    expect(openTelegramLink).toHaveBeenCalledWith('https://t.me/stance_bot');
    openExternalLink('https://example.com/docs');
    expect(openLink).toHaveBeenCalledWith('https://example.com/docs');
    openExternalLink('javascript:alert(1)');
    expect(openLink).toHaveBeenCalledTimes(1);
  });

  it('requests Telegram write access once per tgUserId on Bot API 6.9+ and no-ops safely elsewhere', async () => {
    const requestWriteAccess = vi.fn((cb?: (granted: boolean) => void) => cb?.(true));
    const initUser = encodeURIComponent(JSON.stringify({ id: 777001, first_name: 'Abel' }));
    setupEnv({
      hash: `#tgWebAppData=auth_date%3D1%26user%3D${initUser}%26hash%3Dabc&tgWebAppPlatform=ios&tgWebAppVersion=7.0`,
      telegramWebApp: {
        initData: `auth_date=1&user=${decodeURIComponent(initUser)}&hash=abc`,
        version: '7.0',
        platform: 'ios',
        requestWriteAccess,
      },
    });
    bootRuntime();

    expect(await requestTelegramWriteAccess()).toBe(true);
    expect(requestWriteAccess).toHaveBeenCalledTimes(1);
    // Subsequent calls for the same Telegram user do not re-prompt
    expect(await requestTelegramWriteAccess()).toBeNull();
    expect(requestWriteAccess).toHaveBeenCalledTimes(1);

    // Non-TMA surface returns null cleanly
    resetRuntimeForTests();
    setupEnv();
    expect(await requestTelegramWriteAccess()).toBeNull();
  });

  it('renders ErrorBoundary fallback in fight-night palette with Try again CTA', () => {
    const okMarkup = renderToStaticMarkup(createElement(ErrorBoundary, null, createElement('span', null, 'live')));
    expect(okMarkup).toBe('<span>live</span>');

    const boundary = new ErrorBoundary({ children: createElement('span', null, 'live') });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error('crash'));
    const fallbackMarkup = renderToStaticMarkup(boundary.render());
    expect(fallbackMarkup).toContain('#15120f');
    expect(fallbackMarkup).toContain('Try again');
    expect(fallbackMarkup).toContain('Ur picks are safe');
  });
});
