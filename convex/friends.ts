import { v } from 'convex/values';
import { mutation } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { friendshipOf, pairKey, requireUser } from './rules';

const WEEK = 7 * 24 * 60 * 60 * 1000;

/**
 * Asks someone to be friends. Asking someone who already asked you accepts. Someone who was
 * declined can't ask the same person again for a week; they are told it went out, so a decline
 * is never announced.
 */
export const request = mutation({
  args: { handle: v.string() },
  handler: async (ctx, { handle }) => {
    const me = await requireUser(ctx);
    const clean = handle.trim().replace(/^@+/, '').toLowerCase();
    const peer = clean ? await ctx.db.query('users').withIndex('by_handle', (q) => q.eq('handle', clean)).unique() : null;
    if (!peer) return 'not_found' as const;
    if (peer._id === me._id) return 'self' as const;
    const now = Date.now();
    const row = await friendshipOf(ctx, me._id, peer._id);
    if (!row) {
      const [a, b] = pairKey(me._id, peer._id);
      await ctx.db.insert('friendships', { a, b, requesterId: me._id, addresseeId: peer._id, status: 'pending', updatedAt: now });
      return 'requested' as const;
    }
    if (row.status === 'accepted') return 'already_friends' as const;
    if (row.status === 'pending' && row.requesterId === peer._id) {
      await ctx.db.patch(row._id, { status: 'accepted', updatedAt: now });
      return 'accepted' as const;
    }
    if (row.status === 'pending') return 'requested' as const;
    if (row.status === 'declined' && row.requesterId === me._id && row.updatedAt > now - WEEK) return 'requested' as const;
    await ctx.db.patch(row._id, { requesterId: me._id, addresseeId: peer._id, status: 'pending', updatedAt: now });
    return 'requested' as const;
  },
});

/** Only the person who was asked can accept or decline. */
export const respond = mutation({
  args: { peerId: v.string(), accept: v.boolean() },
  handler: async (ctx, { peerId, accept }) => {
    const me = await requireUser(ctx);
    const peer = ctx.db.normalizeId('users', peerId);
    if (!peer) return 'gone' as const;
    const row = await friendshipOf(ctx, me._id, peer);
    if (!row || row.status !== 'pending' || row.addresseeId !== me._id) return 'gone' as const;
    await ctx.db.patch(row._id, { status: accept ? 'accepted' : 'declined', updatedAt: Date.now() });
    return accept ? ('accepted' as const) : ('declined' as const);
  },
});

/** Unfriend, or cancel a request either of you sent. */
export const remove = mutation({
  args: { peerId: v.string() },
  handler: async (ctx, { peerId }) => {
    const me = await requireUser(ctx);
    const peer = ctx.db.normalizeId('users', peerId) as Id<'users'> | null;
    if (!peer) return 'removed' as const;
    const row = await friendshipOf(ctx, me._id, peer);
    if (row && (row.status === 'pending' || row.status === 'accepted')) {
      await ctx.db.patch(row._id, { status: 'removed', updatedAt: Date.now() });
    }
    return 'removed' as const;
  },
});
