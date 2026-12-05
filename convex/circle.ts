import { v } from 'convex/values';
import { query, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { areFriends, requireUser } from './rules';

export function profileOf(u: Doc<'users'>) {
  return {
    id: u._id,
    handle: u.handle,
    displayName: u.displayName,
    color: u.color,
    ...(u.avatar ? { avatar: u.avatar } : {}),
    createdAt: u.createdAt,
  };
}

export async function myFriendships(ctx: QueryCtx, me: Id<'users'>) {
  const [asA, asB] = await Promise.all([
    ctx.db.query('friendships').withIndex('by_a', (q) => q.eq('a', me)).collect(),
    ctx.db.query('friendships').withIndex('by_b', (q) => q.eq('b', me)).collect(),
  ]);
  return [...asA, ...asB];
}

/** The player, and everyone they are friends with or have an open request with. */
export const snapshot = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = (await myFriendships(ctx, me._id)).filter((f) => f.status === 'pending' || f.status === 'accepted');
    const friends = [];
    for (const f of rows) {
      const peerId = f.a === me._id ? f.b : f.a;
      const peer = await ctx.db.get(peerId);
      if (!peer || !peer.handle) continue;
      const status = f.status === 'accepted' ? 'accepted' : f.requesterId === me._id ? 'pending_outgoing' : 'pending_incoming';
      friends.push({ profile: profileOf(peer), status });
    }
    return { profile: me.handle ? profileOf(me) : null, friends };
  },
});

/** A friend's current picks. Empty for anyone who is not an accepted friend. */
export const picksOf = query({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const me = await requireUser(ctx);
    const id = ctx.db.normalizeId('users', userId);
    if (!id || !(await areFriends(ctx, me._id, id))) return [];
    const rows = await ctx.db
      .query('stances')
      .withIndex('by_user', (q) => q.eq('userId', id))
      .collect();
    return rows.filter((s) => !s.deleted && s.choice !== null).map((s) => ({ questionId: s.questionId, choice: s.choice as string }));
  },
});

/** Questions made by the player or an accepted friend. */
export const questionsOf = query({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const me = await requireUser(ctx);
    const id = ctx.db.normalizeId('users', userId);
    if (!id || !(await areFriends(ctx, me._id, id))) return [];
    const creator = await ctx.db.get(id);
    const rows = await ctx.db
      .query('customQuestions')
      .withIndex('by_creator', (q) => q.eq('creatorId', id))
      .collect();
    return rows.map((c) => ({
      id: c.qid,
      question: c.question,
      category: c.category,
      options: c.options,
      allowBoth: c.allowBoth,
      allowNeither: c.allowNeither,
      heatLevel: c.heatLevel,
      audienceTags: c.audienceTags,
      visualAssetConcept: c.visualAssetConcept,
      visualBadgeId: c.visualBadgeId,
      optionArtIds: c.optionArtIds,
      optionImages: c.optionImages,
      customImageUrl: c.customImageUrl,
      subcategory: c.subcategory,
      spice: c.spice,
      triviaReveal: c.triviaReveal,
      creatorHandle: creator?.handle ?? 'friend',
      createdAt: c.createdAt,
    }));
  },
});

/**
 * Changes whenever anything this player can see changes: their friendships, and the picks and
 * questions of themselves and their friends. Clients watch it and refetch when it moves.
 */
export const version = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await myFriendships(ctx, me._id);
    const parts = [`me:${me.rev}:${me.handle}:${me.displayName}:${me.color}:${me.avatar ?? ''}`];
    for (const f of rows) {
      parts.push(`${f._id}:${f.status}:${f.updatedAt}`);
      if (f.status === 'accepted') {
        const peer = await ctx.db.get(f.a === me._id ? f.b : f.a);
        if (peer) parts.push(`${peer._id}:${peer.rev}:${peer.displayName}:${peer.color}:${peer.avatar ?? ''}`);
      }
    }
    return parts.sort().join('|');
  },
});
