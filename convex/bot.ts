import { NOTIFY_KINDS, wantsNotify, type NotifyKind } from './link';
import { QUESTION_META } from './questionMeta';
import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { internalAction, internalMutation, internalQuery, type ActionCtx } from './_generated/server';
import { friendshipOf } from './rules';

const APP_URL = 'https://where-u-stand.vercel.app';
const DEFAULT_RENDER_URL = `${APP_URL}/api/render-stats`;
const DIGEST_COOLDOWN_MS = 6 * 24 * 60 * 60 * 1000;
const DAILY_DIGEST_COOLDOWN_MS = 20 * 60 * 60 * 1000;
const FRIEND_ACTIVITY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MENU_REFRESH_CAMPAIGN = 'bot_menu_v3_2026_12';
const PROMO_SHARE_CAMPAIGN = 'promo_video_share_v3_2026_12';
const PROMO_VIDEO_URL = `${APP_URL}/promo-v3.mp4`;
const PROMO_COVER_URL = `${APP_URL}/promo-v3.jpg`;
const LIVE_QUESTION_COUNT = Object.keys(QUESTION_META).length;
const STACKS_CAMPAIGN = 'stacks_v2_2026_11';
const STACKS_TITLE = 'New in Stance: Stacks + Sticker Faces';
const STACKS_BODY =
  'Bundle 2 to 15 cards into named stacks, tap Starter Sparks or upload side photos, and roll ur DiceBear sticker look on ur account page.';

type TgButtonStyle = 'primary' | 'success' | 'danger';
/** `url` opens the Mini App at that page; `data` is a button the bot answers in the chat; `switchInlineChat` opens Telegram's group/chat picker. */
type TgButton = (
  | { text: string; url: string }
  | { text: string; data: string }
  | { text: string; link: string }
  | { text: string; switchInlineChat: string }
) & { style?: TgButtonStyle };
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
    inline_keyboard: rows.map((row) =>
      row.map((b) => {
        const style = b.style ? { style: b.style } : {};
        if ('data' in b) return { text: b.text, callback_data: b.data, ...style };
        if ('link' in b) return { text: b.text, url: b.link, ...style };
        if ('switchInlineChat' in b) {
          return {
            text: b.text,
            switch_inline_query_chosen_chat: {
              query: b.switchInlineChat,
              allow_user_chats: true,
              allow_group_chats: true,
              allow_channel_chats: true,
            },
            ...style,
          };
        }
        return { text: b.text, web_app: { url: b.url }, ...style };
      })
    ),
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

/**
 * Daily digest candidates: sends daily when at least one accepted friend was active in the last 24h;
 * otherwise falls back to once a week (6+ days since last digest) for inactive circles.
 */
export const listDailyDigestCandidates = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const dailyCutoff = now - DAILY_DIGEST_COOLDOWN_MS;
    const weeklyCutoff = now - DIGEST_COOLDOWN_MS;
    const activityCutoff = now - FRIEND_ACTIVITY_WINDOW_MS;

    const [users, friendships] = await Promise.all([ctx.db.query('users').collect(), ctx.db.query('friendships').collect()]);
    const userById = new Map(users.map((u) => [String(u._id), u]));
    const friendsOf = new Map<string, string[]>();
    for (const f of friendships) {
      if (f.status !== 'accepted') continue;
      const a = String(f.a);
      const b = String(f.b);
      friendsOf.set(a, [...(friendsOf.get(a) ?? []), b]);
      friendsOf.set(b, [...(friendsOf.get(b) ?? []), a]);
    }

    const out: Array<{ userId: Id<'users'>; telegramId: string; handle: string; reason: 'daily' | 'weekly' }> = [];
    for (const u of users) {
      if (!u.handle || !u.telegramId || u.botDigestOptOut || !wantsNotify(u, 'digest')) continue;
      if (u.lastDigestSentAt && u.lastDigestSentAt >= dailyCutoff) continue;

      const friendIds = friendsOf.get(String(u._id)) ?? [];
      let friendActiveToday = friendIds.some((fid) => (userById.get(fid)?.lastActiveAt ?? 0) >= activityCutoff);
      if (!friendActiveToday && friendIds.length > 0) {
        const recentGuess = await ctx.db
          .query('guessResults')
          .withIndex('by_target', (q) => q.eq('targetId', u._id).gte('createdAt', activityCutoff))
          .first();
        if (recentGuess) friendActiveToday = true;
      }

      if (friendActiveToday) {
        out.push({ userId: u._id, telegramId: u.telegramId, handle: u.handle, reason: 'daily' });
      } else if (!u.lastDigestSentAt || u.lastDigestSentAt < weeklyCutoff) {
        out.push({ userId: u._id, telegramId: u.telegramId, handle: u.handle, reason: 'weekly' });
      }
    }
    return out;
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
  args: { fromUserId: v.id('users'), toUserId: v.id('users'), kind: v.optional(v.union(v.literal('request'), v.literal('accepted'))) },
  handler: async (ctx, { fromUserId, toUserId, kind }) => {
    const [fromUser, toUser] = await Promise.all([ctx.db.get(fromUserId), ctx.db.get(toUserId)]);
    const toTelegramId = toUser?.telegramId?.trim() ?? '';
    if (!fromUser || !fromUser.handle || !toUser || !toUser.handle || !toTelegramId) {
      return null;
    }
    if (!wantsNotify(toUser, kind === 'accepted' ? 'accepts' : 'requests')) return null;
    return {
      fromHandle: fromUser.handle,
      fromDisplayName: fromUser.displayName || fromUser.handle,
      toTelegramId,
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
    messageId: v.optional(v.number()),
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
        ...(args.messageId !== undefined ? { messageId: args.messageId } : {}),
      });
      return;
    }
    await ctx.db.insert('botDeliveries', args);
  },
});

export const listDeliveriesWithMessages = internalQuery({
  args: { campaign: v.string() },
  handler: async (ctx, { campaign }) => {
    const rows = await ctx.db
      .query('botDeliveries')
      .withIndex('by_campaign', (q) => q.eq('campaign', campaign))
      .collect();
    return rows
      .filter((r) => r.ok && typeof r.messageId === 'number')
      .map((r) => ({ id: r._id, telegramId: r.telegramId, messageId: r.messageId as number }));
  },
});

