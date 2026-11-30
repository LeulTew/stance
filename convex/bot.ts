import { v } from 'convex/values';
import { internal } from './_generated/api';
import { internalAction, internalMutation, internalQuery, type ActionCtx } from './_generated/server';

const APP_URL = 'https://where-u-stand.vercel.app';
const DEFAULT_RENDER_URL = `${APP_URL}/api/render-stats`;
const DIGEST_COOLDOWN_MS = 6 * 24 * 60 * 60 * 1000;
const STACKS_CAMPAIGN = 'stacks_v2_2026_11';
const STACKS_TITLE = 'New in Stance: Stacks + Sticker Faces';
const STACKS_BODY =
  'Build 2 to 15 card stacks with a custom name, tap Starter Sparks or upload side photos, and craft ur DiceBear sticker look on ur account page.';

type TgButton = { text: string; url: string };
type TgSendOptions = {
  buttons?: TgButton[][];
  parseMode?: 'HTML';
};

function readEnv(key: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return (proc?.env?.[key] ?? '').trim();
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function safeAppUrl(path?: string): string {
  if (!path) return APP_URL;
  if (!path.startsWith('/') || path.startsWith('//')) {
    throw new Error('Announcement path must start with /.');
  }
  return `${APP_URL}${path}`;
}

function buildInlineKeyboard(buttons?: TgButton[][]) {
  const rows = buttons === undefined ? [[{ text: 'Open Stance', url: APP_URL }]] : buttons;
  if (rows.length === 0) return undefined;
  return {
    inline_keyboard: rows.map((row) => row.map((b) => ({ text: b.text, web_app: { url: b.url } }))),
  };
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

export const getFriendNotificationContext = internalQuery({
  args: { fromUserId: v.id('users'), toUserId: v.id('users') },
  handler: async (ctx, { fromUserId, toUserId }) => {
    const [fromUser, toUser] = await Promise.all([ctx.db.get(fromUserId), ctx.db.get(toUserId)]);
    if (!fromUser || !fromUser.handle || !toUser || !toUser.handle || !toUser.telegramId || toUser.botDigestOptOut) {
      return null;
    }
    return {
      fromHandle: fromUser.handle,
      fromDisplayName: fromUser.displayName || fromUser.handle,
      toTelegramId: toUser.telegramId,
      toHandle: toUser.handle,
    };
  },
});

export const listAnnouncementRecipients = internalQuery({
  args: { campaign: v.string() },
  handler: async (ctx, { campaign }) => {
    const [users, deliveries] = await Promise.all([
      ctx.db.query('users').collect(),
      ctx.db
        .query('botDeliveries')
        .withIndex('by_campaign', (q) => q.eq('campaign', campaign))
        .collect(),
    ]);
    const delivered = new Set<string>();
    for (const d of deliveries) {
      if (d.ok) delivered.add(String(d.userId));
    }
    return users
      .filter((u) => Boolean(u.handle) && Boolean(u.telegramId) && !u.botDigestOptOut && !delivered.has(String(u._id)))
      .map((u) => ({ userId: u._id, telegramId: u.telegramId as string, handle: u.handle }));
  },
});

export const recordDelivery = internalMutation({
  args: {
    campaign: v.string(),
    userId: v.id('users'),
    telegramId: v.string(),
    ok: v.boolean(),
    sentAt: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('botDeliveries')
      .withIndex('by_campaign_user', (q) => q.eq('campaign', args.campaign).eq('userId', args.userId))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        telegramId: args.telegramId,
        ok: args.ok,
        sentAt: args.sentAt,
      });
      return;
    }
    await ctx.db.insert('botDeliveries', args);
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

async function tgSendMessage(botToken: string, chatId: string, text: string, options?: TgSendOptions): Promise<boolean> {
  const body: Record<string, unknown> = {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
  };
  if (options?.parseMode) {
    body.parse_mode = options.parseMode;
  }
  const replyMarkup = buildInlineKeyboard(options?.buttons);
  if (replyMarkup) {
    body.reply_markup = replyMarkup;
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function tgSendPhoto(
  botToken: string,
  chatId: string,
  pngBytes: Uint8Array,
  caption: string,
  options?: TgSendOptions
): Promise<boolean> {
  const form = new FormData();
  form.append('chat_id', chatId);
  form.append('caption', caption);
  if (options?.parseMode) {
    form.append('parse_mode', options.parseMode);
  }
  const replyMarkup = buildInlineKeyboard(options?.buttons);
  if (replyMarkup) {
    form.append('reply_markup', JSON.stringify(replyMarkup));
  }
  const copy = new Uint8Array(pngBytes.byteLength);
  copy.set(pngBytes);
  form.append('photo', new Blob([copy.buffer], { type: 'image/png' }), 'stance-stats.png');

  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
      method: 'POST',
      body: form,
    });
    return res.ok;
  } catch {
    return false;
  }
}

function formatPlayerTextFallback(p: {
  handle: string;
  totalPicks: number;
  weekPicks: number;
  friendCount: number;
  friends: Array<{ handle: string; shared: number; matchPct: number }>;
}): string {
  const lines = [
    `<b>Stance pulse for @${escHtml(p.handle)}</b>`,
    `${p.totalPicks} picks (+${p.weekPicks} this week) · ${p.friendCount} friends`,
  ];
  if (p.friends.length > 0) {
    lines.push('', '<b>Friend match</b>');
    for (const f of p.friends) {
      lines.push(`- @${escHtml(f.handle)}: ${f.matchPct}% (${f.shared} shared)`);
    }
  }
  lines.push('', '<i>Mute weekly stats anytime with /mute</i>');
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

    const safeHandle = escHtml(payload.handle);
    const caption =
      payload.friends.length > 0
        ? `<b>@${safeHandle}</b> · ${payload.totalPicks} picks · top match: <b>@${escHtml(payload.friends[0].handle)}</b> (${payload.friends[0].matchPct}%). /mute to pause weekly stats.`
        : `<b>@${safeHandle}</b> · ${payload.totalPicks} picks · add friends to compare ur stances. /mute to pause weekly stats.`;

    const isMinimal = payload.totalPicks === 0 || payload.friendCount === 0;
    const buttons: TgButton[][] = [
      [
        { text: 'Play Quick 15', url: `${APP_URL}/play/quick-15` },
        { text: 'Build a stack', url: `${APP_URL}/create/stack` },
      ],
      [
        isMinimal
          ? { text: 'Pick ur sticker', url: `${APP_URL}/me#sticker` }
          : { text: 'Open Friends', url: `${APP_URL}/friends` },
      ],
    ];

    const png = await renderCardPng(payload as unknown as Record<string, unknown>);
    const sent = png
      ? await tgSendPhoto(botToken, chatId, png, caption, { buttons, parseMode: 'HTML' })
      : await tgSendMessage(botToken, chatId, formatPlayerTextFallback(payload), { buttons, parseMode: 'HTML' });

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
      `Surfaces: TG ${report.surfaces.tma} · PWA ${report.surfaces.pwa} · Web ${report.surfaces.web}`,
    ].join('\n');

    const png = await renderCardPng(report as unknown as Record<string, unknown>);
    if (png) {
      const ok = await tgSendPhoto(botToken, ownerChatId, png, summary);
      if (ok) return true;
    }
    return tgSendMessage(botToken, ownerChatId, summary);
  },
});

