import { v } from 'convex/values';
import { internalMutation, internalQuery, mutation, type MutationCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { requireUser } from './rules';
import { bytesToHex, issueTelegramSession, sha256Hex, verifyTelegramInitData } from './telegram';

/**
 * One account across the web/PWA and Telegram, without a second sign-up:
 * - Web → Telegram: `createConnectCode` makes a code for the bot's `/start c_<code>` link; the bot
 *   calls `linkByConnectCode` with the sender's Telegram id (Telegram vouches for it).
 * - Telegram → web: `createWebLogin` (Mini App) or the bot's /web makes a one-time link that
 *   `redeemWebLogin` turns into a normal session in the browser or installed app.
 * Codes are random 32-byte values, stored hashed, short-lived and single-use.
 */

const CONNECT_TTL_MS = 10 * 60 * 1000;
const LOGIN_TTL_MS = 5 * 60 * 1000;
export const NOTIFY_KINDS = ['requests', 'accepts', 'guesses', 'questions', 'digest'] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];
const TOKEN = /^[0-9a-f]{64}$/;

function newToken() {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
}

/** Whether a player wants this kind of Telegram ping. Weekly stats keep their older opt-out flag. */
export function wantsNotify(u: Doc<'users'>, kind: NotifyKind) {
  if (kind === 'digest') return !u.botDigestOptOut;
  return !(u.notifyOff ?? []).includes(kind);
}

export const createConnectCode = mutation({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    if (me.telegramId) return { status: 'linked' as const };
    for (const old of await ctx.db.query('telegramConnectCodes').withIndex('by_user', (q) => q.eq('userId', me._id)).collect()) {
      await ctx.db.delete(old._id);
    }
    const code = newToken();
    await ctx.db.insert('telegramConnectCodes', { tokenHash: await sha256Hex(code), userId: me._id, expiresAt: Date.now() + CONNECT_TTL_MS });
    return { status: 'ok' as const, code };
  },
});

async function redeemConnectCode(ctx: MutationCtx, code: string, telegramId: string) {
  if (!TOKEN.test(code)) return { status: 'expired' as const };
  const hash = await sha256Hex(code);
  const row = await ctx.db.query('telegramConnectCodes').withIndex('by_tokenHash', (q) => q.eq('tokenHash', hash)).first();
  if (!row || row.expiresAt < Date.now()) {
    if (row) await ctx.db.delete(row._id);
    return { status: 'expired' as const };
  }
  const user = await ctx.db.get(row.userId);
  if (!user || !user.handle) {
    await ctx.db.delete(row._id);
    return { status: 'expired' as const };
  }
  if (user.telegramId === telegramId) {
    await ctx.db.delete(row._id);
    return { status: 'linked' as const, handle: user.handle, userId: user._id };
  }
  const other = await ctx.db.query('users').withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId)).unique();
  if (other) return { status: 'telegram_taken' as const, handle: other.handle };
  if (user.telegramId) {
    await ctx.db.delete(row._id);
    return { status: 'account_taken' as const, handle: user.handle };
  }
  await ctx.db.delete(row._id);
  await ctx.db.patch(user._id, { telegramId, telegramLinkedAt: Date.now() });
  return { status: 'linked' as const, handle: user.handle, userId: user._id };
}

export const linkByConnectCode = internalMutation({
  args: { code: v.string(), telegramId: v.string() },
  handler: async (ctx, { code, telegramId }) => {
    const res = await redeemConnectCode(ctx, code, telegramId);
    if (res.status === 'linked') return { status: 'linked' as const, handle: res.handle };
    return res;
  },
});

/** Direct Mini App linking via `startapp=link_<code>`: verifies Telegram initData, links the account, and signs in. */
export const linkByConnectCodeFromTma = mutation({
  args: { code: v.string(), initData: v.string() },
  handler: async (ctx, { code, initData }) => {
    const botToken = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.TELEGRAM_BOT_TOKEN?.trim();
    if (!botToken) return { status: 'invalid_init' as const };
    const verified = await verifyTelegramInitData(initData, botToken, Date.now());
    if (verified.status !== 'OK') return { status: 'invalid_init' as const };
    const res = await redeemConnectCode(ctx, code, verified.telegramId);
    if (res.status !== 'linked') return res;
    const tokens = await issueTelegramSession(ctx, res.userId, verified.telegramId);
    return { status: 'linked' as const, handle: res.handle, tokens };
  },
});