export const clearDeliveryMessage = internalMutation({
  args: { id: v.id('botDeliveries') },
  handler: async (ctx, { id }) => {
    await ctx.db.patch(id, { messageId: undefined });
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

async function tgSendMessageResult(
  botToken: string,
  chatId: string,
  text: string,
  options?: TgSendOptions
): Promise<{ ok: boolean; messageId?: number; status?: number; description?: string }> {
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
    if (!res.ok) {
      let description: string | undefined;
      try {
        const raw = await res.text();
        if (raw) {
          const parsed = JSON.parse(raw) as { description?: unknown };
          description = typeof parsed?.description === 'string' ? parsed.description : raw;
        }
      } catch {
        // ignore unparseable error body
      }
      console.error('[bot] sendMessage failed', { chatId, status: res.status, description });
      return { ok: false, status: res.status, description };
    }
    let messageId: number | undefined;
    try {
      const json = (await res.json()) as { result?: { message_id?: unknown } };
      if (typeof json?.result?.message_id === 'number') {
        messageId = json.result.message_id;
      }
    } catch {
      // ignore non-JSON test mocks
    }
    return { ok: true, messageId };
  } catch (err) {
    const description = err instanceof Error ? err.message : String(err);
    console.error('[bot] sendMessage threw', { chatId, description });
    return { ok: false, description };
  }
}

async function tgSendMessage(botToken: string, chatId: string, text: string, options?: TgSendOptions): Promise<boolean> {
  return (await tgSendMessageResult(botToken, chatId, text, options)).ok;
}

async function tgSendPhotoUrl(
  botToken: string,
  chatId: string,
  photoUrl: string,
  caption: string,
  options?: TgSendOptions
): Promise<boolean> {
  const replyMarkup = buildInlineKeyboard(options?.buttons);
  const ok = await tgCall(botToken, 'sendPhoto', {
    chat_id: chatId,
    photo: photoUrl,
    caption,
    ...(options?.parseMode ? { parse_mode: options.parseMode } : {}),
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
  if (ok) return true;
  return tgSendMessage(botToken, chatId, caption, options);
}

async function tgSendVideoUrlResult(
  botToken: string,
  chatId: string,
  videoUrl: string,
  caption: string,
  options?: TgSendOptions
): Promise<{ ok: boolean; messageId?: number }> {
  const replyMarkup = buildInlineKeyboard(options?.buttons);
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendVideo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        video: videoUrl,
        cover: PROMO_COVER_URL,
        width: 1080,
        height: 1080,
        supports_streaming: true,
        caption,
        ...(options?.parseMode ? { parse_mode: options.parseMode } : {}),
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    if (res.ok) {
      let messageId: number | undefined;
      try {
        const json = (await res.json()) as { result?: { message_id?: number } };
        if (typeof json?.result?.message_id === 'number') messageId = json.result.message_id;
      } catch {
        // Ignore parse errors; delivery succeeded.
      }
      return { ok: true, messageId };
    }
  } catch {
    // Fall through to photo fallback.
  }
  const photoOk = await tgSendPhotoUrl(botToken, chatId, PROMO_COVER_URL, caption, options);
  return { ok: photoOk };
}

async function tgSendVideoUrl(
  botToken: string,
  chatId: string,
  videoUrl: string,
  caption: string,
  options?: TgSendOptions
): Promise<boolean> {
  return (await tgSendVideoUrlResult(botToken, chatId, videoUrl, caption, options)).ok;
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

function nounCount(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

function formatPlayerTextFallback(p: {
  handle: string;
  totalPicks: number;
  weekPicks: number;
  friendCount: number;
  friends: Array<{ handle: string; shared: number; matchPct: number }>;
}): string {
  const lines = [
    `<b>This week for @${escHtml(p.handle)}</b>`,
    `${nounCount(p.totalPicks, 'pick', 'picks')} (+${p.weekPicks} this week), ${nounCount(p.friendCount, 'friend', 'friends')}`,
  ];
  if (p.friends.length > 0) {
    lines.push('', '<b>Closest matches</b>');
    for (const f of p.friends) {
      lines.push(`- @${escHtml(f.handle)}: ${f.matchPct}% (${f.shared} shared)`);
    }
  }
  lines.push('', '<i>Send /mute to pause weekly stats</i>');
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
    const pickLabel = nounCount(payload.totalPicks, 'pick', 'picks');
    const caption =
      payload.friends.length > 0
        ? `<b>@${safeHandle}</b> (${pickLabel}). Top match: <b>@${escHtml(payload.friends[0].handle)}</b> (${payload.friends[0].matchPct}%).\n\n<i>Send /mute to pause weekly stats</i>`
        : `<b>@${safeHandle}</b> (${pickLabel}). Add friends to compare picks.\n\n<i>Send /mute to pause weekly stats</i>`;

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
      periodLabel: periodLabel ?? 'TODAY',
    });

    const heading =
      report.periodLabel === 'RIGHT NOW'
        ? 'Stance right now'
        : report.periodLabel === 'TODAY'
          ? 'Stance today'
          : `Stance (${escHtml(report.periodLabel)})`;

    const summary = [
      `<b>${heading}</b>`,
      '',
      `<b>${report.dau}</b> active in 24h (<b>${report.wau}</b> this week)`,
      `${nounCount(report.totalUsers, 'account', 'accounts')} (+${report.newUsers24h} today, +${report.newUsers7d} in 7d)`,
      `${nounCount(report.totalPicks, 'pick', 'picks')} (+${report.picks24h} today) across ${nounCount(report.acceptedFriendships, 'friendship', 'friendships')}`,
      `Telegram ${report.surfaces.tma}, PWA ${report.surfaces.pwa}, Web ${report.surfaces.web} (${report.dualSurfaceUsers}/${report.telegramLinkedUsers} tg+web)`,
    ].join('\n');

    const png = await renderCardPng(report as unknown as Record<string, unknown>);
    if (png) {
      const ok = await tgSendPhoto(botToken, ownerChatId, png, summary, { parseMode: 'HTML' });
      if (ok) return true;
    }
    return tgSendMessage(botToken, ownerChatId, summary, { parseMode: 'HTML' });
  },
});

export const recordFriendPromptMessage = internalMutation({
  args: {
    requesterId: v.id('users'),
    addresseeId: v.id('users'),
    chatId: v.string(),
    messageId: v.number(),
  },
  handler: async (ctx, { requesterId, addresseeId, chatId, messageId }) => {
    const row = await friendshipOf(ctx, requesterId, addresseeId);
    if (!row || row.status !== 'pending' || row.requesterId !== requesterId) return;
    const existing = row.botPrompts ?? [];
    if (existing.some((p) => p.chatId === chatId && p.messageId === messageId)) return;
    await ctx.db.patch(row._id, { botPrompts: [...existing, { chatId, messageId }].slice(-5) });
  },
});

async function applyFriendPromptOutcome(
  botToken: string,
  chatId: string,
  messageId: number,
  outcome: 'accepted' | 'declined' | 'cancelled',
  requesterHandle?: string,
  requesterDisplayName?: string
): Promise<void> {
  if (outcome === 'accepted') {
    const labelName = escHtml(requesterDisplayName || requesterHandle || 'This player');
    const handlePart = requesterHandle ? ` (@${escHtml(requesterHandle)})` : '';
    const compareUrl = requesterHandle ? `${APP_URL}/friends/${encodeURIComponent(requesterHandle)}` : `${APP_URL}/friends`;
    await tgCall(botToken, 'editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text: `<b>${labelName}</b>${handlePart} is ur friend now.`,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: buildInlineKeyboard([[{ text: 'Compare picks', url: compareUrl }]]),
    });
    return;
  }

  const deleted = await tgCall(botToken, 'deleteMessage', {
    chat_id: chatId,
    message_id: messageId,
  });
  if (!deleted) {
    await tgCall(botToken, 'editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text: outcome === 'declined' ? 'Request declined.' : 'Request cancelled.',
      reply_markup: { inline_keyboard: [] },
    });
  }
}

