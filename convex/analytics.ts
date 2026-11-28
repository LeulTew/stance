import { getAuthUserId } from '@convex-dev/auth/server';
import { v } from 'convex/values';
import { internalQuery, mutation } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { CATEGORY_TOTALS, QUESTION_META } from './questionMeta';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;
const ALLOWED_EVENT_KINDS = new Set(['app_open', 'share_click', 'install_prompt']);

/** Records a lightweight, privacy-safe usage/surface ping and refreshes user activity timestamps. */
export const trackEvent = mutation({
  args: {
    kind: v.string(),
    surface: v.union(v.literal('web'), v.literal('pwa'), v.literal('tma')),
  },
  handler: async (ctx, { kind, surface }) => {
    if (!ALLOWED_EVENT_KINDS.has(kind)) return null;
    const now = Date.now();
    const userId = await getAuthUserId(ctx);
    await ctx.db.insert('telemetryEvents', {
      kind,
      surface,
      ...(userId ? { userId } : {}),
      at: now,
    });
    if (userId) {
      const user = await ctx.db.get(userId);
      if (user) {
        await ctx.db.patch(userId, { lastActiveAt: now, lastSurface: surface });
      }
    }
    return null;
  },
});

/** Computes a player's category bars, friend match table, and standout split for Telegram stats cards. */
export const computePlayerStatsPayload = internalQuery({
  args: { userId: v.id('users') },
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get(userId);
    if (!user || !user.handle) return null;

    const now = Date.now();
    const weekAgo = now - SEVEN_DAYS_MS;

    const myStanceRows = await ctx.db
      .query('stances')
      .withIndex('by_user', (q) => q.eq('userId', user._id))
      .collect();
    const myActive = myStanceRows.filter((s) => !s.deleted && s.choice !== null);
    const myMap = new Map<string, string>();
    let weekPicks = 0;
    const catCounts = new Map<string, number>();

    for (const s of myActive) {
      myMap.set(s.questionId, s.choice as string);
      if (s.at >= weekAgo) weekPicks += 1;
      const meta = QUESTION_META[s.questionId];
      const cat = meta?.category ?? 'Custom & Bonus';
      catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
    }

    const categories = Array.from(catCounts.entries())
      .map(([name, count]) => ({
        name,
        count,
        total: CATEGORY_TOTALS[name] ?? count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const [asA, asB] = await Promise.all([
      ctx.db.query('friendships').withIndex('by_a', (q) => q.eq('a', user._id)).collect(),
      ctx.db.query('friendships').withIndex('by_b', (q) => q.eq('b', user._id)).collect(),
    ]);
    const accepted = [...asA, ...asB].filter((f) => f.status === 'accepted');

    const friendRows: Array<{
      handle: string;
      displayName: string;
      shared: number;
      matchPct: number;
      splitExample?: { question: string; myChoice: string; friendChoice: string };
      sameExample?: { question: string; myChoice: string; friendChoice: string };
    }> = [];

    for (const f of accepted) {
      const peerId: Id<'users'> = f.a === user._id ? f.b : f.a;
      const peer = await ctx.db.get(peerId);
      if (!peer || !peer.handle) continue;

      const peerStances = await ctx.db
        .query('stances')
        .withIndex('by_user', (q) => q.eq('userId', peer._id))
        .collect();
      let shared = 0;
      let agreed = 0;
      let splitExample: { question: string; myChoice: string; friendChoice: string } | undefined;
      let sameExample: { question: string; myChoice: string; friendChoice: string } | undefined;

      for (const ps of peerStances) {
        if (ps.deleted || ps.choice === null) continue;
        const mine = myMap.get(ps.questionId);
        if (!mine) continue;
        shared += 1;
        const meta = QUESTION_META[ps.questionId];
        if (mine === ps.choice) {
          agreed += 1;
          if (!sameExample && meta) {
            sameExample = { question: meta.question, myChoice: mine, friendChoice: ps.choice };
          }
        } else if (!splitExample && meta) {
          splitExample = { question: meta.question, myChoice: mine, friendChoice: ps.choice };
        }
      }

      if (shared > 0) {
        friendRows.push({
          handle: peer.handle,
          displayName: peer.displayName || peer.handle,
          shared,
          matchPct: Math.round((agreed / shared) * 100),
          splitExample,
          sameExample,
        });
      }
    }

    friendRows.sort((a, b) => b.shared - a.shared || b.matchPct - a.matchPct);
    const topSplit = friendRows.find((r) => r.splitExample);
    const topSame = friendRows.find((r) => r.sameExample);
    const highlight = topSplit?.splitExample
      ? { kind: 'split', friendHandle: topSplit.handle, ...topSplit.splitExample }
      : topSame?.sameExample
        ? { kind: 'match', friendHandle: topSame.handle, ...topSame.sameExample }
        : null;

    return {
      kind: 'player_digest' as const,
      handle: user.handle,
      displayName: user.displayName || user.handle,
      totalPicks: myActive.length,
      weekPicks,
      friendCount: accepted.length,
      categories,
      friends: friendRows.slice(0, 5).map(({ handle, displayName, shared, matchPct }) => ({
        handle,
        displayName,
        shared,
        matchPct,
      })),
      highlight,
    };
  },
});

/** Aggregates owner-only usage, surface split, retention, and activation funnel metrics. */
export const computeOwnerUsageReport = internalQuery({
  args: { periodLabel: v.optional(v.string()) },
  handler: async (ctx, { periodLabel }) => {
    const now = Date.now();
    const dayAgo = now - ONE_DAY_MS;
    const weekAgo = now - SEVEN_DAYS_MS;

    const allUsers = (await ctx.db.query('users').collect()).filter((u) => Boolean(u.handle));
    const allStances = await ctx.db.query('stances').collect();
    const allFriendships = await ctx.db.query('friendships').collect();
    const recentEvents = await ctx.db
      .query('telemetryEvents')
      .withIndex('by_at', (q) => q.gte('at', weekAgo))
      .collect();

    const activeStances = allStances.filter((s) => !s.deleted && s.choice !== null);
    const userPickCount = new Map<string, number>();
    const catPickCount = new Map<string, number>();
    const active24hUsers = new Set<string>();
    const active7dUsers = new Set<string>();
    let picks24h = 0;
    let picks7d = 0;

    for (const s of activeStances) {
      const uid = String(s.userId);
      userPickCount.set(uid, (userPickCount.get(uid) ?? 0) + 1);
      if (s.updatedAt >= dayAgo) {
        picks24h += 1;
        active24hUsers.add(uid);
      }
      if (s.updatedAt >= weekAgo) {
        picks7d += 1;
        active7dUsers.add(uid);
      }
      const cat = QUESTION_META[s.questionId]?.category ?? 'Custom & Bonus';
      catPickCount.set(cat, (catPickCount.get(cat) ?? 0) + 1);
    }

    for (const e of recentEvents) {
      if (e.userId) {
        const uid = String(e.userId);
        active7dUsers.add(uid);
        if (e.at >= dayAgo) active24hUsers.add(uid);
      }
    }

    const acceptedFriendships = allFriendships.filter((f) => f.status === 'accepted');
    const usersWithFriend = new Set<string>();
    for (const f of acceptedFriendships) {
      usersWithFriend.add(String(f.a));
      usersWithFriend.add(String(f.b));
    }

    let newUsers24h = 0;
    let newUsers7d = 0;
    let telegramLinkedUsers = 0;
    let dualSurfaceUsers = 0;
    let pickedOne = 0;
    let pickedFifteen = 0;
    let hasFriend = 0;
    const surfaces = { tma: 0, pwa: 0, web: 0 };

    for (const u of allUsers) {
      const uid = String(u._id);
      if (u.createdAt >= dayAgo) newUsers24h += 1;
      if (u.createdAt >= weekAgo) newUsers7d += 1;
      if (u.telegramId) {
        telegramLinkedUsers += 1;
        if (u.hasPassword !== false) dualSurfaceUsers += 1;
      }
      if (u.lastActiveAt && u.lastActiveAt >= dayAgo) active24hUsers.add(uid);
      if (u.lastActiveAt && u.lastActiveAt >= weekAgo) active7dUsers.add(uid);

      const surf = u.lastSurface ?? (u.telegramId ? 'tma' : 'web');
      surfaces[surf] += 1;

      const pc = userPickCount.get(uid) ?? 0;
      if (pc >= 1) pickedOne += 1;
      if (pc >= 15) pickedFifteen += 1;
      if (usersWithFriend.has(uid)) hasFriend += 1;
    }

    const topCategories = Array.from(catPickCount.entries())
      .map(([name, picks]) => ({ name, picks }))
      .sort((a, b) => b.picks - a.picks)
      .slice(0, 4);

    return {
      kind: 'owner_report' as const,
      periodLabel: periodLabel ?? 'DAILY PULSE',
      totalUsers: allUsers.length,
      dau: active24hUsers.size,
      wau: active7dUsers.size,
      totalPicks: activeStances.length,
      picks24h,
      picks7d,
      newUsers24h,
      newUsers7d,
      acceptedFriendships: acceptedFriendships.length,
      telegramLinkedUsers,
      dualSurfaceUsers,
      surfaces,
      funnel: {
        signedUp: allUsers.length,
        pickedOne,
        pickedFifteen,
        hasFriend,
      },
      topCategories,
      events7d: recentEvents.length,
    };
  },
});
