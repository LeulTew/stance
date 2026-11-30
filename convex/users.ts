import { v } from 'convex/values';
import { notifyState } from './link';
import { internalMutation, mutation, query } from './_generated/server';
import { components } from './_generated/api';
import { getAuthUserId } from '@convex-dev/auth/server';
import { AVATAR_SPEC, cleanText, COLOR, CURRENT_RELEASE_ID, HANDLE, refuse, RELEASE_ID, requireUser } from './rules';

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
  avatar?: string;
  seenRelease?: string;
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
      avatar: u.avatar ?? undefined,
      seenRelease: u.seenRelease ?? undefined,
      createdAt: u.createdAt,
      hasRecovery: Boolean(u.recoveryHash),
      hasPassword: u.hasPassword ?? true,
      telegramLinked: Boolean(u.telegramId),
      botDigestOptOut: Boolean(u.botDigestOptOut),
      notify: notifyState(u),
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

/** Marks an in-app release banner as dismissed/read so it stays closed across Web, PWA, and TMA. */
export const markReleaseSeen = mutation({
  args: { releaseId: v.string() },
  handler: async (ctx, { releaseId }) => {
    const user = await requireUser(ctx);
    const trimmed = releaseId.trim();
    if (!RELEASE_ID.test(trimmed)) refuse('BAD_RELEASE', 'Invalid release id.');
    if (user.seenRelease !== trimmed) {
      await ctx.db.patch(user._id, { seenRelease: trimmed });
    }
    return null;
  },
});

/**
 * Stores the name and color picked at sign-up. The handle always comes from the username the
 * account was created with, so nobody can claim a handle that belongs to someone else.
 */
export const finishSignUp = mutation({
  args: { displayName: v.string(), color: v.string(), avatar: v.optional(v.string()) },
  handler: async (ctx, { displayName, color, avatar }) => {
    const user = await requireUser(ctx);
    const username = await ctx.runQuery(components.authUsername.public.getUsername, { userId: user._id });
    if (!username || !HANDLE.test(username)) refuse('BAD_HANDLE', 'This account has no valid handle.');
    const name = cleanText(displayName, 40) || username;
    await ctx.db.patch(user._id, {
      handle: username,
      displayName: name,
      color: COLOR.test(color) ? color : user.color,
      seenRelease: CURRENT_RELEASE_ID,
      ...(avatar && AVATAR_SPEC.test(avatar) ? { avatar } : {}),
    });
    return null;
  },
});

/** Updates display name, color, or sticker avatar for the signed-in player and bumps rev. */
export const updateProfile = mutation({
  args: {
    displayName: v.optional(v.string()),
    color: v.optional(v.string()),
    avatar: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const patch: {
      displayName?: string;
      color?: string;
      avatar?: string | undefined;
      rev?: number;
    } = {};

    if (args.displayName !== undefined) {
      const name = cleanText(args.displayName, 40);
      if (!name) refuse('BAD_NAME', 'Type a display name.');
      patch.displayName = name;
    }

    if (args.color !== undefined) {
      if (!COLOR.test(args.color)) refuse('BAD_COLOR', 'Pick a valid color.');
      patch.color = args.color;
    }

    if (args.avatar !== undefined) {
      if (args.avatar === null || args.avatar === '') {
        patch.avatar = undefined;
      } else if (AVATAR_SPEC.test(args.avatar)) {
        patch.avatar = args.avatar;
      } else {
        refuse('BAD_AVATAR', 'Invalid sticker look.');
      }
    }

    if (Object.keys(patch).length > 0) {
      patch.rev = user.rev + 1;
      await ctx.db.patch(user._id, patch);
    }

    const nextName = patch.displayName ?? user.displayName;
    const nextColor = patch.color ?? user.color;
    const nextAvatar = 'avatar' in patch ? patch.avatar : user.avatar;

    return {
      id: user._id,
      handle: user.handle,
      displayName: nextName,
      color: nextColor,
      avatar: nextAvatar,
    };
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
