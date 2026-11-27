import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { refuse, requireUser } from './rules';

const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes
const CODE_LENGTH = 9; // about 52 bits: not practical to guess
const PAYLOAD_MAX = 20_000;
const PER_HOUR = 60;

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Stores a challenge link's contents and returns a short code for `/v/<code>`. The payload is
 * the same compressed text the long link carries, so nothing new is revealed by storing it.
 */
export const create = mutation({
  args: { payload: v.string() },
  handler: async (ctx, { payload }) => {
    const me = await requireUser(ctx);
    if (payload.length === 0 || payload.length > PAYLOAD_MAX || !/^[A-Za-z0-9+\-$]+$/.test(payload)) {
      refuse('BAD_LINK', 'That link can not be shortened.');
    }
    const hash = await sha256(payload);
    const same = await ctx.db
      .query('challenges')
      .withIndex('by_creator_hash', (q) => q.eq('creatorId', me._id).eq('hash', hash))
      .first();
    if (same) return same.code;

    const hourAgo = Date.now() - 60 * 60 * 1000;
    const recent = await ctx.db
      .query('challenges')
      .withIndex('by_creator', (q) => q.eq('creatorId', me._id))
      .order('desc')
      .take(PER_HOUR);
    if (recent.length >= PER_HOUR && recent[recent.length - 1].createdAt > hourAgo) {
      refuse('TOO_MANY', 'Too many links this hour. Try again later.');
    }

    for (let i = 0; i < 5; i++) {
      const code = newCode();
      const taken = await ctx.db.query('challenges').withIndex('by_code', (q) => q.eq('code', code)).first();
      if (taken) continue;
      await ctx.db.insert('challenges', { code, creatorId: me._id, hash, payload, createdAt: Date.now() });
      return code;
    }
    throw new Error('Could not make a short link. Try again.');
  },
});

/**
 * The challenge behind a short code, or null. Open to anyone with the code, like the long link
 * it replaces, so it also works while a just-opened app is still signing in.
 */
export const get = query({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    if (!/^[A-Za-z0-9]{9}$/.test(code)) return null;
    const row = await ctx.db.query('challenges').withIndex('by_code', (q) => q.eq('code', code)).first();
    return row ? row.payload : null;
  },
});
