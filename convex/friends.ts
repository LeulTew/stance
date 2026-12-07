import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { myFriendships, profileOf } from './circle';
import { friendshipOf, pairKey, requireUser } from './rules';

const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_FRIENDS_SCANNED = 50;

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


function shortMutualLabel(u: Doc<'users'>): string {
  const first = u.displayName.trim().split(/\s+/)[0];
  return first || `@${u.handle}`;
}


/**
 * Asks someone to be friends. Asking someone who already asked you accepts. Someone who was
 * declined can't ask the same person again for a week; they are told it went out, so a decline
 * is never announced.
 */
export const request = mutation({
  args: { handle: v.string() },
  handler: async (ctx, { handle }) => requestAs(ctx, await requireUser(ctx), handle),
});

/** The bot sending a request for a linked player. Same rules as the app. */
export const requestForUser = internalMutation({
  args: { userId: v.id('users'), handle: v.string() },
  handler: async (ctx, { userId, handle }) => {
    const me = await ctx.db.get(userId);
    if (!me || !me.handle) return 'not_found' as const;
    return requestAs(ctx, me, handle);
  },
});

type PromptTarget = { chatId: string; messageId: number };

async function schedulePromptSync(
  ctx: MutationCtx,
  prompts: PromptTarget[] | undefined,
  outcome: 'accepted' | 'declined' | 'cancelled',
  requester: Doc<'users'>,
  skipPrompt?: PromptTarget
) {
  if (!prompts?.length || !requester.handle) return;
  await ctx.scheduler.runAfter(0, internal.bot.syncFriendPromptMessages, {
    outcome,
    prompts,
    requesterHandle: requester.handle,
    requesterDisplayName: requester.displayName || requester.handle,
    skipChatId: skipPrompt?.chatId,
    skipMessageId: skipPrompt?.messageId,
  });
}

async function requestAs(ctx: MutationCtx, me: Doc<'users'>, handle: string) {
  {
    if (!me.handle) return 'not_found' as const;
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
      await ctx.db.patch(row._id, { status: 'accepted', updatedAt: now, botPrompts: undefined });
      await schedulePromptSync(ctx, row.botPrompts, 'accepted', peer);
      await ctx.scheduler.runAfter(0, internal.bot.notifyFriendEvent, {
        kind: 'accepted',
        fromUserId: me._id,
        toUserId: peer._id,
      });
      return 'accepted' as const;
    }
    if (row.status === 'pending') return 'requested' as const;
    if (row.status === 'declined' && row.requesterId === me._id && row.updatedAt > now - WEEK) return 'requested' as const;
    await ctx.db.patch(row._id, { requesterId: me._id, addresseeId: peer._id, status: 'pending', updatedAt: now, botPrompts: undefined });
    await ctx.scheduler.runAfter(0, internal.bot.notifyFriendEvent, {
      kind: 'request',
      fromUserId: me._id,
      toUserId: peer._id,
    });
    return 'requested' as const;
  }
}


/** Only the person who was asked can accept or decline. */
export const respond = mutation({
  args: { peerId: v.string(), accept: v.boolean() },
  handler: async (ctx, { peerId, accept }) => (await respondAs(ctx, await requireUser(ctx), peerId, accept)).status,
});

/** The bot answering a request for a linked player (Accept / Decline buttons). */
export const respondForUser = internalMutation({
  args: {
    userId: v.id('users'),
    peerId: v.string(),
    accept: v.boolean(),
    skipPrompt: v.optional(v.object({ chatId: v.string(), messageId: v.number() })),
  },
  handler: async (ctx, { userId, peerId, accept, skipPrompt }) => {
    const me = await ctx.db.get(userId);
    if (!me) return { status: 'gone' as const };
    return respondAs(ctx, me, peerId, accept, skipPrompt);
  },
});

/** Pending requests waiting on this player, newest first, for the bot's /requests. */
export const incomingForUser = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const rows = await myFriendships(ctx, userId);
    const out: Array<{ id: Id<'users'>; handle: string; displayName: string }> = [];
    for (const r of rows.filter((x) => x.status === 'pending' && x.addresseeId === userId).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10)) {
      const u = await ctx.db.get(r.requesterId);
      if (u && u.handle) out.push({ id: u._id, handle: u.handle, displayName: u.displayName });
    }
    return out;
  },
});