export const notifyFriendEvent = internalAction({
  args: {
    kind: v.union(v.literal('request'), v.literal('accepted')),
    fromUserId: v.id('users'),
    toUserId: v.id('users'),
  },
  handler: async (ctx, { kind, fromUserId, toUserId }): Promise<boolean> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (!botToken) return false;

    const info = await ctx.runQuery(internal.bot.getFriendNotificationContext, { fromUserId, toUserId });
    if (!info) return false;

    const name = escHtml(info.fromDisplayName);
    const handle = escHtml(info.fromHandle);
    const text =
      kind === 'request'
        ? `<b>${name}</b> (@${handle}) sent u a friend request on Stance.\n\n<i>Mute pings anytime with /mute</i>`
        : `<b>${name}</b> (@${handle}) accepted ur friend request. see where u match.\n\n<i>Mute pings anytime with /mute</i>`;

    const buttons: TgButton[][] =
      kind === 'request'
        ? [[{ text: 'See requests', url: `${APP_URL}/friends?tab=requests` }]]
        : [[{ text: 'Compare picks', url: `${APP_URL}/friends/${encodeURIComponent(info.fromHandle)}` }]];

    return tgSendMessage(botToken, info.toTelegramId, text, { buttons, parseMode: 'HTML' });
  },
});

