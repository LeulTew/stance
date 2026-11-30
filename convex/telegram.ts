import { v } from 'convex/values';
import { mutation, type MutationCtx } from './_generated/server';
import { components } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { AUTH_SESSION_CONFIG } from './auth';
import { AVATAR_SPEC, cleanText, COLOR, CURRENT_RELEASE_ID, HANDLE, refuse, requireUser } from './rules';

const INIT_DATA_MAX_AGE_SEC = 300;
const INIT_DATA_MAX_FUTURE_SKEW_SEC = 60;
const LINK_TOKEN_TTL_MS = 15 * 60 * 1000;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_BOOT_ATTEMPTS = 20;
const MIN_PASSWORD_LENGTH = 10;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export type TelegramInitVerifyResult =
  | { status: 'OK'; telegramId: string; firstName: string; tgUsername?: string }
  | { status: 'EXPIRED' }
  | { status: 'INVALID' };

type LinkTokenCheck =
  | { ok: true; tokenRow: Doc<'telegramLinkTokens'> }
  | { ok: false; code: 'TOKEN_INVALID' }
  | { ok: false; code: 'TOKEN_USED' | 'TOKEN_EXPIRED'; retryBoot: true };

export function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}

function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

function newRecoveryCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

async function hashRecoveryCode(code: string): Promise<string> {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return sha256Hex(`stance-recovery:${normalized}`);
}

async function isHandleTaken(ctx: MutationCtx, handle: string): Promise<boolean> {
  const inAuth = await ctx.runQuery(components.authUsername.public.getUserIdByUsername, { username: handle });
  if (inAuth !== null) return true;
  const inUsers = await ctx.db
    .query('users')
    .withIndex('by_handle', (q) => q.eq('handle', handle))
    .first();
  return inUsers !== null;
}

async function deriveSuggestedHandle(
  ctx: MutationCtx,
  telegramId: string,
  firstName: string,
  tgUsername?: string,
): Promise<string> {
  const raw = tgUsername || firstName || 'player';
  let base = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20);
  if (base.length > 0 && base.length < 3) {
    base = `${base}_${telegramId.slice(-3)}`.slice(0, 24);
  }
  if (!HANDLE.test(base)) {
    base = 'player';
  }
  if (!(await isHandleTaken(ctx, base))) return base;

  for (let n = 2; n <= 20; n++) {
    const suffix = `_${n}`;
    const candidate = `${base.slice(0, 24 - suffix.length)}${suffix}`;
    if (HANDLE.test(candidate) && !(await isHandleTaken(ctx, candidate))) {
      return candidate;
    }
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const tag = bytesToHex(crypto.getRandomValues(new Uint8Array(2)));
    const candidate = `${base.slice(0, 19)}_${tag}`;
    if (HANDLE.test(candidate) && !(await isHandleTaken(ctx, candidate))) {
      return candidate;
    }
  }

  return `tg_${bytesToHex(crypto.getRandomValues(new Uint8Array(4)))}`;
}

async function validateLinkToken(ctx: MutationCtx, linkToken: string, now: number): Promise<LinkTokenCheck> {
  if (!linkToken) return { ok: false, code: 'TOKEN_INVALID' };
  const tokenHash = await sha256Hex(linkToken);
  const tokenRow = await ctx.db
    .query('telegramLinkTokens')
    .withIndex('by_tokenHash', (q) => q.eq('tokenHash', tokenHash))
    .unique();
  if (!tokenRow) return { ok: false, code: 'TOKEN_INVALID' };
  if (tokenRow.consumedAt !== undefined) return { ok: false, code: 'TOKEN_USED', retryBoot: true };
  if (tokenRow.expiresAt <= now) return { ok: false, code: 'TOKEN_EXPIRED', retryBoot: true };
  return { ok: true, tokenRow };
}

function handleFormatError(clean: string) {
  if (clean.length < 3) {
    return { ok: false as const, code: 'USERNAME_TOO_SHORT' as const, userError: { error: 'USERNAME_TOO_SHORT' as const, minimumLength: 3 } };
  }
  if (clean.length > 24) {
    return { ok: false as const, code: 'USERNAME_TOO_LONG' as const, userError: { error: 'USERNAME_TOO_LONG' as const, maximumLength: 24 } };
  }
  return { ok: false as const, code: 'USERNAME_HAS_INVALID_CHARACTERS' as const, userError: { error: 'USERNAME_HAS_INVALID_CHARACTERS' as const } };
}