/** Friends, outgoing requests, and incoming request count for the bot's /friends menu. */
export const overviewForUser = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const rows = await myFriendships(ctx, userId);
    const acceptedRows = rows.filter((x) => x.status === 'accepted').sort((a, b) => b.updatedAt - a.updatedAt);
    const outgoingRows = rows.filter((x) => x.status === 'pending' && x.requesterId === userId).sort((a, b) => b.updatedAt - a.updatedAt);
    const incomingCount = rows.filter((x) => x.status === 'pending' && x.addresseeId === userId).length;

    const friends: Array<{ id: Id<'users'>; handle: string; displayName: string }> = [];
    for (const r of acceptedRows.slice(0, 20)) {
      const peerId = r.a === userId ? r.b : r.a;
      const u = await ctx.db.get(peerId);
      if (u && u.handle) friends.push({ id: u._id, handle: u.handle, displayName: u.displayName || u.handle });
    }

    const outgoing: Array<{ id: Id<'users'>; handle: string; displayName: string }> = [];
    for (const r of outgoingRows.slice(0, 10)) {
      const u = await ctx.db.get(r.addresseeId);
      if (u && u.handle) outgoing.push({ id: u._id, handle: u.handle, displayName: u.displayName || u.handle });
    }

    return {
      friends,
      totalFriends: acceptedRows.length,
      outgoing,
      incomingCount,
    };
  },
});

async function respondAs(
  ctx: MutationCtx,
  me: Doc<'users'>,
  peerId: string,
  accept: boolean,
  skipPrompt?: PromptTarget
): Promise<{
  status: 'accepted' | 'declined' | 'gone';
  currentStatus?: Doc<'friendships'>['status'];
  peerHandle?: string;
  peerDisplayName?: string;
}> {
  const peer = ctx.db.normalizeId('users', peerId);
  if (!peer) return { status: 'gone' };
  const [row, peerUser] = await Promise.all([friendshipOf(ctx, me._id, peer), ctx.db.get(peer)]);
  if (!row || row.status !== 'pending' || row.addresseeId !== me._id) {
    return {
      status: 'gone',
      currentStatus: row?.status,
      peerHandle: peerUser?.handle,
      peerDisplayName: peerUser?.displayName || peerUser?.handle,
    };
  }
  await ctx.db.patch(row._id, { status: accept ? 'accepted' : 'declined', updatedAt: Date.now(), botPrompts: undefined });
  if (peerUser) {
    await schedulePromptSync(ctx, row.botPrompts, accept ? 'accepted' : 'declined', peerUser, skipPrompt);
  }
  if (accept) {
    await ctx.scheduler.runAfter(0, internal.bot.notifyFriendEvent, {
      kind: 'accepted',
      fromUserId: me._id,
      toUserId: peer,
    });
  }
  return {
    status: accept ? 'accepted' : 'declined',
    currentStatus: accept ? 'accepted' : 'declined',
    peerHandle: peerUser?.handle,
    peerDisplayName: peerUser?.displayName || peerUser?.handle,
  };
}

async function removeAs(ctx: MutationCtx, me: Doc<'users'>, peerId: string) {
  const peer = ctx.db.normalizeId('users', peerId) as Id<'users'> | null;
  if (!peer) return 'removed' as const;
  const row = await friendshipOf(ctx, me._id, peer);
  if (row && (row.status === 'pending' || row.status === 'accepted')) {
    const wasPending = row.status === 'pending';
    await ctx.db.patch(row._id, { status: 'removed', updatedAt: Date.now(), botPrompts: undefined });
    if (wasPending && row.botPrompts?.length) {
      const requester = row.requesterId === me._id ? me : await ctx.db.get(row.requesterId);
      if (requester) {
        await schedulePromptSync(ctx, row.botPrompts, 'cancelled', requester);
      }
    }
  }
  return 'removed' as const;
}

/** Unfriend, or cancel a request either of you sent. */
export const remove = mutation({
  args: { peerId: v.string() },
  handler: async (ctx, { peerId }) => removeAs(ctx, await requireUser(ctx), peerId),
});

/** The bot unfriending or cancelling an outgoing request for a linked player. */
export const removeForUser = internalMutation({
  args: { userId: v.id('users'), peerId: v.string() },
  handler: async (ctx, { userId, peerId }) => {
    const me = await ctx.db.get(userId);
    if (!me) return 'removed' as const;
    return removeAs(ctx, me, peerId);
  },
});

