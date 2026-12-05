export type RuntimeSurface = 'browser' | 'tg-inapp' | 'tma' | 'standalone';

export interface TelegramLaunchContext {
  initData: string | null;
  startParam: string | null;
  platform: string | null;
  version: string | null;
  /** Untrusted client storage-isolation hint parsed from initData user JSON only. */
  tgUserId: string | null;
  tgFirstName: string | null;
  tgUsername: string | null;
}

export interface AppRuntime {
  surface: RuntimeSurface;
  isTma: boolean;
  isStandalone: boolean;
  isTgInApp: boolean;
  isBrowser: boolean;
  telegram: TelegramLaunchContext | null;
  authNamespace: string | undefined;
  lastOwnerKey: string;
  guestOwnerKey: string;
}

interface PersistedTmaContext {
  initData: string | null;
  platform: string | null;
  version: string | null;
  tgUserId: string | null;
  tgFirstName: string | null;
  tgUsername: string | null;
}

const TMA_SESSION_KEY = 'stance_tma_ctx';

const START_PARAM_SHORT_RE = /^v_([A-Za-z0-9]{9})$/;
const START_PARAM_INVITE_RE = /^i_([a-z0-9_]{3,24})$/;
const START_PARAM_DECK_RE = /^d_([a-z0-9-]{1,40}|Q\d{3}|C[0-9A-Z]{4,32})$/;
const START_PARAM_LINK_RE = /^link_([0-9a-f]{64})$/;
const STARTAPP_VALUE_RE = /^[A-Za-z0-9_-]{1,512}$/;

const PATH_SHORT_RE = /^\/v\/([A-Za-z0-9]{9})$/;
const PATH_INVITE_RE = /^\/i\/([a-z0-9_]{3,24})$/;
const PATH_DECK_RE = /^\/play\/([a-z0-9-]{1,40}|Q\d{3}|C[0-9A-Z]{4,32})$/;
const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

let cachedRuntime: AppRuntime | null = null;
let startParamConsumed = false;

function readSessionStorage(key: string): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSessionStorage(key: string, value: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(key, value);
  } catch {
    // storage can be blocked in private webviews
  }
}

function parseSearchParams(raw: string): URLSearchParams {
  const cleaned = raw.startsWith('?') || raw.startsWith('#') ? raw.slice(1) : raw;
  const queryStart = cleaned.startsWith('/') && cleaned.includes('?') ? cleaned.slice(cleaned.indexOf('?') + 1) : cleaned;
  return new URLSearchParams(queryStart);
}

function nonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractUserId(rawId: unknown): string | null {
  if (typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId > 0) return String(rawId);
  if (typeof rawId === 'string' && /^\d+$/.test(rawId)) return rawId;
  return null;
}

function parseInitDataUser(initData: string | null): {
  tgUserId: string | null;
  tgFirstName: string | null;
  tgUsername: string | null;
  initStartParam: string | null;
} {
  if (!initData) {
    return { tgUserId: null, tgFirstName: null, tgUsername: null, initStartParam: null };
  }
  try {
    const params = new URLSearchParams(initData);
    const initStartParam = nonEmpty(params.get('start_param'));
    const userRaw = params.get('user');
    if (!userRaw) {
      return { tgUserId: null, tgFirstName: null, tgUsername: null, initStartParam };
    }
    const parsed = JSON.parse(userRaw) as { id?: unknown; first_name?: unknown; username?: unknown } | null;
    if (!parsed || typeof parsed !== 'object') {
      return { tgUserId: null, tgFirstName: null, tgUsername: null, initStartParam };
    }
    return {
      tgUserId: extractUserId(parsed.id),
      tgFirstName: typeof parsed.first_name === 'string' && parsed.first_name ? parsed.first_name : null,
      tgUsername: typeof parsed.username === 'string' && parsed.username ? parsed.username : null,
      initStartParam,
    };
  } catch {
    return { tgUserId: null, tgFirstName: null, tgUsername: null, initStartParam: null };
  }
}

