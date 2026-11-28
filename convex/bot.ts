import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalAction, internalMutation, internalQuery } from './_generated/server';

const APP_URL = 'https://where-u-stand.vercel.app';
const DEFAULT_RENDER_URL = `${APP_URL}/api/render-stats`;
const DIGEST_COOLDOWN_MS = 6 * 24 * 60 * 60 * 1000;

function readEnv(key: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return (proc?.env?.[key] ?? '').trim();
}

export const getUserByTelegramId = internalQuery({
  args: { telegramId: v.string() },
  handler: async (ctx, { telegramId }) => {
    return ctx.db
      .query('users')
      .withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId))
      .unique();
  },
});

export const listDigestCandidates = internalQuery({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - DIGEST_COOLDOWN_MS;
    const users = await ctx.db.query('users').collect();
    return users
      .filter(
        (u) =>
          Boolean(u.handle) &&
          Boolean(u.telegramId) &&
          !u.botDigestOptOut &&
          (!u.lastDigestSentAt || u.lastDigestSentAt < cutoff)
      )
      .map((u) => ({ userId: u._id, telegramId: u.telegramId as string, handle: u.handle }));
  },
});

export const markDigestSent = internalMutation({
  args: { userId: v.id('users'), at: v.number() },
  handler: async (ctx, { userId, at }) => {
    await ctx.db.patch(userId, { lastDigestSentAt: at });
  },
});

export const setDigestOptOutByTelegramId = internalMutation({
  args: { telegramId: v.string(), optOut: v.boolean() },
  handler: async (ctx, { telegramId, optOut }) => {
    const u = await ctx.db
      .query('users')
      .withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId))
      .unique();
    if (!u) return null;
    await ctx.db.patch(u._id, { botDigestOptOut: optOut });
    return u.handle;
  },
});