/** Second-degree mutual friend suggestions sorted by mutual count, then shared questions. */
export const suggestions = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await myFriendships(ctx, me._id);

    const myAcceptedIds = new Set<Id<'users'>>();
    const excludedIds = new Set<string>([String(me._id)]);

    for (const row of rows) {
      const peerId = row.a === me._id ? row.b : row.a;
      if (row.status === 'accepted') {
        myAcceptedIds.add(peerId);
        excludedIds.add(String(peerId));
      } else {
        // Pending, declined or removed: never suggest someone u already dealt with.
        excludedIds.add(String(peerId));
      }
    }

    if (myAcceptedIds.size === 0) return [];

    const candidateMutuals = new Map<Id<'users'>, Set<Id<'users'>>>();
    // Bounded so big circles stay inside Convex read limits.
    for (const friendId of [...myAcceptedIds].slice(0, MAX_FRIENDS_SCANNED)) {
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

      // Not a friend yet, so how much they have answered stays private.
      const sharedQuestionsCount = 0;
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

/** Prefix/substring directory search by handle or display name for instant friend adding. */
export const searchUsers = query({
  args: { query: v.string() },
  handler: async (ctx, { query: rawQuery }) => {
    const me = await requireUser(ctx);
    const cleaned = rawQuery.trim().replace(/^@+/, '').toLowerCase();
    if (cleaned.length < 2) return [];

    const now = Date.now();
    const myRows = await myFriendships(ctx, me._id);
    const myAcceptedIds = new Set<Id<'users'>>();
    const relationByPeer = new Map<
      string,
      { rel: 'accepted' | 'pending_outgoing' | 'pending_incoming' | 'declined_recent'; updatedAt: number }
    >();

    for (const row of myRows) {
      const peerId = row.a === me._id ? row.b : row.a;
      if (row.status === 'accepted') {
        myAcceptedIds.add(peerId);
        relationByPeer.set(String(peerId), { rel: 'accepted', updatedAt: row.updatedAt });
      } else if (row.status === 'pending') {
        relationByPeer.set(String(peerId), {
          rel: row.requesterId === me._id ? 'pending_outgoing' : 'pending_incoming',
          updatedAt: row.updatedAt,
        });
      } else if (row.status === 'declined' && row.updatedAt > now - WEEK) {
        relationByPeer.set(String(peerId), { rel: 'declined_recent', updatedAt: row.updatedAt });
      }
    }

    // Map friend-of-friend mutual counts so search highlights mutual connections naturally.
    const mutualsByPeer = new Map<string, Set<Id<'users'>>>();
    for (const fid of myAcceptedIds) {
      const friendRows = await myFriendships(ctx, fid);
      for (const f of friendRows) {
        if (f.status !== 'accepted') continue;
        const candId = String(f.a === fid ? f.b : f.a);
        if (candId === String(me._id)) continue;
        let set = mutualsByPeer.get(candId);
        if (!set) {
          set = new Set<Id<'users'>>();
          mutualsByPeer.set(candId, set);
        }
        set.add(fid);
      }
    }

    const myStances = await ctx.db
      .query('stances')
      .withIndex('by_user', (q) => q.eq('userId', me._id))
      .collect();
    const myQuestionIds = new Set<string>();
    for (const s of myStances) {
      if (!s.deleted && s.choice !== null) myQuestionIds.add(s.questionId);
    }

    const allUsers = await ctx.db.query('users').collect();
    const scored: Array<{ user: Doc<'users'>; score: number; rel: 'none' | 'accepted' | 'pending_outgoing' | 'pending_incoming' }> = [];

    for (const u of allUsers) {
      if (u._id === me._id || !u.handle) continue;
      const relInfo = relationByPeer.get(String(u._id));
      if (relInfo?.rel === 'declined_recent') continue;

      const handleLower = u.handle.toLowerCase();
      const nameLower = u.displayName.toLowerCase();
      const handleMatch = handleLower.includes(cleaned);
      const nameMatch = nameLower.includes(cleaned);
      if (!handleMatch && !nameMatch) continue;

      let score = 0;
      if (handleLower === cleaned) score += 120;
      else if (handleLower.startsWith(cleaned)) score += 70;
      else if (handleMatch) score += 30;

      if (nameLower === cleaned) score += 80;
      else if (nameLower.startsWith(cleaned)) score += 45;
      else if (nameMatch) score += 20;

      const mutualCount = mutualsByPeer.get(String(u._id))?.size ?? 0;
      score += mutualCount * 15;

      scored.push({
        user: u,
        score,
        rel: relInfo ? relInfo.rel : 'none',
      });
    }

    scored.sort((a, b) => b.score - a.score || a.user.handle.localeCompare(b.user.handle));
    const top = scored.slice(0, 8);
    const friendDocs = new Map<Id<'users'>, Doc<'users'> | null>();
    const results = [];

    for (const item of top) {
      const mSet = mutualsByPeer.get(String(item.user._id));
      const mutualNames: string[] = [];
      if (mSet) {
        for (const fid of mSet) {
          if (mutualNames.length >= 2) break;
          let doc = friendDocs.get(fid);
          if (doc === undefined) {
            doc = await ctx.db.get(fid);
            friendDocs.set(fid, doc);
          }
          if (doc && doc.handle) mutualNames.push(shortMutualLabel(doc));
        }
      }
      const sharedQuestionsCount = await countSharedQuestions(ctx, item.user._id, myQuestionIds);
      results.push({
        profile: profileOf(item.user),
        relationship: item.rel,
        mutualCount: mSet?.size ?? 0,
        mutualNames,
        sharedQuestionsCount,
      });
    }

    return results;
  },
});
