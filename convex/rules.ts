import { ConvexError } from 'convex/values';
import { getAuthUserId } from '@convex-dev/auth/server';
import type { MutationCtx, QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';

/** The same limits the app checks, enforced again here because clients can't be trusted. */
export const HANDLE = /^[a-z0-9_]{3,24}$/;
export const QUESTION_ID = /^(Q[0-9]{3}|C[0-9A-Z]{4,32})$/;
export const CUSTOM_ID = /^C[0-9A-Z]{4,32}$/;
export const STACK_ID = /^S[0-9A-Z]{4,32}$/;
export const STACK_NAME_MIN = 2;
export const STACK_NAME_MAX = 48;
export const STACK_MIN_CARDS = 2;
export const STACK_MAX_CARDS = 15;
export const SIDE_IMAGE_MAX = 90_000;
export const TOTAL_IMAGE_MAX = 300_000;
export const COLOR = /^#[0-9A-Fa-f]{6}$/;
export const AVATAR_SPEC = /^(thumbs|bottts|lorelei|pixel):[a-z0-9_-]{1,24}$/;
export const RELEASE_ID = /^[a-z0-9_-]{3,40}$/;
export const CURRENT_RELEASE_ID = 'stacks_v2_2026_11';
export const CHOICE_MAX = 120;
export const BATCH_MAX = 200;

/** A request the server will refuse every time; clients stop retrying it. */
export function refuse(code: string, message: string): never {
  throw new ConvexError({ code, message, permanent: true });
}

export async function requireUser(ctx: QueryCtx | MutationCtx): Promise<Doc<'users'>> {
  const id = await getAuthUserId(ctx);
  if (id === null) throw new ConvexError({ code: 'NOT_SIGNED_IN', message: 'Sign in first.' });
  const user = await ctx.db.get(id);
  if (!user) throw new ConvexError({ code: 'NOT_SIGNED_IN', message: 'Sign in first.' });
  return user;
}

export function pairKey(x: Id<'users'>, y: Id<'users'>): [Id<'users'>, Id<'users'>] {
  return x < y ? [x, y] : [y, x];
}

export async function friendshipOf(ctx: QueryCtx | MutationCtx, x: Id<'users'>, y: Id<'users'>) {
  const [a, b] = pairKey(x, y);
  return ctx.db
    .query('friendships')
    .withIndex('by_pair', (q) => q.eq('a', a).eq('b', b))
    .unique();
}

export async function areFriends(ctx: QueryCtx | MutationCtx, x: Id<'users'>, y: Id<'users'>) {
  if (x === y) return true;
  return (await friendshipOf(ctx, x, y))?.status === 'accepted';
}

export function cleanText(s: string, max: number) {
  return s.trim().slice(0, max);
}