export const syncFriendPromptMessages = internalAction({
  args: {
    outcome: v.union(v.literal('accepted'), v.literal('declined'), v.literal('cancelled')),
    prompts: v.array(v.object({ chatId: v.string(), messageId: v.number() })),
    requesterHandle: v.string(),
    requesterDisplayName: v.string(),
    skipChatId: v.optional(v.string()),
    skipMessageId: v.optional(v.number()),
  },
  handler: async (_ctx, args): Promise<void> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (!botToken) return;
    for (const p of args.prompts) {
      if (args.skipChatId === p.chatId && args.skipMessageId === p.messageId) continue;
      await applyFriendPromptOutcome(botToken, p.chatId, p.messageId, args.outcome, args.requesterHandle, args.requesterDisplayName);
    }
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

    const info = await ctx.runQuery(internal.bot.getFriendNotificationContext, { fromUserId, toUserId, kind });
    if (!info) return false;

    const name = escHtml(info.fromDisplayName);
    const handle = escHtml(info.fromHandle);
    const text =
      kind === 'request'
        ? `<b>${name}</b> (@${handle}) wants to be friends on Stance.`
        : `<b>${name}</b> (@${handle}) is ur friend now. See where u match.`;

    const buttons: TgButton[][] =
      kind === 'request'
        ? [
            [
              { text: 'Accept', data: `fr:a:${fromUserId}` },
              { text: 'Decline', data: `fr:d:${fromUserId}` },
            ],
            [{ text: 'Open requests', url: `${APP_URL}/friends?tab=requests` }],
          ]
        : [[{ text: 'Compare picks', url: `${APP_URL}/friends/${encodeURIComponent(info.fromHandle)}` }]];

    let sent = await tgSendMessageResult(botToken, info.toTelegramId, text, { buttons, parseMode: 'HTML' });
    if (!sent.ok && sent.status === 400) {
      if (kind === 'request') {
        const callbackOnly: TgButton[][] = [
          [
            { text: 'Accept', data: `fr:a:${fromUserId}` },
            { text: 'Decline', data: `fr:d:${fromUserId}` },
          ],
        ];
        sent = await tgSendMessageResult(botToken, info.toTelegramId, text, { buttons: callbackOnly, parseMode: 'HTML' });
        if (!sent.ok && sent.status === 400) {
          const plain = `${info.fromDisplayName} (@${info.fromHandle}) wants to be friends on Stance.`;
          sent = await tgSendMessageResult(botToken, info.toTelegramId, plain, { buttons: callbackOnly });
        }
      } else {
        const plain = `${info.fromDisplayName} (@${info.fromHandle}) is ur friend now. See where u match: ${APP_URL}/friends/${encodeURIComponent(info.fromHandle)}`;
        sent = await tgSendMessageResult(botToken, info.toTelegramId, plain, { buttons: [] });
      }
    }
    if (!sent.ok) {
      console.error('[bot] notifyFriendEvent failed', {
        kind,
        fromUserId,
        toUserId,
        toTelegramId: info.toTelegramId,
        status: sent.status,
        description: sent.description,
      });
    }
    if (sent.ok && kind === 'request' && sent.messageId !== undefined) {
      await ctx.runMutation(internal.bot.recordFriendPromptMessage, {
        requesterId: fromUserId,
        addresseeId: toUserId,
        chatId: info.toTelegramId,
        messageId: sent.messageId,
      });
    }
    return sent.ok;
  },
});

export const getGuessNotificationContext = internalQuery({
  args: { resultId: v.id('guessResults') },
  handler: async (ctx, { resultId }) => {
    const r = await ctx.db.get(resultId);
    if (!r) return null;
    const [from, to] = await Promise.all([ctx.db.get(r.guesserId), ctx.db.get(r.targetId)]);
    if (!from?.handle || !to?.handle || !to.telegramId || !wantsNotify(to, 'guesses')) return null;
    return {
      fromHandle: from.handle,
      fromDisplayName: from.displayName || from.handle,
      toTelegramId: to.telegramId,
      score: r.score,
      total: r.total,
    };
  },
});