function readPersistedTmaContext(): PersistedTmaContext | null {
  const raw = readSessionStorage(TMA_SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedTmaContext> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      initData: typeof parsed.initData === 'string' ? parsed.initData : null,
      platform: typeof parsed.platform === 'string' ? parsed.platform : null,
      version: typeof parsed.version === 'string' ? parsed.version : null,
      tgUserId: extractUserId(parsed.tgUserId),
      tgFirstName: typeof parsed.tgFirstName === 'string' ? parsed.tgFirstName : null,
      tgUsername: typeof parsed.tgUsername === 'string' ? parsed.tgUsername : null,
    };
  } catch {
    return null;
  }
}

function persistTmaContext(ctx: TelegramLaunchContext): void {
  const payload: PersistedTmaContext = {
    initData: ctx.initData,
    platform: ctx.platform,
    version: ctx.version,
    tgUserId: ctx.tgUserId,
    tgFirstName: ctx.tgFirstName,
    tgUsername: ctx.tgUsername,
  };
  writeSessionStorage(TMA_SESSION_KEY, JSON.stringify(payload));
}

function detectStandalone(win: Window | undefined): boolean {
  if (!win) return false;
  const mediaMatch = Boolean(win.matchMedia?.('(display-mode: standalone)')?.matches);
  const navStandalone = typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return mediaMatch || navStandalone;
}

function isTelegramReferrer(referrer: string): boolean {
  if (!referrer) return false;
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    return host === 't.me' || host.endsWith('.t.me');
  } catch {
    return false;
  }
}

function buildRuntimeState(
  surface: RuntimeSurface,
  telegram: TelegramLaunchContext | null
): AppRuntime {
  const isTma = surface === 'tma';
  const tgUserId = isTma ? telegram?.tgUserId ?? null : null;
  return {
    surface,
    isTma,
    isStandalone: surface === 'standalone',
    isTgInApp: surface === 'tg-inapp',
    isBrowser: surface === 'browser',
    telegram: isTma ? telegram : null,
    authNamespace: isTma ? (tgUserId ? `tma:${tgUserId}` : 'tma:anon') : undefined,
    lastOwnerKey: isTma ? (tgUserId ? `lastOwner:tg:${tgUserId}` : 'lastOwner:tg:anon') : 'lastOwner',
    guestOwnerKey: isTma ? (tgUserId ? `guest:tg:${tgUserId}` : 'guest:tg:anon') : 'guest',
  };
}

/**
 * Classifies the active execution surface synchronously before React mounts and updates
 * `document.documentElement.dataset.surface` so styles and storage namespaces are stable.
 */
