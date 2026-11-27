import { v } from 'convex/values';
import { mutation } from './_generated/server';
import { components } from './_generated/api';
import { HANDLE, requireUser } from './rules';

/**
 * Recovery codes: accounts have no email, so a code shown once at sign-up is the way back in
 * after a forgotten password. Only a hash is stored.
 */

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I mix-ups
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return chars.match(/.{4}/g)!.join('-'); // 20 characters, about 100 bits
}

/** Uppercase, no spaces or dashes, so typing it slightly differently still works. */
function normalize(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function hash(code: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`stance-recovery:${normalize(code)}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Makes a new recovery code for the signed-in player (the old one stops working) and returns it once. */
export const createCode = mutation({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const code = newCode();
    await ctx.db.patch(me._id, { recoveryHash: await hash(code), recoveryFails: 0, recoveryLockedUntil: undefined });
    return code;
  },
});

/**
 * Sets a new password using the recovery code. After 5 wrong codes the account's recovery is
 * locked for 15 minutes. On success the code is used up and a new one is returned.
 */
export const resetPassword = mutation({
  args: { handle: v.string(), code: v.string(), newPassword: v.string() },
  handler: async (ctx, { handle, code, newPassword }) => {
    const clean = handle.trim().replace(/^@+/, '').toLowerCase();
    const fail = { ok: false as const, error: 'That handle and code do not match.' };
    if (!HANDLE.test(clean)) return fail;
    const user = await ctx.db.query('users').withIndex('by_handle', (q) => q.eq('handle', clean)).unique();
    if (!user || !user.recoveryHash) return fail;
    const now = Date.now();
    if (user.recoveryLockedUntil && user.recoveryLockedUntil > now) {
      return { ok: false as const, error: `Too many wrong codes. Try again in ${Math.ceil((user.recoveryLockedUntil - now) / 60000)} min.` };
    }
    if ((await hash(code)) !== user.recoveryHash) {
      const fails = (user.recoveryFails ?? 0) + 1;
      await ctx.db.patch(user._id, fails >= MAX_FAILS ? { recoveryFails: 0, recoveryLockedUntil: now + LOCK_MS } : { recoveryFails: fails });
      return fail;
    }
    const set = await ctx.runMutation(components.authPassword.public._internal_dangerous_setPassword, {
      userId: user._id,
      password: newPassword,
      minimumLength: 10,
    });
    if (!set.success) return { ok: false as const, error: set.userError.error };
    const next = newCode();
    await ctx.db.patch(user._id, { recoveryHash: await hash(next), recoveryFails: 0, recoveryLockedUntil: undefined });
    return { ok: true as const, newCode: next };
  },
});