export const listRecentGuessesForTelegram = internalQuery({
  args: { telegramId: v.string() },
  handler: async (ctx, { telegramId }) => {
    const user = await ctx.db
      .query('users')
      .withIndex('by_telegramId', (q) => q.eq('telegramId', telegramId))
      .unique();
    if (!user || !user.handle) return null;
    const rows = await ctx.db
      .query('guessResults')
      .withIndex('by_target', (q) => q.eq('targetId', user._id))
      .order('desc')
      .take(5);
    const items: Array<{ name: string; handle: string; score: number; total: number; unseen: boolean }> = [];
    for (const r of rows) {
      const g = await ctx.db.get(r.guesserId);
      if (!g?.handle) continue;
      items.push({
        name: g.displayName || g.handle,
        handle: g.handle,
        score: r.score,
        total: r.total,
        unseen: !r.seenAt,
      });
    }
    return { handle: user.handle, items };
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

export const runDailyPlayerDigests = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (botToken) {
      await ensureWebhookUpdates(botToken);
    }
    const candidates = await ctx.runQuery(internal.bot.listDailyDigestCandidates, {});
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

/** One-time idempotent broadcast: pushes the updated bot menu + live stats card to all Telegram-linked users. */
export const sendBotMenuAndStatsBroadcast = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, { dryRun }): Promise<AnnounceSummary> => {
    const recipients = await ctx.runQuery(internal.bot.listAnnouncementRecipients, { campaign: MENU_REFRESH_CAMPAIGN });
    if (dryRun) {
      return {
        campaign: MENU_REFRESH_CAMPAIGN,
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
        campaign: MENU_REFRESH_CAMPAIGN,
        totalRemaining: recipients.length,
        sent: 0,
        failed: 0,
        dryRun: false,
        handles: [],
      };
    }

    await ensureWebhookUpdates(botToken);
    await tgCall(botToken, 'setMyCommands', { commands: COMMANDS });
    await tgCall(botToken, 'setChatMenuButton', { menu_button: { type: 'commands' } });

    let sent = 0;
    let failed = 0;
    for (const r of recipients) {
      try {
        const menuOk = await tgSendPhotoUrl(
          botToken,
          r.telegramId,
          `${APP_URL}/og-card.png`,
          '<b>Stance got a fresh bot menu</b>\nTap any button below or open the app.',
          {
            parseMode: 'HTML',
            buttons: [
              [
                { text: 'Play Stance', url: APP_URL, style: 'primary' },
                { text: '☰ Options', data: 'menu:home', style: 'success' },
              ],
              ...START_OPTIONS_ROWS,
            ],
          }
        );
        const statsOk = await ctx.runAction(internal.bot.sendPlayerStatsToChat, {
          userId: r.userId,
          chatId: r.telegramId,
          markDigest: true,
        });
        const ok = menuOk || statsOk;
        await ctx.runMutation(internal.bot.recordDelivery, {
          campaign: MENU_REFRESH_CAMPAIGN,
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
      campaign: MENU_REFRESH_CAMPAIGN,
      totalRemaining: recipients.length,
      sent,
      failed,
      dryRun: false,
      handles: recipients.map((r) => r.handle),
    };
  },
});

/** One-time idempotent broadcast: sends the share-the-app promo video + group share buttons to every Telegram user. */
export const sendPromoVideoShareBroadcast = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, { dryRun }): Promise<AnnounceSummary> => {
    const recipients = await ctx.runQuery(internal.bot.listAnnouncementRecipients, { campaign: PROMO_SHARE_CAMPAIGN });
    if (dryRun) {
      return {
        campaign: PROMO_SHARE_CAMPAIGN,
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
        campaign: PROMO_SHARE_CAMPAIGN,
        totalRemaining: recipients.length,
        sent: 0,
        failed: 0,
        dryRun: false,
        handles: [],
      };
    }

    await ensureWebhookUpdates(botToken);
    await tgCall(botToken, 'setMyCommands', { commands: COMMANDS });
    await tgCall(botToken, 'setChatMenuButton', { menu_button: { type: 'commands' } });

    let sent = 0;
    let failed = 0;
    for (const r of recipients) {
      try {
        const payload = await buildSharePayload(botToken, r.handle);
        const invite = await resolveInviteLinks(botToken, r.handle);
        const caption = [
          '<b>Drop this in ur group chat</b>',
          '',
          `Forward this video or tap a button below to share Stance (${LIVE_QUESTION_COUNT}+ duels) with ur friends.`,
          '',
          ...formatInviteLines(invite),
        ].join('\n');
        const sentRes = await tgSendVideoUrlResult(botToken, r.telegramId, PROMO_VIDEO_URL, caption, {
          parseMode: 'HTML',
          buttons: payload.buttons,
        });
        await ctx.runMutation(internal.bot.recordDelivery, {
          campaign: PROMO_SHARE_CAMPAIGN,
          userId: r.userId,
          telegramId: r.telegramId,
          ok: sentRes.ok,
          sentAt: Date.now(),
          ...(sentRes.messageId !== undefined ? { messageId: sentRes.messageId } : {}),
        });
        if (sentRes.ok) sent += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }

    return {
      campaign: PROMO_SHARE_CAMPAIGN,
      totalRemaining: recipients.length,
      sent,
      failed,
      dryRun: false,
      handles: recipients.map((r) => r.handle),
    };
  },
});

type RecallSummary = {
  campaign: string;
  matched: number;
  deleted: number;
  failed: number;
  dryRun: boolean;
};

/** Delete previously sent campaign messages whose messageId was saved in botDeliveries. */
export const recallCampaignMessages = internalAction({
  args: { campaign: v.string(), dryRun: v.optional(v.boolean()) },
  handler: async (ctx, { campaign, dryRun }): Promise<RecallSummary> => {
    const rows = await ctx.runQuery(internal.bot.listDeliveriesWithMessages, { campaign });
    if (dryRun) {
      return { campaign, matched: rows.length, deleted: 0, failed: 0, dryRun: true };
    }
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (!botToken) {
      return { campaign, matched: rows.length, deleted: 0, failed: rows.length, dryRun: false };
    }

    let deleted = 0;
    let failed = 0;
    for (const r of rows) {
      try {
        const ok = await tgCall(botToken, 'deleteMessage', {
          chat_id: r.telegramId,
          message_id: r.messageId,
        });
        if (ok) {
          await ctx.runMutation(internal.bot.clearDeliveryMessage, { id: r.id });
          deleted += 1;
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
    }
    return { campaign, matched: rows.length, deleted, failed, dryRun: false };
  },
});

export const runDailyOwnerReport = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    await ctx.runAction(internal.bot.sendOwnerReport, { periodLabel: 'TODAY' });
  },
});

/** Friends who want a ping about a player's new question, with their Telegram chats. */
export const friendsToPingForQuestion = internalQuery({
  args: { creatorId: v.id('users') },
  handler: async (ctx, { creatorId }) => {
    const creator = await ctx.db.get(creatorId);
    if (!creator || !creator.handle) return null;
    const [asA, asB] = await Promise.all([
      ctx.db.query('friendships').withIndex('by_a', (q) => q.eq('a', creatorId)).collect(),
      ctx.db.query('friendships').withIndex('by_b', (q) => q.eq('b', creatorId)).collect(),
    ]);
    const chats: string[] = [];
    for (const f of [...asA, ...asB]) {
      if (f.status !== 'accepted') continue;
      const peer = await ctx.db.get(f.a === creatorId ? f.b : f.a);
      if (peer?.telegramId && wantsNotify(peer, 'questions')) chats.push(peer.telegramId);
      if (chats.length >= 200) break;
    }
    return { handle: creator.handle, name: creator.displayName || creator.handle, chats };
  },
});

/** Pings friends on Telegram when a player posts a new question. */
export const notifyNewQuestion = internalAction({
  args: { creatorId: v.id('users'), qid: v.string(), question: v.string() },
  handler: async (ctx, { creatorId, qid, question }): Promise<number> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (!botToken) return 0;
    const info = await ctx.runQuery(internal.bot.friendsToPingForQuestion, { creatorId });
    if (!info) return 0;
    let sent = 0;
    for (const chat of info.chats) {
      const ok = await tgSendMessage(
        botToken,
        chat,
        `<b>${escHtml(info.name)}</b> asked something new:\n\n${escHtml(question)}`,
        { parseMode: 'HTML', buttons: [[{ text: 'Pick a side', url: `${APP_URL}/play/${encodeURIComponent(qid)}` }]] }
      );
      if (ok) sent += 1;
    }
    return sent;
  },
});

let webhookVerifiedToken: string | null = null;