export async function issueTelegramSession(ctx: MutationCtx, userId: Id<'users'>, telegramId: string) {
  return ctx.runMutation(components.auth.public._internal_dangerous_signIn, {
    claims: { method: 'telegram', profile: { telegramId } },
    componentPath: 'telegram',
    userId,
    ...AUTH_SESSION_CONFIG,
  });
}

/**
 * Verifies a Telegram Mini App `initData` query string using WebCrypto HMAC-SHA256
 * (`HMAC-SHA256(HMAC-SHA256("WebAppData", botToken), dataCheckString)`), constant-time
 * comparison, and auth_date freshness bounds (<= 300s old, <= 60s future skew).
 */
export async function verifyTelegramInitData(
  rawInitData: string,
  botToken: string,
  nowMs: number = Date.now(),
): Promise<TelegramInitVerifyResult> {
  if (!rawInitData || !botToken) return { status: 'INVALID' };

  const params = new URLSearchParams(rawInitData);
  const hashes = params.getAll('hash');
  if (hashes.length !== 1 || !/^[0-9a-f]{64}$/.test(hashes[0])) {
    return { status: 'INVALID' };
  }
  if (params.getAll('auth_date').length !== 1 || params.getAll('user').length !== 1) {
    return { status: 'INVALID' };
  }

  const pairs: Array<[string, string]> = [];
  for (const [k, value] of params.entries()) {
    if (k !== 'hash') pairs.push([k, value]);
  }
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = pairs.map(([k, value]) => `${k}=${value}`).join('\n');

  const encoder = new TextEncoder();
  const webAppKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const secretKeyBytes = await crypto.subtle.sign('HMAC', webAppKey, encoder.encode(botToken));
  const checkKey = await crypto.subtle.importKey(
    'raw',
    secretKeyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const computed = new Uint8Array(await crypto.subtle.sign('HMAC', checkKey, encoder.encode(dataCheckString)));
  const expected = hexToBytes(hashes[0]);
  if (!constantTimeEqual(computed, expected)) {
    return { status: 'INVALID' };
  }

  const rawAuthDate = params.get('auth_date');
  if (!rawAuthDate || !/^\d+$/.test(rawAuthDate)) {
    return { status: 'INVALID' };
  }
  const authDateSec = Number(rawAuthDate);
  if (!Number.isSafeInteger(authDateSec) || authDateSec <= 0) {
    return { status: 'INVALID' };
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (authDateSec - nowSec > INIT_DATA_MAX_FUTURE_SKEW_SEC) {
    return { status: 'INVALID' };
  }
  if (nowSec - authDateSec > INIT_DATA_MAX_AGE_SEC) {
    return { status: 'EXPIRED' };
  }

  const rawUser = params.get('user');
  if (!rawUser) return { status: 'INVALID' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawUser);
  } catch {
    return { status: 'INVALID' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { status: 'INVALID' };
  }
  const userObj = parsed as Record<string, unknown>;
  if (typeof userObj.id !== 'number' || !Number.isSafeInteger(userObj.id) || userObj.id <= 0) {
    return { status: 'INVALID' };
  }

  const firstName = typeof userObj.first_name === 'string' ? cleanText(userObj.first_name, 40) : '';
  const tgUsername =
    typeof userObj.username === 'string' && userObj.username.trim()
      ? userObj.username.trim().slice(0, 64)
      : undefined;

  return {
    status: 'OK',
    telegramId: String(userObj.id),
    firstName,
    tgUsername,
  };
}

/**
 * Verifies Telegram Mini App launch `initData` and either signs in a linked account or
 * mints a short-lived one-time `linkToken` for first-time account creation / linking.
 */
export const boot = mutation({
  args: { initData: v.string() },
  handler: async (ctx, { initData }) => {
    const botToken = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.TELEGRAM_BOT_TOKEN?.trim();
    if (!botToken) {
      return { status: 'unavailable' as const, reason: 'TG_NOT_CONFIGURED' as const };
    }

    const now = Date.now();
    const verified = await verifyTelegramInitData(initData, botToken, now);
    if (verified.status === 'INVALID') {
      refuse('TG_BAD_INIT_DATA', 'Could not verify Telegram launch.');
    }
    if (verified.status === 'EXPIRED') {
      return { status: 'expired' as const };
    }

    const { telegramId, firstName, tgUsername } = verified;
    const cutoff = now - ATTEMPT_WINDOW_MS;

    const attempts = await ctx.db
      .query('telegramAuthAttempts')
      .withIndex('by_telegramId_at', (q) => q.eq('telegramId', telegramId))
      .collect();

    const recent: Doc<'telegramAuthAttempts'>[] = [];
    for (const attempt of attempts) {
      if (attempt.at <= cutoff) {
        await ctx.db.delete(attempt._id);
      } else {
        recent.push(attempt);
      }
    }

    const existingTokens = await ctx.db
      .query('telegramLinkTokens')
      .withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId))
      .collect();
    for (const row of existingTokens) {
      if (row.expiresAt < now) {
        await ctx.db.delete(row._id);
      }
    }

    if (recent.length >= MAX_BOOT_ATTEMPTS) {
      const retryAfterMs = Math.max(1, recent[0].at + ATTEMPT_WINDOW_MS - now);
      return { status: 'rateLimited' as const, retryAfterMs };
    }

    await ctx.db.insert('telegramAuthAttempts', { telegramId, at: now });

    const existingUser = await ctx.db
      .query('users')
      .withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId))
      .unique();
    if (existingUser) {
      const tokens = await issueTelegramSession(ctx, existingUser._id, telegramId);
      return { status: 'signedIn' as const, tokens, userId: existingUser._id };
    }

    const linkToken = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    const tokenHash = await sha256Hex(linkToken);
    await ctx.db.insert('telegramLinkTokens', {
      tokenHash,
      telegramId,
      firstName,
      ...(tgUsername ? { tgUsername } : {}),
      createdAt: now,
      expiresAt: now + LINK_TOKEN_TTL_MS,
    });

    const suggestedHandle = await deriveSuggestedHandle(ctx, telegramId, firstName, tgUsername);
    return {
      status: 'unlinked' as const,
      linkToken,
      hint: { firstName, suggestedHandle },
    };
  },
});

