import { sanitizeHandle } from './format';
import { buildTelegramMiniAppUrl, getRuntime, hasTelegramBotConfig } from './runtime';

const INVITE_PATH_RE = /\/i\/([a-z0-9_]{3,24})/i;
const STARTAPP_INVITE_RE = /[?&]startapp=i_([a-z0-9_]{3,24})/i;

/**
 * Extracts a clean handle when the user pastes an invite URL (`/i/<handle>`, `?startapp=i_<handle>`)
 * or `@handle`, while keeping freeform name queries intact for live people search.
 */
export function extractHandleOrQuery(raw: string): {
  extractedHandle: string | null;
  searchQuery: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { extractedHandle: null, searchQuery: '' };

  const startAppMatch = STARTAPP_INVITE_RE.exec(trimmed);
  if (startAppMatch) {
    const clean = sanitizeHandle(startAppMatch[1]);
    return { extractedHandle: clean || null, searchQuery: clean };
  }

  const pathMatch = INVITE_PATH_RE.exec(trimmed);
  if (pathMatch) {
    const clean = sanitizeHandle(pathMatch[1]);
    return { extractedHandle: clean || null, searchQuery: clean };
  }

  const normalized = trimmed.replace(/^@+/, '').trim();
  return { extractedHandle: null, searchQuery: normalized };
}

/** Resolves the best scannable / shareable invite URL for the current runtime surface. */
export function resolveInviteShareUrl(handle: string, origin: string): string {
  const clean = sanitizeHandle(handle);
  if (!clean) return origin;
  if (getRuntime().isTma && hasTelegramBotConfig()) {
    return buildTelegramMiniAppUrl(`i_${clean}`) ?? `${origin}/i/${clean}`;
  }
  return `${origin}/i/${clean}`;
}