export const getGuessNotificationContext = internalQuery({
  args: { resultId: v.id('guessResults') },
  handler: async (ctx, { resultId }) => {
    const r = await ctx.db.get(resultId);
    if (!r) return null;
    const [from, to] = await Promise.all([ctx.db.get(r.guesserId), ctx.db.get(r.targetId)]);
    if (!from?.handle || !to?.handle || !to.telegramId || to.botDigestOptOut) return null;
    return {
      fromHandle: from.handle,
      fromDisplayName: from.displayName || from.handle,
      toTelegramId: to.telegramId,
      score: r.score,
      total: r.total,
    };
  },
});

/** Tells a player on Telegram that a friend just guessed their picks. */
export const notifyGuessResult = internalAction({
  args: { resultId: v.id('guessResults') },
  handler: async (ctx, { resultId }): Promise<boolean> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (!botToken) return false;
    const info = await ctx.runQuery(internal.bot.getGuessNotificationContext, { resultId });
    if (!info) return false;
    const name = escHtml(info.fromDisplayName);
    const ratio = info.total ? info.score / info.total : 0;
    const verdict = ratio === 1 ? 'they know u scary well.' : ratio >= 0.7 ? 'they know u pretty well.' : ratio >= 0.4 ? 'they kinda know u.' : 'they do NOT know u lol.';
    const text = `<b>${name}</b> tried to guess ur picks on Stance and got <b>${info.score}/${info.total}</b>. ${verdict}\n\n<i>Mute pings anytime with /mute</i>`;
    const buttons: TgButton[][] = [
      [
        { text: 'See their guesses', url: `${APP_URL}/guessed` },
        { text: `Guess ${info.fromDisplayName.split(' ')[0]} back`, url: `${APP_URL}/guess/${encodeURIComponent(info.fromHandle)}` },
      ],
    ];
    return tgSendMessage(botToken, info.toTelegramId, text, { buttons, parseMode: 'HTML' });
  },
});

type AnnounceArgs = {
  campaign: string;
  title: string;
  body: string;
  primaryLabel?: string;
  primaryPath?: string;
  secondaryLabel?: string;
  secondaryPath?: string;
  dryRun?: boolean;
};

type AnnounceSummary = {
  campaign: string;
  totalRemaining: number;
  sent: number;
  failed: number;
  dryRun: boolean;
  handles: string[];
};

async function runAnnounceFeature(ctx: ActionCtx, args: AnnounceArgs): Promise<AnnounceSummary> {
  const campaign = args.campaign.trim();
  if (!campaign) {
    throw new Error('Campaign is required.');
  }

  const row: TgButton[] = [];
  if (args.primaryLabel) {
    row.push({ text: args.primaryLabel, url: safeAppUrl(args.primaryPath) });
  } else if (args.primaryPath) {
    safeAppUrl(args.primaryPath);
  }
  if (args.secondaryLabel) {
    row.push({ text: args.secondaryLabel, url: safeAppUrl(args.secondaryPath) });
  } else if (args.secondaryPath) {
    safeAppUrl(args.secondaryPath);
  }
  const buttons: TgButton[][] = row.length > 0 ? [row] : [[{ text: 'Open Stance', url: APP_URL }]];

  const recipients = await ctx.runQuery(internal.bot.listAnnouncementRecipients, { campaign });
  if (args.dryRun) {
    return {
      campaign,
      totalRemaining: recipients.length,
      sent: 0,
      failed: 0,
      dryRun: true,
      handles: recipients.map((r) => r.handle),
    };
  }

  const botToken = readEnv('TELEGRAM_BOT_TOKEN');
  if (!botToken) {
    return {
      campaign,
      totalRemaining: recipients.length,
      sent: 0,
      failed: 0,
      dryRun: false,
      handles: [],
    };
  }

  const cardText = `<b>${escHtml(args.title)}</b>\n\n${escHtml(args.body)}\n\n<i>Mute update pings anytime with /mute</i>`;
  let sent = 0;
  let failed = 0;

  for (const r of recipients) {
    try {
      const ok = await tgSendMessage(botToken, r.telegramId, cardText, { buttons, parseMode: 'HTML' });
      await ctx.runMutation(internal.bot.recordDelivery, {
        campaign,
        userId: r.userId,
        telegramId: r.telegramId,
        ok,
        sentAt: Date.now(),
      });
      if (ok) sent += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }

  return {
    campaign,
    totalRemaining: recipients.length,
    sent,
    failed,
    dryRun: false,
    handles: recipients.map((r) => r.handle),
  };
}

export const announceFeature = internalAction({
  args: {
    campaign: v.string(),
    title: v.string(),
    body: v.string(),
    primaryLabel: v.optional(v.string()),
    primaryPath: v.optional(v.string()),
    secondaryLabel: v.optional(v.string()),
    secondaryPath: v.optional(v.string()),
    dryRun: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<AnnounceSummary> => {
    return runAnnounceFeature(ctx, args);
  },
});

export const sendStacksLaunchAnnouncement = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, { dryRun }): Promise<AnnounceSummary> => {
    return runAnnounceFeature(ctx, {
      campaign: STACKS_CAMPAIGN,
      title: STACKS_TITLE,
      body: STACKS_BODY,
      primaryLabel: 'Build a stack',
      primaryPath: '/create/stack',
      secondaryLabel: 'Pick ur sticker',
      secondaryPath: '/me#sticker',
      dryRun,
    });
  },
});