async function makeWebLogin(ctx: Parameters<typeof issueTelegramSession>[0], userId: Id<'users'>) {
  for (const old of await ctx.db.query('webLoginTokens').withIndex('by_user', (q) => q.eq('userId', userId)).collect()) {
    await ctx.db.delete(old._id);
  }
  const token = newToken();
  await ctx.db.insert('webLoginTokens', { tokenHash: await sha256Hex(token), userId, expiresAt: Date.now() + LOGIN_TTL_MS });
  return token;
}

/** From the Mini App: a one-time link that opens this account in the browser or installed app. */
export const createWebLogin = mutation({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    return makeWebLogin(ctx, me._id);
  },
});

/** From the bot's /web command, for the linked account of the sender. */
export const createWebLoginForTelegram = internalMutation({
  args: { telegramId: v.string() },
  handler: async (ctx, { telegramId }) => {
    const user = await ctx.db.query('users').withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId)).unique();
    if (!user || !user.handle) return null;
    return { token: await makeWebLogin(ctx, user._id), handle: user.handle };
  },
});

/** Turns a one-time link into a session. Works once, within 5 minutes. */
export const redeemWebLogin = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (!TOKEN.test(token)) return { status: 'invalid' as const };
    const hash = await sha256Hex(token);
    const row = await ctx.db.query('webLoginTokens').withIndex('by_tokenHash', (q) => q.eq('tokenHash', hash)).first();
    if (!row) return { status: 'invalid' as const };
    await ctx.db.delete(row._id);
    if (row.expiresAt < Date.now()) return { status: 'expired' as const };
    const user = await ctx.db.get(row.userId);
    if (!user || !user.handle) return { status: 'invalid' as const };
    const tokens = await issueTelegramSession(ctx, user._id, user.telegramId ?? `web-link:${user._id}`);
    return { status: 'signedIn' as const, tokens, handle: user.handle };
  },
});

/** Turn one kind of Telegram ping on or off. */
export const setNotify = mutation({
  args: { kind: v.string(), on: v.boolean() },
  handler: async (ctx, { kind, on }) => {
    const me = await requireUser(ctx);
    await applyNotify(ctx, me, kind, on);
    return null;
  },
});

export const setNotifyForTelegram = internalMutation({
  args: { telegramId: v.string(), kind: v.string(), on: v.boolean() },
  handler: async (ctx, { telegramId, kind, on }) => {
    const user = await ctx.db.query('users').withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId)).unique();
    if (!user) return null;
    await applyNotify(ctx, user, kind, on);
    return notifyState({ ...user, ...(await ctx.db.get(user._id)) } as Doc<'users'>);
  },
});

async function applyNotify(ctx: Parameters<typeof issueTelegramSession>[0], user: Doc<'users'>, kind: string, on: boolean) {
  if (!(NOTIFY_KINDS as readonly string[]).includes(kind)) return;
  if (kind === 'digest') {
    await ctx.db.patch(user._id, { botDigestOptOut: !on });
    return;
  }
  const off = new Set(user.notifyOff ?? []);
  if (on) off.delete(kind);
  else off.add(kind);
  await ctx.db.patch(user._id, { notifyOff: [...off] });
}

export function notifyState(u: Doc<'users'>): Record<NotifyKind, boolean> {
  return Object.fromEntries(NOTIFY_KINDS.map((k) => [k, wantsNotify(u, k)])) as Record<NotifyKind, boolean>;
}

export const notifyStateForTelegram = internalQuery({
  args: { telegramId: v.string() },
  handler: async (ctx, { telegramId }) => {
    const user = await ctx.db.query('users').withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId)).unique();
    return user ? { handle: user.handle, state: notifyState(user) } : null;
  },
});
