import { v } from 'convex/values';
import { internal } from './_generated/api';
import { mutation } from './_generated/server';
import { CHOICE_MAX, CUSTOM_ID, refuse, requireUser, SIDE_IMAGE_MAX, TOTAL_IMAGE_MAX } from './rules';

const DATA_IMAGE_URL = /^data:image\/(png|jpeg|webp);base64,/;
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
  optionImages: v.optional(v.array(v.union(v.string(), v.null()))),
  customImageUrl: v.optional(v.string()),
  subcategory: v.optional(v.string()),
  spice: v.optional(v.union(v.literal(1), v.literal(2), v.literal(3))),
  triviaReveal: v.optional(v.union(v.string(), v.null())),
});

/** Saves a question the player made. Sending it again is harmless. */
export const push = mutation({
  args: { q: questionArg },
  handler: async (ctx, { q }) => {
    const me = await requireUser(ctx);
    const options = q.options.map((o) => o.trim());
    const sideImagesLength = (q.optionImages ?? []).reduce((sum, img) => sum + (img ? img.length : 0), 0);
    const totalImagesLength = (q.customImageUrl?.length ?? 0) + sideImagesLength;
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
      (!q.optionImages ||
        (q.optionImages.length <= options.length &&
          q.optionImages.every((img) => img === null || (DATA_IMAGE_URL.test(img) && img.length <= SIDE_IMAGE_MAX)))) &&
      // Only images made in the app. An outside link would let a question track who opens it.
      (!q.customImageUrl || DATA_IMAGE_URL.test(q.customImageUrl)) &&
      totalImagesLength <= TOTAL_IMAGE_MAX;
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
      ...(q.optionImages !== undefined ? { optionImages: q.optionImages } : {}),
      customImageUrl: q.customImageUrl,
      ...(q.subcategory ? { subcategory: q.subcategory.slice(0, 60) } : {}),
      ...(q.spice !== undefined ? { spice: q.spice } : {}),
      ...(q.triviaReveal !== undefined ? { triviaReveal: q.triviaReveal ? q.triviaReveal.slice(0, 280) : null } : {}),
      createdAt: Date.now(),
    });
    // Tell friends on Telegram, at most once an hour so a burst of new questions is one ping.
    const now = Date.now();
    if (!me.lastQuestionPingAt || now - me.lastQuestionPingAt > 60 * 60 * 1000) {
      await ctx.db.patch(me._id, { rev: me.rev + 1, lastQuestionPingAt: now });
      await ctx.scheduler.runAfter(0, internal.bot.notifyNewQuestion, { creatorId: me._id, qid: q.id, question: q.question.trim().slice(0, 140) });
    } else {
      await ctx.db.patch(me._id, { rev: me.rev + 1 });
    }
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
    const myStacks = await ctx.db
      .query('customStacks')
      .withIndex('by_creator', (q) => q.eq('creatorId', me._id))
      .collect();
    const cascadeNow = Date.now();
    for (const stack of myStacks) {
      if (!stack.questionIds.includes(id)) continue;
      const nextIds = stack.questionIds.filter((qid) => qid !== id);
      if (nextIds.length === 0) {
        await ctx.db.delete(stack._id);
      } else {
        await ctx.db.patch(stack._id, { questionIds: nextIds, updatedAt: cascadeNow });
      }
    }
    await ctx.db.patch(me._id, { rev: me.rev + 1 });
    return { removed: true };
  },
});