async function renderCardPng(payload: Record<string, unknown>): Promise<Uint8Array | null> {
  const url = readEnv('BOT_RENDER_URL') || DEFAULT_RENDER_URL;
  const secret = readEnv('BOT_RENDER_SECRET');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (secret) headers['Authorization'] = `Bearer ${secret}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}

async function tgSendMessage(botToken: string, chatId: string, text: string, withOpenButton = true): Promise<boolean> {
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
  };
  if (withOpenButton) {
    body.reply_markup = {
      inline_keyboard: [[{ text: 'Open Stance', web_app: { url: APP_URL } }]],
    };
  }
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.ok;
}

async function tgSendPhoto(botToken: string, chatId: string, pngBytes: Uint8Array, caption: string): Promise<boolean> {
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption);
  form.append(
    'reply_markup',
    JSON.stringify({
      inline_keyboard: [[{ text: 'Open Stance', web_app: { url: APP_URL } }]],
    })
  );
  const copy = new Uint8Array(pngBytes.byteLength);
  copy.set(pngBytes);
  form.append('photo', new Blob([copy.buffer], { type: 'image/png' }), 'stance-stats.png');

  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
    method: 'POST',
    body: form,
  });
  return res.ok;
}

function formatPlayerTextFallback(p: {
  handle: string;
  totalPicks: number;
  weekPicks: number;
  friendCount: number;
  friends: Array<{ handle: string; shared: number; matchPct: number }>;
}): string {
  const lines = [`Stance Pulse for @${p.handle}`, `${p.totalPicks} picks (+${p.weekPicks} this week) · ${p.friendCount} friends`];
  if (p.friends.length > 0) {
    lines.push('', 'Friend match:');
    for (const f of p.friends) {
      lines.push(`• @${f.handle}: ${f.matchPct}% (${f.shared} shared)`);
    }
  }
  return lines.join('\n');
}

export const sendPlayerStatsToChat = internalAction({
  args: { userId: v.id('users'), chatId: v.string(), markDigest: v.boolean() },
  handler: async (ctx, { userId, chatId, markDigest }): Promise<boolean> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (!botToken) return false;

    const payload = await ctx.runQuery(internal.analytics.computePlayerStatsPayload, { userId });
    if (!payload) return false;
    if (markDigest && payload.totalPicks === 0 && payload.friendCount === 0) return false;

    const caption =
      payload.friends.length > 0
        ? `@${payload.handle} · ${payload.totalPicks} picks · Top match: @${payload.friends[0].handle} (${payload.friends[0].matchPct}%). /mute to pause weekly stats.`
        : `@${payload.handle} · ${payload.totalPicks} picks · Invite friends on Stance to compare stances. /mute to pause weekly stats.`;

    const png = await renderCardPng(payload as unknown as Record<string, unknown>);
    const sent = png
      ? await tgSendPhoto(botToken, chatId, png, caption)
      : await tgSendMessage(botToken, chatId, formatPlayerTextFallback(payload));

    if (sent && markDigest) {
      await ctx.runMutation(internal.bot.markDigestSent, { userId, at: Date.now() });
    }
    return sent;
  },
});

export const sendOwnerReport = internalAction({
  args: { chatId: v.optional(v.string()), periodLabel: v.optional(v.string()) },
  handler: async (ctx, { chatId, periodLabel }): Promise<boolean> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    const ownerChatId = (chatId ?? readEnv('OWNER_TELEGRAM_ID')).trim();
    if (!botToken || !ownerChatId) return false;

    const report = await ctx.runQuery(internal.analytics.computeOwnerUsageReport, {
      periodLabel: periodLabel ?? 'DAILY PULSE',
    });

    const summary = [
      `Stance Usage (${report.periodLabel})`,
      `Users: ${report.totalUsers} (+${report.newUsers24h} 24h / +${report.newUsers7d} 7d)`,
      `DAU: ${report.dau} · WAU: ${report.wau} · Friends: ${report.acceptedFriendships}`,
      `Picks: ${report.totalPicks} (+${report.picks24h} 24h / +${report.picks7d} 7d)`,
      `Surfaces — TG: ${report.surfaces.tma} · PWA: ${report.surfaces.pwa} · Web: ${report.surfaces.web}`,
    ].join('\n');

    const png = await renderCardPng(report as unknown as Record<string, unknown>);
    if (png) {
      const ok = await tgSendPhoto(botToken, ownerChatId, png, summary);
      if (ok) return true;
    }
    return tgSendMessage(botToken, ownerChatId, summary);
  },
});

export const runWeeklyDigests = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const candidates = await ctx.runQuery(internal.bot.listDigestCandidates, {});
    for (const c of candidates) {
      await ctx.runAction(internal.bot.sendPlayerStatsToChat, {
        userId: c.userId,
        chatId: c.telegramId,
        markDigest: true,
      });
    }
  },
});

export const runDailyOwnerReport = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    await ctx.runAction(internal.bot.sendOwnerReport, { periodLabel: 'DAILY PULSE' });
  },
});

export const handleTelegramUpdate = internalAction({
  args: { update: v.any() },
  handler: async (ctx, { update }): Promise<void> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (!botToken) return;

    const msg = (update as { message?: { text?: string; chat?: { id?: number | string }; from?: { id?: number | string } } })?.message;
    const text = (msg?.text ?? '').trim();
    const chatId = msg?.chat?.id !== undefined ? String(msg.chat.id) : '';
    const fromId = msg?.from?.id !== undefined ? String(msg.from.id) : chatId;
    if (!chatId || !text) return;

    const cmd = text.split(/\s+/)[0].toLowerCase().split('@')[0];
    const ownerId = readEnv('OWNER_TELEGRAM_ID');

    if (cmd === '/start') {
      await tgSendMessage(
        botToken,
        chatId,
        'Welcome to Stance.\n\n• Tap Open Stance below to play decks and add friends.\n• /stats — get ur live friend match & category diagram\n• /mute or /unmute — toggle weekly Telegram stats'
      );
      return;
    }

    if (cmd === '/stats' || cmd === '/friends') {
      const user = await ctx.runQuery(internal.bot.getUserByTelegramId, { telegramId: fromId });
      if (!user || !user.handle) {
        await tgSendMessage(botToken, chatId, 'Open Stance first to create or link ur handle, then run /stats.');
        return;
      }
      await ctx.runAction(internal.bot.sendPlayerStatsToChat, {
        userId: user._id,
        chatId,
        markDigest: false,
      });
      return;
    }

    if (cmd === '/mute' || cmd === '/unmute') {
      const optOut = cmd === '/mute';
      const handle = await ctx.runMutation(internal.bot.setDigestOptOutByTelegramId, {
        telegramId: fromId,
        optOut,
      });
      if (!handle) {
        await tgSendMessage(botToken, chatId, 'Open Stance first to link ur Telegram account.');
      } else {
        await tgSendMessage(
          botToken,
          chatId,
          optOut ? `Paused weekly stats for @${handle}. Send /unmute anytime to turn them back on.` : `Weekly stats turned back on for @${handle}.`
        );
      }
      return;
    }

    if (cmd === '/report') {
      if (!ownerId || fromId !== ownerId) {
        await tgSendMessage(botToken, chatId, 'This command is owner-only.');
        return;
      }
      await ctx.runAction(internal.bot.sendOwnerReport, { chatId, periodLabel: 'ON-DEMAND REPORT' });
    }
  },
});
