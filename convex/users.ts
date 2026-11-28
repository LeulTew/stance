import { v } from 'convex/values';
import { internalMutation, mutation, query } from './_generated/server';
import { components } from './_generated/api';
import { getAuthUserId } from '@convex-dev/auth/server';
import { cleanText, COLOR, HANDLE, refuse, requireUser } from './rules';

/** Called by Convex Auth when an account is created. The handle is filled in by finishSignUp. */
export const createUser = internalMutation({
  args: { method: v.object({ name: v.string(), profile: v.any() }) },
  returns: v.id('users'),
  handler: async (ctx) => {
    return ctx.db.insert('users', { handle: '', displayName: '', color: '#D6F84A', createdAt: Date.now(), rev: 0 });
  },
});

export type Me = {
  id: string;
  handle: string;
  displayName: string;
  color: string;
  createdAt: number;
  hasRecovery: boolean;
  hasPassword: boolean;
  telegramLinked: boolean;
  botDigestOptOut: boolean;
} | null;

/** The signed-in player, or null. `handle` is empty until finishSignUp has run. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const id = await getAuthUserId(ctx);
    if (id === null) return null;
    const u = await ctx.db.get(id);
    if (!u) return null;
    return {
      id: u._id,
      handle: u.handle,
      displayName: u.displayName,
      color: u.color,
      createdAt: u.createdAt,
      hasRecovery: Boolean(u.recoveryHash),
      hasPassword: u.hasPassword ?? true,
      telegramLinked: Boolean(u.telegramId),
      botDigestOptOut: Boolean(u.botDigestOptOut),
    };
  },
});

export const setDigestPreference = mutation({
  args: { optOut: v.boolean() },
  handler: async (ctx, { optOut }) => {
    const user = await requireUser(ctx);
    await ctx.db.patch(user._id, { botDigestOptOut: optOut });
    return null;
  },
});

/**
 * Stores the name and color picked at sign-up. The handle always comes from the username the
 * account was created with, so nobody can claim a handle that belongs to someone else.
 */
export const finishSignUp = mutation({
  args: { displayName: v.string(), color: v.string() },
  handler: async (ctx, { displayName, color }) => {
    const user = await requireUser(ctx);
    const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId: user._id });
    if (!username || !HANDLE.test(username)) refuse('BAD_HANDLE', 'This account has no valid handle.');
    const name = cleanText(displayName, 40) || username;
    await ctx.db.patch(user._id, {
      handle: username,
      displayName: name,
      color: COLOR.test(color) ? color : user.color,
    });
    return null;
  },
});

export const handleAvailable = query({
  args: { handle: v.string() },
  handler: async (ctx, { handle }) => {
    if (!HANDLE.test(handle)) return false;
    const taken = await ctx.runQuery(components.authUsername.public.getUserIdByUsername, { username: handle });
    if (taken !== null) return false;
    const existing = await ctx.db
      .query('users')
      .withIndex('by_handle', (q) => q.eq('handle', handle))
      .first();
    return existing === null;
  },
});
