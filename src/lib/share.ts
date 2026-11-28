import { toast } from 'sonner';
import { buildTelegramMiniAppUrl, getRuntime, hasTelegramBotConfig } from './runtime';
import { openTelegramShare } from './telegram';

const RETURN_KEY = 'stance_return';
/** How long after a share a cold start still goes back to the page the player shared from. */
const RETURN_WINDOW_MS = 30 * 60 * 1000;
const SHORT_PATH_RE = /^\/v\/([A-Za-z0-9]{9})$/;
const INVITE_PATH_RE = /^\/i\/([a-z0-9_]{3,24})$/;

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Remembers the current page before handing off to another app. If the phone closes the
 * installed app while the player is in Telegram, it reopens here instead of on Home.
 */
export function rememberReturn() {
  if (getRuntime().isTma) return;
  try {
    localStorage.setItem(RETURN_KEY, JSON.stringify({ path: `${location.pathname}${location.search}`, at: Date.now() }));
  } catch {
    // storage blocked: the app just opens on Home
  }
}

/** The page to reopen after a share, if the app was closed meanwhile. Clears it either way. */
export function takeReturnPath(): string | null {
  if (getRuntime().isTma) return null;
  try {
    const raw = localStorage.getItem(RETURN_KEY);
    localStorage.removeItem(RETURN_KEY);
    if (!raw) return null;
    const { path, at } = JSON.parse(raw) as { path?: string; at?: number };
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return null;
    if (typeof at !== 'number' || Date.now() - at > RETURN_WINDOW_MS) return null;
    return path;
  } catch {
    return null;
  }
}

export function forgetReturn() {
  try {
    localStorage.removeItem(RETURN_KEY);
  } catch {
    // ignore
  }
}

/** Extracts a Telegram `startapp` target (`v_<code>` or `i_<handle>`) from a same-origin Stance URL. */
export function extractShareTarget(url: string): string | null {
  if (!url || typeof url !== 'string') return null;
  const origin =
    typeof location !== 'undefined' && typeof location.origin === 'string' && location.origin !== 'null'
      ? location.origin
      : 'https://whereustand.app';
  try {
    const parsed = new URL(url, origin);
    if (parsed.origin !== origin) return null;
    const shortMatch = SHORT_PATH_RE.exec(parsed.pathname);
    if (shortMatch) return `v_${shortMatch[1]}`;
    const inviteMatch = INVITE_PATH_RE.exec(parsed.pathname);
    if (inviteMatch) return `i_${inviteMatch[1]}`;
    return null;
  } catch {
    return null;
  }
}

/** Copies text using Clipboard API with a textarea `execCommand` fallback for restricted webviews. */
export async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy.
    }
  }
  if (typeof document === 'undefined' || !document.body) return false;
  let ta: HTMLTextAreaElement | null = null;
  try {
    ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    return Boolean(document.execCommand?.('copy'));
  } catch {
    return false;
  } finally {
    if (ta && ta.parentNode) {
      try {
        ta.parentNode.removeChild(ta);
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

async function copyShareFallback(text: string, url: string): Promise<'copied' | 'failed'> {
  if (await copyTextSafe(`${text} ${url}`)) {
    toast.success('Link copied. Paste it in the chat.');
    return 'copied';
  }
  toast.error(`Could not share. Copy this link: ${url}`, { duration: 12000 });
  return 'failed';
}

/**
 * Shares a link through Telegram inside TMA (upgrading `/v/` and `/i/` links when configured)
 * or through the phone's share sheet on Web/PWA, falling back to safe clipboard copy.
 */
export async function shareLink({ url, text, title = 'Stance' }: { url: string; text: string; title?: string }): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (getRuntime().isTma) {
    const target = extractShareTarget(url);
    const shareUrl = (target && hasTelegramBotConfig() ? buildTelegramMiniAppUrl(target) : null) ?? url;
    if (openTelegramShare(shareUrl, text)) return 'shared';
    return copyShareFallback(text, shareUrl);
  }

  rememberReturn();
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // Some webviews refuse; fall through to copying.
    }
  }
  return copyShareFallback(text, url);
}