/**
 * Completes Telegram-first passwordless account creation using a one-time `linkToken`,
 * reserving the handle in both `users` and `authUsername` before issuing a session.
 */
export const completeNewAccount = mutation({
  args: {
    linkToken: v.string(),
    handle: v.string(),
    displayName: v.string(),
    color: v.string(),
    avatar: v.optional(v.string()),
  },
  handler: async (ctx, { linkToken, handle, displayName, color, avatar }) => {
    const now = Date.now();
    const tokenCheck = await validateLinkToken(ctx, linkToken, now);
    if (!tokenCheck.ok) return tokenCheck;
    const { tokenRow } = tokenCheck;

    const clean = normalizeHandle(handle);
    if (!HANDLE.test(clean)) {
      return handleFormatError(clean);
    }

    const existingTg = await ctx.db
      .query('users')
      .withIndex('by_telegramId', (q) => q.eq('telegramId', tokenRow.telegramId))
      .unique();
    if (existingTg) {
      return { ok: false as const, code: 'TG_ALREADY_LINKED' as const, retryBoot: true as const };
    }

    if (await isHandleTaken(ctx, clean)) {
      return {
        ok: false as const,
        code: 'USERNAME_TAKEN' as const,
        userError: { error: 'USERNAME_TAKEN' as const },
      };
    }

    const safeName = cleanText(displayName, 40) || clean;
    const safeColor = COLOR.test(color) ? color : '#D6F84A';
    const safeAvatar = avatar && AVATAR_SPEC.test(avatar) ? avatar : undefined;
    const userId = await ctx.db.insert('users', {
      handle: clean,
      displayName: safeName,
      color: safeColor,
      ...(safeAvatar ? { avatar: safeAvatar } : {}),
      createdAt: now,
      rev: 0,
      telegramId: tokenRow.telegramId,
      telegramLinkedAt: now,
      hasPassword: false,
      seenRelease: CURRENT_RELEASE_ID,
    });

    const setRes = await ctx.runMutation(components.authUsername.public.setUsername, {
      userId,
      username: clean,
    });
    if (!setRes.success) {
      // Mutation returns normally on user errors, so undo the user insert explicitly.
      await ctx.db.delete(userId);
      return { ok: false as const, code: setRes.userError.error, userError: setRes.userError };
    }

    await ctx.db.patch(tokenRow._id, { consumedAt: now });
    const tokens = await issueTelegramSession(ctx, userId, tokenRow.telegramId);
    return { ok: true as const, tokens };
  },
});

