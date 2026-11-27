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

export type Me = { id: string; handle: string; displayName: string; color: string; createdAt: number } | null;

/** The signed-in player, or null. `handle` is empty until finishSignUp has run. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const id = await getAuthUserId(ctx);
    if (id === null) return null;
    const u = await ctx.db.get(id);
    if (!u) return null;
    return { id: u._id, handle: u.handle, displayName: u.displayName, color: u.color, createdAt: u.createdAt, hasRecovery: Boolean(u.recoveryHash) };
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
    return taken === null;
  },
});