/** Ensures Telegram's webhook actually forwards callback_query and inline_query updates, not just messages. */
async function ensureWebhookUpdates(botToken: string): Promise<void> {
  if (webhookVerifiedToken === botToken) return;
  webhookVerifiedToken = botToken;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getWebhookInfo`);
    if (!res.ok) return;
    const json = (await res.json()) as { ok?: boolean; result?: { url?: string; allowed_updates?: string[] } };
    const info = json?.result;
    if (!json?.ok || !info?.url) return;
    const allowed = info.allowed_updates;
    if (Array.isArray(allowed) && allowed.length > 0 && (!allowed.includes('callback_query') || !allowed.includes('inline_query'))) {
      const secret = readEnv('TELEGRAM_WEBHOOK_SECRET');
      await tgCall(botToken, 'setWebhook', {
        url: info.url,
        ...(secret ? { secret_token: secret } : {}),
        allowed_updates: ['message', 'callback_query', 'inline_query'],
      });
    }
  } catch {
    // Best-effort check; never block /start.
  }
}

async function tgCall(botToken: string, method: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let detail: string | undefined;
      try {
        detail = await res.text();
      } catch {
        // ignore
      }
      console.error('[bot] tgCall failed', { method, status: res.status, detail });
    }
    return res.ok;
  } catch (err) {
    console.error('[bot] tgCall threw', { method, error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/** The command list Telegram shows in its menu. Cheap and idempotent, so it is refreshed on /start and /help. */
const COMMANDS: Array<{ command: string; description: string }> = [
  { command: 'options', description: 'Open the visual options menu' },
  { command: 'friends', description: 'Manage friends, requests & invites' },
  { command: 'requests', description: 'Friend requests waiting on u' },
  { command: 'share', description: 'Share Stance or ur invite link' },
  { command: 'stats', description: 'Ur friend match card' },
  { command: 'guesses', description: 'Who guessed ur picks' },
  { command: 'add', description: 'Add a friend: /add handle' },
  { command: 'settings', description: 'Choose which pings u get' },
  { command: 'help', description: 'All commands' },
];

function tgShareUrl(url: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}

let cachedBotUser: { token: string; username: string } | null = null;

async function resolveBotUsername(botToken: string): Promise<string | null> {
  const fromEnv = readEnv('TELEGRAM_BOT_USERNAME').replace(/^@+/, '');
  if (/^[A-Za-z0-9_]{3,64}$/.test(fromEnv)) return fromEnv;
  if (cachedBotUser && cachedBotUser.token === botToken) return cachedBotUser.username;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
    if (!res.ok) return null;
    const json = (await res.json()) as { ok?: boolean; result?: { username?: string } };
    const username = (json?.result?.username ?? '').trim().replace(/^@+/, '');
    if (json?.ok && /^[A-Za-z0-9_]{3,64}$/.test(username)) {
      cachedBotUser = { token: botToken, username };
      return username;
    }
  } catch {
    // Fall back to APP_URL when getMe is unavailable.
  }
  return null;
}

async function resolveAppShareLink(botToken: string, startParam?: string): Promise<string> {
  const bot = await resolveBotUsername(botToken);
  if (!bot) return APP_URL;
  const shortName = readEnv('TELEGRAM_APP_SHORT_NAME');
  const qs = startParam ? `startapp=${encodeURIComponent(startParam)}` : '';
  if (/^[A-Za-z0-9_-]{1,64}$/.test(shortName)) {
    return qs ? `https://t.me/${bot}/${shortName}?${qs}` : `https://t.me/${bot}/${shortName}`;
  }
  return qs ? `https://t.me/${bot}?${qs}` : `https://t.me/${bot}?startapp`;
}

type InviteLinks = { web: string; tg: string | null };

async function resolveInviteLinks(botToken: string, handle: string): Promise<InviteLinks> {
  const web = `${APP_URL}/i/${handle}`;
  const bot = await resolveBotUsername(botToken);
  if (!bot) return { web, tg: null };
  return { web, tg: await resolveAppShareLink(botToken, `i_${handle}`) };
}

function formatInviteLines(links: InviteLinks): string[] {
  if (links.tg) {
    return [`Invite (Telegram): ${links.tg}`, `Invite (Web): ${links.web}`];
  }
  return [`Ur invite link: ${links.web}`];
}

function shareInviteHref(links: InviteLinks): string {
  const base = 'Add me on Stance. I wanna know where u stand?';
  const text = links.tg ? `${base}\n\nWeb: ${links.web}` : base;
  return tgShareUrl(links.tg ?? links.web, text);
}

const START_OPTIONS_ROWS: TgButton[][] = [
  [
    { text: '👥 Friends', data: 'fm:home', style: 'primary' },
    { text: '📩 Requests', data: 'fm:req', style: 'primary' },
  ],
  [
    { text: '↗️ Share App', data: 'sh:menu', style: 'success' },
    { text: '🃏 Match Card', data: 'fm:stats' },
  ],
  [
    { text: '🎯 Who Guessed', data: 'gm:list' },
    { text: '🔔 Pings', data: 'ns:menu' },
  ],
];

async function buildSharePayload(botToken: string, handle?: string | null): Promise<{ text: string; buttons: TgButton[][] }> {
  const appUrl = await resolveAppShareLink(botToken);
  const invite = handle ? await resolveInviteLinks(botToken, handle) : null;
  const buttons: TgButton[][] = [
    [{ text: '↗️ Drop in a group', switchInlineChat: '', style: 'success' }],
    [{ text: '🔗 Share Stance link', link: tgShareUrl(appUrl, `Pick a side on ${LIVE_QUESTION_COUNT}+ questions and see where ur friends stand.`), style: 'primary' }],
  ];
  if (invite) {
    buttons.push([{ text: '👋 Share ur invite link', link: shareInviteHref(invite), style: 'primary' }]);
  }
  buttons.push([{ text: 'Play Stance', url: APP_URL }]);
  const lines = [
    '<b>Share Stance</b>',
    '',
    `App link: ${appUrl}`,
    ...(invite ? formatInviteLines(invite) : []),
    '',
    'Drop a card straight into any group chat or forward ur link.',
  ];
  return { text: lines.join('\n'), buttons };
}

type FriendOverview = {
  friends: Array<{ id: string; handle: string; displayName: string }>;
  totalFriends: number;
  outgoing: Array<{ id: string; handle: string; displayName: string }>;
  incomingCount: number;
};

function buildFriendsHome(overview: FriendOverview, handle: string, shareHref?: string): { text: string; buttons: TgButton[][] } {
  const lines: string[] = [`<b>Ur friends (${overview.totalFriends})</b>`, ''];
  if (overview.friends.length === 0) {
    lines.push('No friends yet. Send /add handle or share ur invite link.');
  } else {
    for (const f of overview.friends.slice(0, 12)) {
      lines.push(`- <b>${escHtml(f.displayName)}</b> (@${escHtml(f.handle)})`);
    }
    if (overview.totalFriends > 12) {
      lines.push(`...and ${overview.totalFriends - 12} more in the app.`);
    }
  }
  if (overview.outgoing.length > 0) {
    lines.push('', `Pending sent (${overview.outgoing.length}): ${overview.outgoing.map((o) => `@${escHtml(o.handle)}`).join(', ')}`);
  }
  if (overview.incomingCount > 0) {
    lines.push('', `${overview.incomingCount} incoming request${overview.incomingCount === 1 ? '' : 's'} waiting.`);
  }
  lines.push('', 'Add someone anytime: /add their_handle');

  const buttons: TgButton[][] = [];
  const topRow: TgButton[] = [];
  if (overview.incomingCount > 0) {
    topRow.push({ text: `Requests (${overview.incomingCount})`, data: 'fm:req' });
  }
  if (overview.friends.length > 0 || overview.outgoing.length > 0) {
    topRow.push({ text: 'Remove / Cancel', data: 'fm:list' });
  }
  if (topRow.length > 0) buttons.push(topRow);

  buttons.push([
    { text: 'Share invite', link: shareHref ?? tgShareUrl(`${APP_URL}/i/${handle}`, 'Add me on Stance. I wanna know where u stand?') },
    { text: 'Match card', data: 'fm:stats' },
  ]);
  buttons.push([{ text: 'Open Friends', url: `${APP_URL}/friends` }]);
  return { text: lines.join('\n'), buttons };
}