export function bootRuntime(): AppRuntime {
  const win = typeof window !== 'undefined' ? window : undefined;
  const hashRaw = typeof location !== 'undefined' && typeof location.hash === 'string' ? location.hash : '';
  const searchRaw = typeof location !== 'undefined' && typeof location.search === 'string' ? location.search : '';
  const hashParams = parseSearchParams(hashRaw);
  const searchParams = parseSearchParams(searchRaw);

  const readParam = (key: string) => nonEmpty(hashParams.get(key)) ?? nonEmpty(searchParams.get(key));
  const urlData = readParam('tgWebAppData');
  const urlStartParam = readParam('tgWebAppStartParam');
  const urlPlatform = readParam('tgWebAppPlatform');
  const urlVersion = readParam('tgWebAppVersion');
  const hasUrlSignal = Boolean(urlData || urlStartParam || urlPlatform || urlVersion);

  const wa = win?.Telegram?.WebApp;
  const waInitData = nonEmpty(wa?.initData);
  const hasWebviewProxy = Boolean(win?.TelegramWebviewProxy);

  let isTma = false;
  let telegram: TelegramLaunchContext | null = null;

  if (hasUrlSignal) {
    isTma = true;
    // Fresh URL launch params override any stale sessionStorage context from an earlier launch.
    const initData = urlData ?? waInitData ?? null;
    const parsedUser = parseInitDataUser(initData);
    const fallbackUser = !urlData && wa?.initDataUnsafe?.user ? wa.initDataUnsafe.user : undefined;
    telegram = {
      initData,
      startParam: urlStartParam ?? parsedUser.initStartParam ?? (!urlData ? nonEmpty(wa?.initDataUnsafe?.start_param) : null) ?? null,
      platform: urlPlatform ?? nonEmpty(wa?.platform) ?? null,
      version: urlVersion ?? nonEmpty(wa?.version) ?? null,
      tgUserId: parsedUser.tgUserId ?? extractUserId(fallbackUser?.id),
      tgFirstName: parsedUser.tgFirstName ?? nonEmpty(fallbackUser?.first_name),
      tgUsername: parsedUser.tgUsername ?? nonEmpty(fallbackUser?.username),
    };
    persistTmaContext(telegram);
  } else if (waInitData) {
    isTma = true;
    const parsedUser = parseInitDataUser(waInitData);
    const unsafeUser = wa?.initDataUnsafe?.user;
    telegram = {
      initData: waInitData,
      startParam: nonEmpty(wa?.initDataUnsafe?.start_param) ?? parsedUser.initStartParam ?? null,
      platform: nonEmpty(wa?.platform) ?? null,
      version: nonEmpty(wa?.version) ?? null,
      tgUserId: parsedUser.tgUserId ?? extractUserId(unsafeUser?.id),
      tgFirstName: parsedUser.tgFirstName ?? nonEmpty(unsafeUser?.first_name),
      tgUsername: parsedUser.tgUsername ?? nonEmpty(unsafeUser?.username),
    };
    persistTmaContext(telegram);
  } else {
    const restored = readPersistedTmaContext();
    if (restored) {
      isTma = true;
      telegram = {
        initData: restored.initData,
        // Never replay an old startParam on in-session reloads after Router strips the hash.
        startParam: null,
        platform: restored.platform ?? nonEmpty(wa?.platform) ?? null,
        version: restored.version ?? nonEmpty(wa?.version) ?? null,
        tgUserId: restored.tgUserId,
        tgFirstName: restored.tgFirstName,
        tgUsername: restored.tgUsername,
      };
    } else if (hasWebviewProxy) {
      isTma = true;
      const unsafeUser = wa?.initDataUnsafe?.user;
      telegram = {
        initData: null,
        startParam: nonEmpty(wa?.initDataUnsafe?.start_param) ?? null,
        platform: nonEmpty(wa?.platform) ?? null,
        version: nonEmpty(wa?.version) ?? null,
        tgUserId: extractUserId(unsafeUser?.id),
        tgFirstName: nonEmpty(unsafeUser?.first_name),
        tgUsername: nonEmpty(unsafeUser?.username),
      };
      persistTmaContext(telegram);
    }
  }

  const standalone = detectStandalone(win);
  const ua = typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
  const referrer = typeof document !== 'undefined' && typeof document.referrer === 'string' ? document.referrer : '';
  const tgInApp = /Telegram/i.test(ua) || isTelegramReferrer(referrer);

  const surface: RuntimeSurface = isTma ? 'tma' : standalone ? 'standalone' : tgInApp ? 'tg-inapp' : 'browser';
  const runtime = buildRuntimeState(surface, telegram);

  cachedRuntime = runtime;
  startParamConsumed = false;

  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    document.documentElement.dataset.surface = runtime.surface;
  }

  return runtime;
}

/** Returns the cached runtime state, booting lazily if `bootRuntime()` has not run yet. */
export function getRuntime(): AppRuntime {
  if (cachedRuntime) return cachedRuntime;
  if (typeof window === 'undefined') {
    return buildRuntimeState('browser', null);
  }
  return bootRuntime();
}

/** Clears cached runtime state for isolated test cases. */
export function resetRuntimeForTests(): void {
  cachedRuntime = null;
  startParamConsumed = false;
}