/**
 * Verifies an existing handle + password and atomically links the Telegram user from `linkToken`.
 * Returns without throwing on wrong passwords so rate-limit state commits while `linkToken` stays retryable.
 */
export const signInAndLink = mutation({
  args: {
    handle: v.string(),
    password: v.string(),
    linkToken: v.string(),
  },
  handler: async (ctx, { handle, password, linkToken }) => {
    const now = Date.now();
    const tokenCheck = await validateLinkToken(ctx, linkToken, now);
    if (!tokenCheck.ok) return tokenCheck;
    const { tokenRow } = tokenCheck;

    const existingTg = await ctx.db
      .query('users')
      .withIndex('by_telegramId', (q) => q.eq('telegramId', tokenRow.telegramId))
      .unique();
    if (existingTg) {
      return { ok: false as const, code: 'TG_ALREADY_LINKED' as const, retryBoot: true as const };
    }

    const clean = normalizeHandle(handle);
    if (!HANDLE.test(clean)) {
      return {
        ok: false as const,
        code: 'USER_NOT_FOUND' as const,
        userError: { error: 'USER_NOT_FOUND' as const },
      };
    }

    const rawUserId = await ctx.runQuery(components.authUsername.public.getUserIdByUsername, { username: clean });
    const userId = rawUserId ? ctx.db.normalizeId('users', rawUserId) : null;
    const user = userId ? await ctx.db.get(userId) : null;
    if (!user) {
      return {
        ok: false as const,
        code: 'USER_NOT_FOUND' as const,
        userError: { error: 'USER_NOT_FOUND' as const },
      };
    }

    if (user.hasPassword === false) {
      return { ok: false as const, code: 'NO_PASSWORD' as const };
    }

    const verified = await ctx.runMutation(components.authPassword.public.verifyPassword, {
      userId: user._id,
      password,
    });
    if (!verified.success) {
      return { ok: false as const, code: verified.userError.error, userError: verified.userError };
    }

    if (user.telegramId && user.telegramId !== tokenRow.telegramId) {
      return { ok: false as const, code: 'ACCOUNT_ALREADY_LINKED' as const };
    }

    await ctx.db.patch(tokenRow._id, { consumedAt: now });
    await ctx.db.patch(user._id, {
      telegramId: tokenRow.telegramId,
      telegramLinkedAt: now,
    });

    const tokens = await issueTelegramSession(ctx, user._id, tokenRow.telegramId);
    return { ok: true as const, tokens };
  },
});

/**
 * Adds or updates a web sign-in password on the authenticated account and generates a fresh
 * 20-character recovery code matching `convex/recovery.ts`.
 */
export const setWebPassword = mutation({
  args: { password: v.string() },
  handler: async (ctx, { password }) => {
    const me = await requireUser(ctx);
    const res = await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
      userId: me._id,
      password,
      minimumLength: MIN_PASSWORD_LENGTH,
    });
    if (!res.success) {
      return { ok: false as const, code: res.userError.error, userError: res.userError };
    }

    const recoveryCode = newRecoveryCode();
    const recoveryHash = await hashRecoveryCode(recoveryCode);
    await ctx.db.patch(me._id, {
      hasPassword: true,
      recoveryHash,
      recoveryFails: 0,
      recoveryLockedUntil: undefined,
    });
    return { ok: true as const, recoveryCode };
  },
});

/**
 * Unlinks Telegram from the signed-in account, refusing passwordless accounts that have no
 * fallback web login method.
 */
export const unlinkTelegram = mutation({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    if ((me.hasPassword ?? true) === false) {
      return { ok: false as const, code: 'NEEDS_PASSWORD' as const };
    }
    await ctx.db.patch(me._id, {
      telegramId: undefined,
      telegramLinkedAt: undefined,
    });
    return { ok: true as const };
  },
});