function buildFriendsManageList(overview: FriendOverview): { text: string; buttons: TgButton[][] } {
  const buttons: TgButton[][] = [];
  for (const f of overview.friends.slice(0, 8)) {
    buttons.push([{ text: `Unfriend @${f.handle}`, data: `fm:rm:${f.id}`, style: 'danger' }]);
  }
  for (const o of overview.outgoing.slice(0, Math.max(0, 10 - buttons.length))) {
    buttons.push([{ text: `Cancel @${o.handle}`, data: `fm:rm:${o.id}`, style: 'danger' }]);
  }
  buttons.push([{ text: '← Back', data: 'fm:home' }]);
  const text =
    buttons.length > 1
      ? '<b>Manage friends</b>\n\nTap someone to unfriend or cancel a sent request.'
      : '<b>Manage friends</b>\n\nNo friends or sent requests right now.';
  return { text, buttons };
}

async function sendIncomingRequests(
  ctx: ActionCtx,
  botToken: string,
  chatId: string,
  userId: Id<'users'>
): Promise<void> {
  const list = await ctx.runQuery(internal.friends.incomingForUser, { userId });
  if (list.length === 0) {
    await tgSendMessage(botToken, chatId, 'No requests right now. Send /invite to get ur link.', { buttons: [] });
    return;
  }
  for (const r of list) {
    const sent = await tgSendMessageResult(botToken, chatId, `<b>${escHtml(r.displayName)}</b> (@${escHtml(r.handle)}) wants to be friends.`, {
      parseMode: 'HTML',
      buttons: [[{ text: 'Accept', data: `fr:a:${r.id}` }, { text: 'Decline', data: `fr:d:${r.id}` }]],
    });
    if (sent.ok && sent.messageId !== undefined) {
      await ctx.runMutation(internal.bot.recordFriendPromptMessage, {
        requesterId: r.id,
        addresseeId: userId,
        chatId,
        messageId: sent.messageId,
      });
    }
  }
}

async function sendRecentGuesses(ctx: ActionCtx, botToken: string, chatId: string, telegramId: string): Promise<void> {
  const res = await ctx.runQuery(internal.bot.listRecentGuessesForTelegram, { telegramId });
  if (!res) {
    await tgSendMessage(botToken, chatId, 'Open Stance first to create or link ur handle, then run /guesses.');
    return;
  }
  if (res.items.length === 0) {
    await tgSendMessage(botToken, chatId, 'No one has guessed ur picks yet. Send a friend link or tap Open Stance.', {
      buttons: [[{ text: 'Open Stance', url: APP_URL }]],
    });
    return;
  }
  const lines = res.items.map(
    (it) => `- <b>${escHtml(it.name)}</b> (@${escHtml(it.handle)}): <b>${it.score}/${it.total}</b>${it.unseen ? ' (new)' : ''}`
  );
  await tgSendMessage(botToken, chatId, `<b>Recent guesses on ur picks</b>\n\n${lines.join('\n')}`, {
    parseMode: 'HTML',
    buttons: [[{ text: 'See who guessed u', url: `${APP_URL}/guessed` }]],
  });
}

const NOTIFY_LABELS: Record<NotifyKind, string> = {
  requests: 'Friend requests',
  accepts: 'Accepted requests',
  guesses: 'Friends guessing u',
  questions: "Friends' new questions",
  digest: 'Weekly stats',
};

function settingsKeyboard(state: Record<NotifyKind, boolean>): TgButton[][] {
  return NOTIFY_KINDS.map((k) => [{ text: `${state[k] ? '🔔' : '🔕'} ${NOTIFY_LABELS[k]}`, data: `ns:${k}:${state[k] ? 0 : 1}` }]);
}

const HELP_TEXT = [
  '<b>Stance on Telegram</b>',
  '',
  '/friends  manage friends, requests, and invites',
  '/requests  friend requests, with Accept and Decline',
  '/guesses  who guessed ur picks and their scores',
  '/add handle  send a friend request',
  '/share  share Stance or ur invite link',
  '/invite  ur invite link to share',
  '/stats  ur friend match card',
  '/settings  pick which pings u get',
  '/web  one-tap sign in on the web or installed app',
  '/mute  /unmute  all pings off or on',
].join('\n');

