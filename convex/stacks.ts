import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import {
  QUESTION_ID,
  refuse,
  requireUser,
  STACK_ID,
  STACK_MAX_CARDS,
  STACK_MIN_CARDS,
  STACK_NAME_MAX,
  STACK_NAME_MIN,
} from './rules';

export const stackArg = v.object({
  id: v.string(),
  name: v.string(),
  questionIds: v.array(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
});

/** Creates or updates a player's custom stack using LWW on updatedAt. */
export const upsert = mutation({
  args: { stack: stackArg },
  handler: async (ctx, { stack }) => {
    const me = await requireUser(ctx);
    const trimmedName = stack.name.trim();
    const cleanIds = [...new Set(stack.questionIds)];
    const valid =
      STACK_ID.test(stack.id) &&
      trimmedName.length >= STACK_NAME_MIN &&
      trimmedName.length <= STACK_NAME_MAX &&
      cleanIds.length >= STACK_MIN_CARDS &&
      cleanIds.length <= STACK_MAX_CARDS &&
      cleanIds.every((id) => QUESTION_ID.test(id)) &&
      Number.isFinite(stack.createdAt) &&
      Number.isFinite(stack.updatedAt);
    if (!valid) refuse('BAD_STACK', 'That stack breaks the rules.');

    const existing = await ctx.db.query('customStacks').withIndex('by_sid', (x) => x.eq('sid', stack.id)).unique();
    if (existing) {
      if (existing.creatorId !== me._id) refuse('ID_TAKEN', 'Another stack already uses that id.');
      if (stack.updatedAt >= existing.updatedAt) {
        await ctx.db.patch(existing._id, {
          name: trimmedName,
          questionIds: cleanIds,
          updatedAt: stack.updatedAt,
        });
        await ctx.db.patch(me._id, { rev: me.rev + 1 });
      }
      return null;
    }

    await ctx.db.insert('customStacks', {
      sid: stack.id,
      creatorId: me._id,
      name: trimmedName,
      questionIds: cleanIds,
      createdAt: stack.createdAt,
      updatedAt: stack.updatedAt,
    });
    await ctx.db.patch(me._id, { rev: me.rev + 1 });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const me = await requireUser(ctx);
    if (!STACK_ID.test(id)) refuse('BAD_ID', 'Invalid stack id.');

    const existing = await ctx.db.query('customStacks').withIndex('by_sid', (x) => x.eq('sid', id)).unique();
    if (!existing) return { removed: false };
    if (existing.creatorId !== me._id) refuse('NOT_OWNER', 'Only the creator can delete this stack.');

    await ctx.db.delete(existing._id);
    await ctx.db.patch(me._id, { rev: me.rev + 1 });
    return { removed: true };
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await ctx.db
      .query('customStacks')
      .withIndex('by_creator', (q) => q.eq('creatorId', me._id))
      .collect();
    return rows.map((s) => ({
      id: s.sid,
      name: s.name,
      questionIds: s.questionIds,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    }));
  },
});
