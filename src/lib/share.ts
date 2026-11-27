import { toast } from 'sonner';

const RETURN_KEY = 'stance_return';
/** How long after a share a cold start still goes back to the page the player shared from. */
const RETURN_WINDOW_MS = 30 * 60 * 1000;

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Remembers the current page before handing off to another app. If the phone closes the
 * installed app while the player is in Telegram, it reopens here instead of on Home.
 */
export function rememberReturn() {
  try {
    localStorage.setItem(RETURN_KEY, JSON.stringify({ path: `${location.pathname}${location.search}`, at: Date.now() }));
  } catch {
    // storage blocked: the app just opens on Home
  }
}

/** The page to reopen after a share, if the app was closed meanwhile. Clears it either way. */
export function takeReturnPath(): string | null {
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

/**
 * Shares a link through the phone's share sheet (Telegram, WhatsApp, Messages…), which returns
 * to the app afterwards. Without a share sheet the link is copied. It never opens a web page,
 * which inside the installed app would replace Stance's own screen.
 */
export async function shareLink({ url, text, title = 'Stance' }: { url: string; text: string; title?: string }): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  rememberReturn();
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // Some webviews refuse; fall through to copying.
    }
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    toast.success('Link copied. Paste it in the chat.');
    return 'copied';
  } catch {
    toast.error(`Could not share. Copy this link: ${url}`, { duration: 12000 });
    return 'failed';
  }
}