/** Reads the launch `startapp` parameter once per launch and marks it consumed in memory. */
export function consumeStartParam(): string | null {
  const rt = getRuntime();
  if (startParamConsumed) return null;
  startParamConsumed = true;
  return nonEmpty(rt.telegram?.startParam);
}

/** Maps a validated Telegram `startapp` parameter to an internal app path, or null if invalid. */
export function startParamToPath(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw) return null;
  const shortMatch = START_PARAM_SHORT_RE.exec(raw);
  if (shortMatch) return `/v/${shortMatch[1]}`;

  const inviteMatch = START_PARAM_INVITE_RE.exec(raw);
  if (inviteMatch) return `/i/${inviteMatch[1]}`;

  const deckMatch = START_PARAM_DECK_RE.exec(raw);
  if (deckMatch) return `/play/${deckMatch[1]}`;

  const linkMatch = START_PARAM_LINK_RE.exec(raw);
  if (linkMatch) return `/connect/${linkMatch[1]}`;

  return null;
}

/** Maps an allowlisted internal route back to a Telegram `startapp` parameter, or null otherwise. */
export function nextPathToStartParam(nextPath: string | null | undefined): string | null {
  if (typeof nextPath !== 'string' || !nextPath.startsWith('/') || nextPath.startsWith('//')) return null;
  let parsed: URL;
  try {
    parsed = new URL(nextPath, 'https://stance.local');
  } catch {
    return null;
  }
  if (parsed.origin !== 'https://stance.local') return null;

  const shortMatch = PATH_SHORT_RE.exec(parsed.pathname);
  if (shortMatch) return `v_${shortMatch[1]}`;

  const inviteMatch = PATH_INVITE_RE.exec(parsed.pathname);
  if (inviteMatch) return `i_${inviteMatch[1]}`;

  if (parsed.pathname === '/friends') {
    const addHandle = parsed.searchParams.get('add');
    if (addHandle && HANDLE_RE.test(addHandle)) return `i_${addHandle}`;
    return null;
  }

  const deckMatch = PATH_DECK_RE.exec(parsed.pathname);
  if (deckMatch) return `d_${deckMatch[1]}`;

  return null;
}

function readBotConfig(): { bot: string; shortName: string | null } | null {
  const env = import.meta.env as Record<string, string | undefined> | undefined;
  const rawBot = (env?.VITE_TG_BOT_USERNAME ?? '').trim().replace(/^@+/, '');
  if (!/^[A-Za-z0-9_]{3,64}$/.test(rawBot)) return null;
  const rawShort = (env?.VITE_TG_APP_SHORT_NAME ?? '').trim();
  const shortName = /^[A-Za-z0-9_-]{1,64}$/.test(rawShort) ? rawShort : null;
  return { bot: rawBot, shortName };
}

/** The bot's username (no @), or null when it is not configured. */
export function telegramBotUsername(): string | null {
  return readBotConfig()?.bot ?? null;
}

/** True when `VITE_TG_BOT_USERNAME` is configured for Mini App deep links. */
export function hasTelegramBotConfig(): boolean {
  return readBotConfig() !== null;
}

/** Builds a Telegram Mini App URL with an optional `startapp` payload, or null if unconfigured. */
export function buildTelegramMiniAppUrl(startParam?: string | null): string | null {
  const cfg = readBotConfig();
  if (!cfg) return null;
  const base = cfg.shortName ? `https://t.me/${cfg.bot}/${cfg.shortName}` : `https://t.me/${cfg.bot}`;
  const cleanParam = nonEmpty(startParam);
  if (cleanParam && STARTAPP_VALUE_RE.test(cleanParam)) {
    return `${base}?startapp=${encodeURIComponent(cleanParam)}`;
  }
  return cfg.shortName ? base : `${base}?startapp`;
}

/** Returns a surface- and Telegram-account-isolated key for signed-out prompt suppression. */
export function getSignedOutSuppressionKey(rt: AppRuntime): string {
  return rt.authNamespace ? `stance_signed_out:${rt.authNamespace}` : 'stance_signed_out';
}
