import { v } from 'convex/values';
import { internal } from './_generated/api';
import { mutation, query, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { myFriendships, profileOf } from './circle';
import { friendshipOf, pairKey, requireUser } from './rules';

const WEEK = 7 * 24 * 60 * 60 * 1000;

function shortMutualLabel(u: Doc<'users'>): string {
  const first = u.displayName.trim().split(/\s+/)[0];
  return first || `@${u.handle}`;
}

async function countSharedQuestions(ctx: QueryCtx, candidateId: Id<'users'>, myQuestionIds: Set<string>): Promise<number> {
  if (myQuestionIds.size === 0) return 0;
  const rows = await ctx.db
    .query('stances')
    .withIndex('by_user', (q) => q.eq('userId', candidateId))
    .collect();
  let shared = 0;
  for (const s of rows) {
    if (!s.deleted && s.choice !== null && myQuestionIds.has(s.questionId)) {
      shared += 1;
    }
  }
  return shared;
}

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
      await ctx.scheduler.runAfter(0, internal.bot.notifyFriendEvent, {
        kind: 'request',
        fromUserId: me._id,
        toUserId: peer._id,
      });
      return 'requested' as const;
    }
    if (row.status === 'accepted') return 'already_friends' as const;
    if (row.status === 'pending' && row.requesterId === peer._id) {
      await ctx.db.patch(row._id, { status: 'accepted', updatedAt: now });
      await ctx.scheduler.runAfter(0, internal.bot.notifyFriendEvent, {
        kind: 'accepted',
        fromUserId: me._id,
        toUserId: peer._id,
      });
      return 'accepted' as const;
    }
    if (row.status === 'pending') return 'requested' as const;
    if (row.status === 'declined' && row.requesterId === me._id && row.updatedAt > now - WEEK) return 'requested' as const;
    await ctx.db.patch(row._id, { requesterId: me._id, addresseeId: peer._id, status: 'pending', updatedAt: now });
    await ctx.scheduler.runAfter(0, internal.bot.notifyFriendEvent, {
      kind: 'request',
      fromUserId: me._id,
      toUserId: peer._id,
    });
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
    if (accept) {
      await ctx.scheduler.runAfter(0, internal.bot.notifyFriendEvent, {
        kind: 'accepted',
        fromUserId: me._id,
        toUserId: peer,
      });
    }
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

/** Second-degree mutual friend suggestions sorted by mutual count, then shared questions. */
export const suggestions = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const now = Date.now();
    const rows = await myFriendships(ctx, me._id);

    const myAcceptedIds = new Set<Id<'users'>>();
    const excludedIds = new Set<string>([String(me._id)]);

    for (const row of rows) {
      const peerId = row.a === me._id ? row.b : row.a;
      if (row.status === 'accepted') {
        myAcceptedIds.add(peerId);
        excludedIds.add(String(peerId));
      } else if (row.status === 'pending') {
        excludedIds.add(String(peerId));
      } else if (row.status === 'declined' && row.updatedAt > now - WEEK) {
        excludedIds.add(String(peerId));
      }
    }

    if (myAcceptedIds.size === 0) return [];

    const myStances = await ctx.db
      .query('stances')
      .withIndex('by_user', (q) => q.eq('userId', me._id))
      .collect();
    const myQuestionIds = new Set<string>();
    for (const s of myStances) {
      if (!s.deleted && s.choice !== null) {
        myQuestionIds.add(s.questionId);
      }
    }

    const candidateMutuals = new Map<Id<'users'>, Set<Id<'users'>>>();
    for (const friendId of myAcceptedIds) {
      const friendRows = await myFriendships(ctx, friendId);
      for (const f of friendRows) {
        if (f.status !== 'accepted') continue;
        const candidateId = f.a === friendId ? f.b : f.a;
        if (excludedIds.has(String(candidateId))) continue;
        let mutuals = candidateMutuals.get(candidateId);
        if (!mutuals) {
          mutuals = new Set<Id<'users'>>();
          candidateMutuals.set(candidateId, mutuals);
        }
        mutuals.add(friendId);
      }
    }

    const topCandidates = [...candidateMutuals.entries()]
      .sort((a, b) => b[1].size - a[1].size)
      .slice(0, 16);

    const friendDocs = new Map<Id<'users'>, Doc<'users'> | null>();
    const results: Array<{
      profile: ReturnType<typeof profileOf>;
      mutualCount: number;
      mutualNames: string[];
      sharedQuestionsCount: number;
    }> = [];

    for (const [candidateId, mutualSet] of topCandidates) {
      const candidate = await ctx.db.get(candidateId);
      if (!candidate || !candidate.handle) continue;

      const mutualNames: string[] = [];
      for (const fid of mutualSet) {
        if (mutualNames.length >= 2) break;
        let friendDoc = friendDocs.get(fid);
        if (friendDoc === undefined) {
          friendDoc = await ctx.db.get(fid);
          friendDocs.set(fid, friendDoc);
        }
        if (friendDoc && friendDoc.handle) {
          mutualNames.push(shortMutualLabel(friendDoc));
        }
      }

      const sharedQuestionsCount = await countSharedQuestions(ctx, candidate._id, myQuestionIds);
      results.push({
        profile: profileOf(candidate),
        mutualCount: mutualSet.size,
        mutualNames,
        sharedQuestionsCount,
      });
    }

    return results
      .sort((a, b) => b.mutualCount - a.mutualCount || b.sharedQuestionsCount - a.sharedQuestionsCount)
      .slice(0, 12);
  },
});