/** Handles taps on buttons the bot sent (Accept / Decline, friend management, sharing, notification switches). */
async function handleCallback(
  ctx: ActionCtx,
  botToken: string,
  cb: { id?: string; data?: string; from?: { id?: number | string }; message?: { chat?: { id?: number | string }; message_id?: number } }
): Promise<void> {
  const fromId = cb.from?.id !== undefined ? String(cb.from.id) : '';
  const data = cb.data ?? '';
  const chatId = cb.message?.chat?.id !== undefined ? String(cb.message.chat.id) : '';
  const messageId = cb.message?.message_id;
  const answer = (text: string) => tgCall(botToken, 'answerCallbackQuery', { callback_query_id: cb.id, text });
  if (!fromId || !data) return void (await answer(''));

  if (data === 'menu:home') {
    await answer('');
    if (chatId) {
      await tgSendMessage(botToken, chatId, '<b>Stance options</b>\n\nPick what u want to do:', {
        parseMode: 'HTML',
        buttons: [[{ text: 'Play Stance', url: APP_URL, style: 'primary' }], ...START_OPTIONS_ROWS],
      });
    }
    return;
  }

  const user = await ctx.runQuery(internal.bot.getUserByTelegramId, { telegramId: fromId });

  if (data === 'sh:menu') {
    await answer('');
    if (chatId) {
      const payload = await buildSharePayload(botToken, user?.handle);
      await tgSendVideoUrl(botToken, chatId, PROMO_VIDEO_URL, payload.text, { parseMode: 'HTML', buttons: payload.buttons });
    }
    return;
  }

  if (!user || !user.handle) return void (await answer('Open Stance first to link ur account.'));

  const editOrSend = async (text: string, buttons: TgButton[][]) => {
    if (!chatId) return;
    if (messageId !== undefined) {
      const edited = await tgCall(botToken, 'editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        reply_markup: buildInlineKeyboard(buttons),
      });
      if (edited) return;
    }
    await tgSendMessage(botToken, chatId, text, { parseMode: 'HTML', buttons });
  };

  if (data === 'fm:home') {
    await answer('');
    const [overview, invite] = await Promise.all([
      ctx.runQuery(internal.friends.overviewForUser, { userId: user._id }),
      resolveInviteLinks(botToken, user.handle),
    ]);
    const home = buildFriendsHome(overview, user.handle, shareInviteHref(invite));
    await editOrSend(home.text, home.buttons);
    return;
  }

  if (data === 'fm:list') {
    await answer('');
    const overview = await ctx.runQuery(internal.friends.overviewForUser, { userId: user._id });
    const list = buildFriendsManageList(overview);
    await editOrSend(list.text, list.buttons);
    return;
  }

  if (data.startsWith('fm:rm:')) {
    const peerId = data.slice(6);
    if (!peerId) return void (await answer(''));
    await ctx.runMutation(internal.friends.removeForUser, { userId: user._id, peerId });
    await answer('Removed');
    const overview = await ctx.runQuery(internal.friends.overviewForUser, { userId: user._id });
    const list = buildFriendsManageList(overview);
    await editOrSend(list.text, list.buttons);
    return;
  }

  if (data === 'fm:req') {
    await answer('');
    if (chatId) {
      await sendIncomingRequests(ctx, botToken, chatId, user._id);
    }
    return;
  }

  if (data === 'fm:stats') {
    await answer('');
    if (chatId) {
      await ctx.runAction(internal.bot.sendPlayerStatsToChat, {
        userId: user._id,
        chatId,
        markDigest: false,
      });
    }
    return;
  }

  if (data === 'gm:list') {
    await answer('');
    if (chatId) {
      await sendRecentGuesses(ctx, botToken, chatId, fromId);
    }
    return;
  }

  if (data === 'ns:menu') {
    await answer('');
    const info = await ctx.runQuery(internal.link.notifyStateForTelegram, { telegramId: fromId });
    if (info && chatId) {
      await tgSendMessage(botToken, chatId, `Pings for @${escHtml(info.handle)}. Tap to switch.`, {
        parseMode: 'HTML',
        buttons: settingsKeyboard(info.state),
      });
    }
    return;
  }

  const fr = /^fr:([ad]):(.+)$/.exec(data);
  if (fr) {
    const accept = fr[1] === 'a';
    const skipPrompt = chatId && messageId !== undefined ? { chatId, messageId } : undefined;
    const res = await ctx.runMutation(internal.friends.respondForUser, {
      userId: user._id,
      peerId: fr[2],
      accept,
      skipPrompt,
    });
    const text =
      res.status === 'accepted'
        ? 'Friends now ✅'
        : res.status === 'declined'
          ? 'Declined'
          : res.currentStatus === 'accepted'
            ? 'Already friends ✅'
            : 'That request is gone';
    await answer(text);
    if (chatId && messageId !== undefined) {
      if (res.status === 'accepted' || (res.status === 'gone' && res.currentStatus === 'accepted')) {
        await applyFriendPromptOutcome(botToken, chatId, messageId, 'accepted', res.peerHandle, res.peerDisplayName);
      } else {
        await applyFriendPromptOutcome(botToken, chatId, messageId, res.status === 'declined' ? 'declined' : 'cancelled');
      }
    }
    return;
  }

  const ns = /^ns:([a-z]+):([01])$/.exec(data);
  if (ns && (NOTIFY_KINDS as readonly string[]).includes(ns[1])) {
    const state = await ctx.runMutation(internal.link.setNotifyForTelegram, { telegramId: fromId, kind: ns[1], on: ns[2] === '1' });
    await answer(ns[2] === '1' ? 'On' : 'Off');
    if (state && chatId && messageId !== undefined) {
      await tgCall(botToken, 'editMessageReplyMarkup', {
        chat_id: chatId,
        message_id: messageId,
        reply_markup: buildInlineKeyboard(settingsKeyboard(state)),
      });
    }
    return;
  }
  await answer('');
}

