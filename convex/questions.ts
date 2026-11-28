import { v } from 'convex/values';
import { mutation } from './_generated/server';
import { CHOICE_MAX, CUSTOM_ID, refuse, requireUser } from './rules';

const IMAGE_MAX = 300_000;
const CUSTOM_ART_TOKEN = /^(obj|item):[a-z0-9-]{1,40}$/;

export const questionArg = v.object({
  id: v.string(),
  question: v.string(),
  category: v.string(),
  options: v.array(v.string()),
  allowBoth: v.boolean(),
  allowNeither: v.boolean(),
  heatLevel: v.string(),
  audienceTags: v.array(v.string()),
  visualAssetConcept: v.string(),
  visualBadgeId: v.optional(v.string()),
  optionArtIds: v.optional(v.array(v.union(v.string(), v.null()))),
  customImageUrl: v.optional(v.string()),
});

/** Saves a question the player made. Sending it again is harmless. */
export const push = mutation({
  args: { q: questionArg },
  handler: async (ctx, { q }) => {
    const me = await requireUser(ctx);
    const options = q.options.map((o) => o.trim());
    const valid =
      CUSTOM_ID.test(q.id) &&
      q.question.trim().length >= 4 &&
      q.question.length <= 180 &&
      options.length >= 2 &&
      options.length <= 4 &&
      options.every((o) => o.length >= 1 && o.length <= CHOICE_MAX) &&
      new Set(options.map((o) => o.toLowerCase())).size === options.length &&
      q.category.length <= 60 &&
      (!q.optionArtIds ||
        (q.optionArtIds.length <= options.length &&
          q.optionArtIds.every((id) => id === null || CUSTOM_ART_TOKEN.test(id)))) &&
      // Only images made in the app. An outside link would let a question track who opens it.
      (!q.customImageUrl || (q.customImageUrl.length <= IMAGE_MAX && /^data:image\/(png|jpeg|webp);base64,/.test(q.customImageUrl)));
    if (!valid) refuse('BAD_QUESTION', 'That question breaks the rules.');

    const existing = await ctx.db.query('customQuestions').withIndex('by_qid', (x) => x.eq('qid', q.id)).unique();
    if (existing) {
      if (existing.creatorId !== me._id) refuse('ID_TAKEN', 'Another question already uses that id.');
      return null;
    }
    await ctx.db.insert('customQuestions', {
      qid: q.id,
      creatorId: me._id,
      question: q.question.trim(),
      category: q.category,
      options,
      allowBoth: q.allowBoth,
      allowNeither: q.allowNeither,
      heatLevel: ['Chill', 'Debate', 'War Zone'].includes(q.heatLevel) ? q.heatLevel : 'Debate',
      audienceTags: q.audienceTags.slice(0, 6).map((t) => t.slice(0, 40)),
      visualAssetConcept: q.visualAssetConcept.slice(0, 200),
      visualBadgeId: q.visualBadgeId?.slice(0, 60),
      ...(q.optionArtIds !== undefined ? { optionArtIds: q.optionArtIds } : {}),
      customImageUrl: q.customImageUrl,
      createdAt: Date.now(),
    });
    await ctx.db.patch(me._id, { rev: me.rev + 1 });
    return null;
  },
});

export const remove = mutation({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const me = await requireUser(ctx);
    if (!CUSTOM_ID.test(id)) refuse('BAD_ID', 'Invalid question id.');

    const existing = await ctx.db.query('customQuestions').withIndex('by_qid', (x) => x.eq('qid', id)).unique();
    if (!existing) return { removed: false };
    if (existing.creatorId !== me._id) refuse('NOT_OWNER', 'Only the creator can delete this question.');

    await ctx.db.delete(existing._id);
    const myStance = await ctx.db
      .query('stances')
      .withIndex('by_user_question', (q) => q.eq('userId', me._id).eq('questionId', id))
      .unique();
    if (myStance && !myStance.deleted) {
      const now = Date.now();
      await ctx.db.patch(myStance._id, {
        choice: null,
        deleted: true,
        at: Math.max(now, myStance.at + 1),
        updatedAt: now,
      });
    }
    await ctx.db.patch(me._id, { rev: me.rev + 1 });
    return { removed: true };
  },
});
