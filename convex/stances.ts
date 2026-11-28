import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { BATCH_MAX, CHOICE_MAX, QUESTION_ID, refuse, requireUser } from './rules';

const row = v.object({
  questionId: v.string(),
  choice: v.union(v.string(), v.null()),
  deleted: v.boolean(),
  at: v.number(),
});

/** The server's clock. A mutation, so it is never served from a cache. */
export const serverNow = mutation({
  args: {},
  handler: async () => Date.now(),
});

/**
 * Stores a batch of picks. For each question the newest pick wins, judged by `at`. Malformed
 * rows are skipped, not fatal, so one bad row never blocks the rest. Returns the stored row for
 * every question the batch named that the player has. Runs as one transaction.
 */
export const push = mutation({
  args: { rows: v.array(row), expectedUser: v.string() },
  handler: async (ctx, { rows, expectedUser }) => {
    const user = await requireUser(ctx);
    // A tab still holding another account's picks must not write them into this account.
    if (user._id !== expectedUser) refuse('WRONG_ACCOUNT', 'Signed in as a different account.');
    if (rows.length > BATCH_MAX) refuse('BAD_BATCH', 'Too many picks at once.');
    const now = Date.now();
    let changed = false;
    for (const r of rows) {
      const ok =
        QUESTION_ID.test(r.questionId) &&
        Number.isFinite(r.at) &&
        (r.deleted ? true : typeof r.choice === 'string' && r.choice.trim().length > 0 && r.choice.length <= CHOICE_MAX);
      if (!ok) continue;
      const at = Math.min(r.at, now);
      const choice = r.deleted ? null : r.choice;
      const existing = await ctx.db
        .query('stances')
        .withIndex('by_user_question', (q) => q.eq('userId', user._id).eq('questionId', r.questionId))
        .unique();
      if (!existing) {
        await ctx.db.insert('stances', { userId: user._id, questionId: r.questionId, choice, deleted: r.deleted, at, updatedAt: now });
        changed = true;
      } else if (existing.at < at) {
        await ctx.db.patch(existing._id, { choice, deleted: r.deleted, at, updatedAt: now });
        changed = true;
      }
    }
    if (changed) await ctx.db.patch(user._id, { rev: user.rev + 1, lastActiveAt: now });

    const out = [];
    for (const id of new Set(rows.map((r) => r.questionId))) {
      const s = await ctx.db
        .query('stances')
        .withIndex('by_user_question', (q) => q.eq('userId', user._id).eq('questionId', id))
        .unique();
      if (s) out.push({ questionId: s.questionId, choice: s.choice, deleted: s.deleted, at: s.at });
    }
    return out;
  },
});

/** All of the signed-in player's picks, removed ones included. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const rows = await ctx.db
      .query('stances')
      .withIndex('by_user', (q) => q.eq('userId', user._id))
      .collect();
    return rows.map((s) => ({ questionId: s.questionId, choice: s.choice, deleted: s.deleted, at: s.at }));
  },
});