export const handleTelegramUpdate = internalAction({
  args: { update: v.any() },
  handler: async (ctx, { update }): Promise<void> => {
    const botToken = readEnv('TELEGRAM_BOT_TOKEN');
    if (!botToken) return;

    const iq = (update as { inline_query?: { id?: string; from?: { id?: number | string }; query?: string } })?.inline_query;
    if (iq?.id) {
      const fromId = iq.from?.id !== undefined ? String(iq.from.id) : '';
      const user = fromId ? await ctx.runQuery(internal.bot.getUserByTelegramId, { telegramId: fromId }) : null;
      const appUrl = await resolveAppShareLink(botToken);
      const results: Array<Record<string, unknown>> = [
        {
          type: 'video',
          id: 'share_promo_video',
          video_url: PROMO_VIDEO_URL,
          mime_type: 'video/mp4',
          thumbnail_url: PROMO_COVER_URL,
          video_width: 1080,
          video_height: 1080,
          video_duration: 23,
          title: 'Share Stance Promo Video',
          description: 'Send the Stance promo video + Play button to this chat.',
          caption: `<b>I wanna know where u stand?</b>\nPick a side on ${LIVE_QUESTION_COUNT}+ duels and compare with friends.`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: 'Play Stance', url: appUrl }]],
          },
        },
        {
          type: 'article',
          id: 'share_stance',
          title: 'Share Stance',
          description: `Pick a side on ${LIVE_QUESTION_COUNT}+ questions and see where ur friends stand.`,
          thumbnail_url: `${APP_URL}/icon-192.png`,
          input_message_content: {
            message_text: `<b>Stance</b>\nPick a side on ${LIVE_QUESTION_COUNT}+ questions and see where ur friends land.`,
            parse_mode: 'HTML',
          },
          reply_markup: {
            inline_keyboard: [[{ text: 'Open Stance', url: appUrl }]],
          },
        },
      ];
      if (user?.handle) {
        const invite = await resolveInviteLinks(botToken, user.handle);
        results.push({
          type: 'article',
          id: 'share_invite',
          title: `Invite as @${user.handle}`,
          description: 'Send ur Telegram + web invite link to this chat.',
          thumbnail_url: `${APP_URL}/icon-192.png`,
          input_message_content: {
            message_text: invite.tg
              ? `Add <b>@${escHtml(user.handle)}</b> on Stance. I wanna know where u stand?\n\nTelegram: ${invite.tg}\nWeb: ${invite.web}`
              : `Add <b>@${escHtml(user.handle)}</b> on Stance. I wanna know where u stand?\n\n${invite.web}`,
            parse_mode: 'HTML',
          },
          reply_markup: {
            inline_keyboard: [
              ...(invite.tg ? [[{ text: `Add @${user.handle} on Telegram`, url: invite.tg }]] : []),
              [{ text: 'Open in Browser', url: invite.web }],
            ],
          },
        });
      }
      await tgCall(botToken, 'answerInlineQuery', {
        inline_query_id: iq.id,
        results,
        cache_time: 30,
        is_personal: true,
      });
      return;
    }

    const cb = (update as { callback_query?: Parameters<typeof handleCallback>[2] })?.callback_query;
    if (cb) {
      await handleCallback(ctx, botToken, cb);
      return;
    }

    const msg = (update as { message?: { text?: string; chat?: { id?: number | string }; from?: { id?: number | string } } })?.message;
    const text = (msg?.text ?? '').trim();
    const chatId = msg?.chat?.id !== undefined ? String(msg.chat.id) : '';
    const fromId = msg?.from?.id !== undefined ? String(msg.from.id) : chatId;
    if (!chatId || !text) return;

    const cmd = text.split(/\s+/)[0].toLowerCase().split('@')[0];
    const ownerId = readEnv('OWNER_TELEGRAM_ID');

    const arg = text.split(/\s+/).slice(1).join(' ').trim();
    const linked = async () => {
      const u = await ctx.runQuery(internal.bot.getUserByTelegramId, { telegramId: fromId });
      if (!u || !u.handle) {
        await tgSendMessage(botToken, chatId, 'Open Stance first to make or link ur account. Already have one on the web? Tap Connect Telegram on ur account page there.');
        return null;
      }
      return u;
    };

    // Link a web account: the app's Connect Telegram button opens /start c_<code>.
    if (cmd === '/start' && arg.startsWith('c_')) {
      const res = await ctx.runMutation(internal.link.linkByConnectCode, { code: arg.slice(2), telegramId: fromId });
      const msgs: Record<string, string> = {
        linked: `Linked ✅ This Telegram is now @${'handle' in res ? res.handle : ''} on Stance. Ur friends, picks and pings come with u.`,
        expired: 'That link expired. Tap Connect Telegram in the app again.',
        telegram_taken: `This Telegram is already linked to @${'handle' in res ? res.handle : ''}. Unlink it there first.`,
        account_taken: 'That account is already linked to another Telegram.',
      };
      await tgSendMessage(botToken, chatId, msgs[res.status] ?? msgs.expired, res.status === 'linked' ? {} : { buttons: [] });
      await tgCall(botToken, 'setMyCommands', { commands: COMMANDS });
      return;
    }

    if (cmd === '/help') {
      await tgCall(botToken, 'setMyCommands', { commands: COMMANDS });
      await tgSendMessage(botToken, chatId, HELP_TEXT, { parseMode: 'HTML' });
      return;
    }

    if (cmd === '/requests') {
      const u = await linked();
      if (!u) return;
      await sendIncomingRequests(ctx, botToken, chatId, u._id);
      return;
    }

    if (cmd === '/add') {
      const u = await linked();
      if (!u) return;
      const handle = arg.replace(/^@+/, '').toLowerCase();
      if (!/^[a-z0-9_]{3,24}$/.test(handle)) {
        await tgSendMessage(botToken, chatId, 'Send it like this: /add their_handle', { buttons: [] });
        return;
      }
      const res: string = await ctx.runMutation(internal.friends.requestForUser, { userId: u._id, handle });
      const msgs: Record<string, string> = {
        requested: `Request sent to @${handle}.`,
        accepted: `U and @${handle} are friends now.`,
        already_friends: `@${handle} is already ur friend.`,
        self: "That's u.",
        not_found: `No one goes by @${handle}.`,
      };
      await tgSendMessage(botToken, chatId, msgs[res] ?? msgs.not_found, { buttons: [] });
      return;
    }

    if (cmd === '/share') {
      const u = await ctx.runQuery(internal.bot.getUserByTelegramId, { telegramId: fromId });
      const payload = await buildSharePayload(botToken, u?.handle);
      await tgSendVideoUrl(botToken, chatId, PROMO_VIDEO_URL, payload.text, {
        parseMode: 'HTML',
        buttons: payload.buttons,
      });
      return;
    }

    if (cmd === '/invite') {
      const u = await linked();
      if (!u) return;
      const invite = await resolveInviteLinks(botToken, u.handle);
      const bodyLines = [
        ...formatInviteLines(invite),
        '',
        'Anyone who opens it lands on ur handle, ready to add u.',
      ];
      await tgSendMessage(botToken, chatId, bodyLines.join('\n'), {
        buttons: [[{ text: 'Share it', link: shareInviteHref(invite) }]],
      });
      return;
    }

    if (cmd === '/settings') {
      const info = await ctx.runQuery(internal.link.notifyStateForTelegram, { telegramId: fromId });
      if (!info) {
        await linked();
        return;
      }
      await tgSendMessage(botToken, chatId, `Pings for @${escHtml(info.handle)}. Tap to switch.`, {
        parseMode: 'HTML',
        buttons: settingsKeyboard(info.state),
      });
      return;
    }

    if (cmd === '/web') {
      const res = await ctx.runMutation(internal.link.createWebLoginForTelegram, { telegramId: fromId });
      if (!res) {
        await linked();
        return;
      }
      await tgSendMessage(
        botToken,
        chatId,
        `One-tap sign in for @${escHtml(res.handle)} on the web or installed app. Works once, for 5 minutes. Don't forward it.

${APP_URL}/l/${res.token}`,
        { parseMode: 'HTML', buttons: [] }
      );
      return;
    }

    if (cmd === '/options') {
      await tgSendMessage(botToken, chatId, '<b>Stance options</b>\n\nPick what u want to do:', {
        parseMode: 'HTML',
        buttons: [[{ text: 'Play Stance', url: APP_URL, style: 'primary' }], ...START_OPTIONS_ROWS],
      });
      return;
    }

    if (cmd === '/start') {
      await ensureWebhookUpdates(botToken);
      await tgCall(botToken, 'setMyCommands', { commands: COMMANDS });
      await tgCall(botToken, 'setChatMenuButton', {
        chat_id: chatId,
        menu_button: { type: 'commands' },
      });
      await tgSendPhotoUrl(
        botToken,
        chatId,
        `${APP_URL}/og-card.png`,
        `<b>Stance</b>\nPick a side on ${LIVE_QUESTION_COUNT}+ questions, see where ur friends land, and drop cards straight into any group.`,
        {
          parseMode: 'HTML',
          buttons: [
            [
              { text: 'Play Stance', url: APP_URL, style: 'primary' },
              { text: '☰ Options', data: 'menu:home', style: 'success' },
            ],
            ...START_OPTIONS_ROWS,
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

    if (cmd === '/guesses') {
      await sendRecentGuesses(ctx, botToken, chatId, fromId);
      return;
    }

    if (cmd === '/friends') {
      const u = await linked();
      if (!u) return;
      const [overview, invite] = await Promise.all([
        ctx.runQuery(internal.friends.overviewForUser, { userId: u._id }),
        resolveInviteLinks(botToken, u.handle),
      ]);
      const home = buildFriendsHome(overview, u.handle, shareInviteHref(invite));
      await tgSendMessage(botToken, chatId, home.text, {
        parseMode: 'HTML',
        buttons: home.buttons,
      });
      return;
    }

    if (cmd === '/stats') {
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
      for (const kind of NOTIFY_KINDS) {
        await ctx.runMutation(internal.link.setNotifyForTelegram, { telegramId: fromId, kind, on: !optOut });
      }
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
          optOut ? `All pings off for @${handle}. Send /unmute or /settings to turn them back on.` : `All pings back on for @${handle}.`
        );
      }
      return;
    }

    if (cmd === '/report') {
      if (!ownerId || fromId !== ownerId) {
        await tgSendMessage(botToken, chatId, 'This command is owner-only.');
        return;
      }
      await ctx.runAction(internal.bot.sendOwnerReport, { chatId, periodLabel: 'RIGHT NOW' });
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
