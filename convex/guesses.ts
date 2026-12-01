import { v } from 'convex/values';
import { internal } from './_generated/api';
import { mutation, query } from './_generated/server';
import { profileOf } from './circle';
import { areFriends, requireUser } from './rules';

const MAX_PICKS = 15;
/** One Telegram ping per guesser and friend per minute, so instant retries don't double-ping. */
const PING_COOLDOWN_MS = 60 * 1000;

/**
 * Saves a finished guess round. The score is worked out here from the friend's real picks, so a
 * client can't claim a score it didn't earn. The friend is told in the app and on Telegram.
 */
export const submit = mutation({
  args: {
    targetId: v.id('users'),
    guesses: v.array(v.object({ questionId: v.string(), guess: v.string() })),
  },
  handler: async (ctx, { targetId, guesses }) => {
    const me = await requireUser(ctx);
    if (targetId === me._id) throw new Error('U cannot guess urself.');
    if (!(await areFriends(ctx, me._id, targetId))) throw new Error('Only friends can guess each other.');
    if (guesses.length === 0 || guesses.length > MAX_PICKS) throw new Error('Bad round.');

    const picks = [];
    for (const g of guesses) {
      const row = await ctx.db
        .query('stances')
        .withIndex('by_user_question', (q) => q.eq('userId', targetId).eq('questionId', g.questionId))
        .unique();
      if (!row || row.deleted || row.choice === null) continue;
      picks.push({ questionId: g.questionId, guess: g.guess.slice(0, 80), actual: row.choice });
    }
    if (picks.length === 0) return null;
    const score = picks.filter((p) => p.guess === p.actual).length;
    const now = Date.now();

    const last = await ctx.db
      .query('guessResults')
      .withIndex('by_guesser_target', (q) => q.eq('guesserId', me._id).eq('targetId', targetId))
      .order('desc')
      .first();

    const id = await ctx.db.insert('guessResults', {
      guesserId: me._id,
      targetId,
      score,
      total: picks.length,
      picks,
      createdAt: now,
    });
    if (!last || now - last.createdAt > PING_COOLDOWN_MS) {
      await ctx.scheduler.runAfter(0, internal.bot.notifyGuessResult, { resultId: id });
    }
    return { score, total: picks.length };
  },
});

/** Rounds friends played about me, newest first, for the in-app inbox. */
export const aboutMe = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx).catch(() => null);
    if (!me) return [];
    const rows = await ctx.db
      .query('guessResults')
      .withIndex('by_target', (q) => q.eq('targetId', me._id))
      .order('desc')
      .take(20);
    const out = [];
    for (const r of rows) {
      const g = await ctx.db.get(r.guesserId);
      if (!g || !g.handle) continue;
      out.push({ id: r._id, guesser: profileOf(g), score: r.score, total: r.total, picks: r.picks, createdAt: r.createdAt, seen: Boolean(r.seenAt) });
    }
    return out;
  },
});

export const markSeen = mutation({
  args: { ids: v.array(v.id('guessResults')) },
  handler: async (ctx, { ids }) => {
    const me = await requireUser(ctx);
    const now = Date.now();
    for (const id of ids.slice(0, 50)) {
      const r = await ctx.db.get(id);
      if (r && r.targetId === me._id && !r.seenAt) await ctx.db.patch(id, { seenAt: now });
    }
  },
});