export const runWeeklyDigests = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const candidates = await ctx.runQuery(internal.bot.listDigestCandidates, {});
    for (const c of candidates) {
      try {
        await ctx.runAction(internal.bot.sendPlayerStatsToChat, {
          userId: c.userId,
          chatId: c.telegramId,
          markDigest: true,
        });
      } catch {
        // isolate per-recipient failures so remaining players still receive digests
      }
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
        [
          '<b>Welcome to Stance.</b>',
          '',
          '- Tap Open Stance to play decks and add friends.',
          '- /stats to see ur live friend match card',
          '- /whatsnew to see the latest drops',
          '- /mute or /unmute to toggle update pings',
        ].join('\n'),
        {
          parseMode: 'HTML',
          buttons: [
            [{ text: 'Open Stance', url: APP_URL }],
            [
              { text: 'Build a stack', url: `${APP_URL}/create/stack` },
              { text: 'Pick ur sticker', url: `${APP_URL}/me#sticker` },
            ],
          ],
        }
      );
      return;
    }

    if (cmd === '/whatsnew') {
      await tgSendMessage(
        botToken,
        chatId,
        `<b>${escHtml(STACKS_TITLE)}</b>\n\n${escHtml(STACKS_BODY)}`,
        {
          parseMode: 'HTML',
          buttons: [
            [
              { text: 'Build a stack', url: `${APP_URL}/create/stack` },
              { text: 'Pick ur sticker', url: `${APP_URL}/me#sticker` },
            ],
          ],
        }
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
      return;
    }

    if (cmd === '/announce') {
      if (!ownerId || fromId !== ownerId) {
        await tgSendMessage(botToken, chatId, 'This command is owner-only.');
        return;
      }
      const parts = text
        .split(/\s+/)
        .slice(1)
        .map((p) => p.toLowerCase());
      if (parts[0] === 'dryrun' && parts[1] === 'stacks') {
        const res = await ctx.runAction(internal.bot.sendStacksLaunchAnnouncement, { dryRun: true });
        const list = res.handles.length > 0 ? res.handles.map((h) => `@${h}`).join(', ') : 'none';
        await tgSendMessage(
          botToken,
          chatId,
          `Dry run (${res.campaign}): ${res.totalRemaining} remaining.\n${list}`,
          { buttons: [] }
        );
        return;
      }
      if (parts[0] === 'stacks') {
        const res = await ctx.runAction(internal.bot.sendStacksLaunchAnnouncement, { dryRun: false });
        const remaining = Math.max(0, res.totalRemaining - res.sent);
        await tgSendMessage(
          botToken,
          chatId,
          `Sent ${res.campaign}: ${res.sent} ok, ${res.failed} failed, ${remaining} remaining.`,
          { buttons: [] }
        );
        return;
      }
      await tgSendMessage(botToken, chatId, 'Usage: /announce stacks or /announce dryrun stacks', { buttons: [] });
    }
  },
});
