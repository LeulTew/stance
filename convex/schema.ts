import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  /** One row per account. `handle` is the sign-in username, lowercase; empty until sign-up finishes. */
  users: defineTable({
    handle: v.string(),
    displayName: v.string(),
    color: v.string(),
    avatar: v.optional(v.string()),
    createdAt: v.number(),
    /** Bumped on every change to this player's picks or questions, so friends' screens refresh. */
    rev: v.number(),
    /** SHA-256 of the player's recovery code. The code itself is shown once and never stored. */
    recoveryHash: v.optional(v.string()),
    recoveryFails: v.optional(v.number()),
    recoveryLockedUntil: v.optional(v.number()),
    /** Linked Telegram user ID (stringified numeric id) for Mini App silent sign-in. */
    telegramId: v.optional(v.string()),
    telegramLinkedAt: v.optional(v.number()),
    /** False only for Telegram-first accounts that have not yet added a web password. */
    hasPassword: v.optional(v.boolean()),
    /** True when the player opted out of scheduled Telegram friend-stats digests. */
    botDigestOptOut: v.optional(v.boolean()),
    /** Timestamp of last user activity (boot, pick, or sync) for DAU/WAU telemetry. */
    lastActiveAt: v.optional(v.number()),
    /** Last surface observed for this user (`web`, `pwa`, or `tma`). */
    lastSurface: v.optional(v.union(v.literal('web'), v.literal('pwa'), v.literal('tma'))),
    /** Timestamp when the last scheduled Telegram stats digest was sent. */
    lastDigestSentAt: v.optional(v.number()),
    /** Latest in-app release banner id acknowledged or skipped at sign-up by this user. */
    seenRelease: v.optional(v.string()),
    /** Telegram pings the player turned off. Missing means on. */
    notifyOff: v.optional(v.array(v.string())),
    /** Last time friends were pinged about this player's new question (one ping per hour). */
    lastQuestionPingAt: v.optional(v.number()),
  })
    .index('by_handle', ['handle'])
    .index('by_telegramId', ['telegramId']),

  /** One-time hashed link tokens minted during unlinked Telegram Mini App boot. */
  telegramLinkTokens: defineTable({
    tokenHash: v.string(),
    telegramId: v.string(),
    firstName: v.string(),
    tgUsername: v.optional(v.string()),
    createdAt: v.number(),
    expiresAt: v.number(),
    consumedAt: v.optional(v.number()),
  })
    .index('by_tokenHash', ['tokenHash'])
    .index('by_telegramId', ['telegramId']),

  /** Per-Telegram-user boot attempt timestamps for sliding-window rate limiting. */
  telegramAuthAttempts: defineTable({
    telegramId: v.string(),
    at: v.number(),
  }).index('by_telegramId_at', ['telegramId', 'at']),

  /** A player's pick. Removed picks stay as `deleted` so other devices learn about the removal. */
  stances: defineTable({
    userId: v.id('users'),
    questionId: v.string(),
    choice: v.union(v.string(), v.null()),
    deleted: v.boolean(),
    /** When the pick was made (server-aligned ms). Newest wins. */
    at: v.number(),
    updatedAt: v.number(),
  })
    .index('by_user_question', ['userId', 'questionId'])
    .index('by_user', ['userId']),

  /** One row per pair of players; `a` < `b` so the pair is found from either side. */
  friendships: defineTable({
    a: v.id('users'),
    b: v.id('users'),
    requesterId: v.id('users'),
    addresseeId: v.id('users'),
    status: v.union(v.literal('pending'), v.literal('accepted'), v.literal('declined'), v.literal('removed')),
    updatedAt: v.number(),
    /** Telegram chat messages with Accept/Decline buttons for this pending request. */
    botPrompts: v.optional(
      v.array(
        v.object({
          chatId: v.string(),
          messageId: v.number(),
        })
      )
    ),
  })
    .index('by_pair', ['a', 'b'])
    .index('by_a', ['a'])
    .index('by_b', ['b']),

  /** One-time codes that link a web account to Telegram via the bot's /start deep link. */
  telegramConnectCodes: defineTable({
    tokenHash: v.string(),
    userId: v.id('users'),
    expiresAt: v.number(),
  })
    .index('by_tokenHash', ['tokenHash'])
    .index('by_user', ['userId']),

  /** One-time sign-in links (from the Mini App or the bot) for opening the same account on web/PWA. */
  webLoginTokens: defineTable({
    tokenHash: v.string(),
    userId: v.id('users'),
    expiresAt: v.number(),
  })
    .index('by_tokenHash', ['tokenHash'])
    .index('by_user', ['userId']),

  /** Short share links: `/v/<code>` opens the challenge stored here. */
  challenges: defineTable({
    code: v.string(),
    creatorId: v.id('users'),
    /** SHA-256 of the payload, so sharing the same challenge again reuses its code. */
    hash: v.string(),
    payload: v.string(),
    createdAt: v.number(),
  })
    .index('by_code', ['code'])
    .index('by_creator_hash', ['creatorId', 'hash'])
    .index('by_creator', ['creatorId']),

  customQuestions: defineTable({
    qid: v.string(),
    creatorId: v.id('users'),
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
    createdAt: v.number(),
  })
    .index('by_qid', ['qid'])
    .index('by_creator', ['creatorId']),

  customStacks: defineTable({
    sid: v.string(),
    creatorId: v.id('users'),
    name: v.string(),
    questionIds: v.array(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_sid', ['sid'])
    .index('by_creator', ['creatorId']),

  /** Privacy-safe usage & surface telemetry events for owner engagement reports. */
  telemetryEvents: defineTable({
    kind: v.string(),
    surface: v.union(v.literal('web'), v.literal('pwa'), v.literal('tma')),
    userId: v.optional(v.id('users')),
    at: v.number(),
  })
    .index('by_at', ['at'])
    .index('by_kind_at', ['kind', 'at']),

  /** Tracks per-user Telegram announcement deliveries for idempotency and retries. */
  /** A finished "Guess ur friend" round: `guesserId` guessed `targetId`'s picks. */
  guessResults: defineTable({
    guesserId: v.id('users'),
    targetId: v.id('users'),
    score: v.number(),
    total: v.number(),
    picks: v.array(v.object({ questionId: v.string(), guess: v.string(), actual: v.string() })),
    createdAt: v.number(),
    seenAt: v.optional(v.number()),
  })
    .index('by_target', ['targetId', 'createdAt'])
    .index('by_guesser_target', ['guesserId', 'targetId', 'createdAt']),

  botDeliveries: defineTable({
    campaign: v.string(),
    userId: v.id('users'),
    telegramId: v.string(),
    ok: v.boolean(),
    sentAt: v.number(),
    messageId: v.optional(v.number()),
  })
    .index('by_campaign_user', ['campaign', 'userId'])
    .index('by_campaign', ['campaign'])
    .index('by_user', ['userId']),
});
