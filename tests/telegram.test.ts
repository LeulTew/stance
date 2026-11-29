// @vitest-environment edge-runtime
import { convexTest } from 'convex-test';
import authTest from '@convex-dev/auth/test';
import passwordTest from '@convex-dev/auth/components/password/test';
import usernameTest from '@convex-dev/auth/components/username/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../convex/_generated/api';
import { AUTH_SESSION_CONFIG } from '../convex/auth';
import schema from '../convex/schema';
import { verifyTelegramInitData } from '../convex/telegram';

const modules = import.meta.glob('../convex/**/*.ts');
process.env.CONVEX_CLOUD_URL ??= 'https://in-memory.convex.cloud';

const BOT_TOKEN = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
const PASSWORD = 'correct horse battery staple';
const DAY_MS = 24 * 60 * 60 * 1000;

function backend() {
  const t = convexTest(schema, modules);
  authTest.registerCore(t);
  passwordTest.registerPassword(t, 'authPassword');
  usernameTest.registerUsername(t, 'authUsername');
  return t;
}

type T = ReturnType<typeof backend>;

async function signInitData(params: Record<string, string>, botToken = BOT_TOKEN): Promise<string> {
  const entries = Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');
  const enc = new TextEncoder();
  const webAppKey = await crypto.subtle.importKey(
    'raw',
    enc.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const secretBytes = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(botToken));
  const checkKey = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', checkKey, enc.encode(dataCheckString)));
  const hash = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
  const sp = new URLSearchParams(params);
  sp.set('hash', hash);
  return sp.toString();
}

async function makeInitData(
  opts: { id?: number; firstName?: string; username?: string; authDateSec?: number; botToken?: string } = {},
) {
  const id = opts.id ?? 10001;
  const firstName = opts.firstName ?? 'Abel';
  const authDateSec = opts.authDateSec ?? Math.floor(Date.now() / 1000);
  const user: Record<string, unknown> = { id, first_name: firstName };
  if (opts.username !== undefined) user.username = opts.username;
  return signInitData(
    {
      auth_date: String(authDateSec),
      query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
      user: JSON.stringify(user),
    },
    opts.botToken ?? BOT_TOKEN,
  );
}

async function webAccount(t: T, handle: string, name = handle) {
  const r = await t.mutation(api.auth.signUpWithUsernamePassword, { username: handle, password: PASSWORD });
  if (r.status !== 'complete') throw new Error(`sign-up failed: ${JSON.stringify(r)}`);
  const as = t.withIdentity(authTest.sessionIdentity(r.tokens));
  await as.mutation(api.users.finishSignUp, { displayName: name, color: '#5CA8FF' });
  return { as, tokens: r.tokens };
}

describe('telegram initData verification', () => {
  it('accepts valid initData and +30s future skew, rejects tampered, expired, and +120s future skew', async () => {
    const nowMs = 1_750_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);

    const valid = await makeInitData({ id: 4242, firstName: 'Sora', username: 'sora_tg', authDateSec: nowSec - 30 });
    expect(await verifyTelegramInitData(valid, BOT_TOKEN, nowMs)).toEqual({
      status: 'OK',
      telegramId: '4242',
      firstName: 'Sora',
      tgUsername: 'sora_tg',
    });

    // +30s clock skew is within the 60s tolerance.
    const skew30 = await makeInitData({ id: 4242, firstName: 'Sora', authDateSec: nowSec + 30 });
    expect(await verifyTelegramInitData(skew30, BOT_TOKEN, nowMs)).toMatchObject({
      status: 'OK',
      telegramId: '4242',
      firstName: 'Sora',
    });

    // +120s clock skew exceeds 60s tolerance -> INVALID.
    const skew120 = await makeInitData({ id: 4242, firstName: 'Sora', authDateSec: nowSec + 120 });
    expect(await verifyTelegramInitData(skew120, BOT_TOKEN, nowMs)).toEqual({ status: 'INVALID' });

    // >300s old -> EXPIRED.
    const expired = await makeInitData({ id: 4242, firstName: 'Sora', authDateSec: nowSec - 301 });
    expect(await verifyTelegramInitData(expired, BOT_TOKEN, nowMs)).toEqual({ status: 'EXPIRED' });

    // Tampered payload or wrong token or uppercase hash -> INVALID.
    const tampered = valid.replace('4242', '9999');
    expect(await verifyTelegramInitData(tampered, BOT_TOKEN, nowMs)).toEqual({ status: 'INVALID' });
    expect(await verifyTelegramInitData(valid, 'wrong-token', nowMs)).toEqual({ status: 'INVALID' });

    const sp = new URLSearchParams(valid);
    sp.set('hash', sp.get('hash')!.toUpperCase());
    expect(await verifyTelegramInitData(sp.toString(), BOT_TOKEN, nowMs)).toEqual({ status: 'INVALID' });
  });
});

describe('telegram auth flows', () => {
  const originalBotToken = process.env.TELEGRAM_BOT_TOKEN;

  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = BOT_TOKEN;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalBotToken === undefined) {
      delete process.env.TELEGRAM_BOT_TOKEN;
    } else {
      process.env.TELEGRAM_BOT_TOKEN = originalBotToken;
    }
  });

  it('returns unavailable when TELEGRAM_BOT_TOKEN is missing', async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    const t = backend();
    const initData = await makeInitData();
    expect(await t.mutation(api.telegram.boot, { initData })).toEqual({
      status: 'unavailable',
      reason: 'TG_NOT_CONFIGURED',
    });
  });

  it('refuses invalid initData and reports expired initData in boot', async () => {
    const t = backend();
    const nowSec = Math.floor(Date.now() / 1000);
    const tampered = (await makeInitData({ authDateSec: nowSec })).replace('10001', '10002');
    await expect(t.mutation(api.telegram.boot, { initData: tampered })).rejects.toThrow(/Could not verify Telegram launch/);

    const skew120 = await makeInitData({ authDateSec: nowSec + 120 });
    await expect(t.mutation(api.telegram.boot, { initData: skew120 })).rejects.toThrow(/Could not verify Telegram launch/);

    const expired = await makeInitData({ authDateSec: nowSec - 301 });
    expect(await t.mutation(api.telegram.boot, { initData: expired })).toEqual({ status: 'expired' });
  });

  it('creates a passwordless Telegram account, blocks web handle collision, and signs in silently on return', async () => {
    const t = backend();
    const initData = await makeInitData({ id: 55501, firstName: 'Maya Lin', username: 'maya_tg' });
    const booted = await t.mutation(api.telegram.boot, { initData });
    expect(booted).toMatchObject({
      status: 'unlinked',
      linkToken: expect.stringMatching(/^[0-9a-f]{64}$/),
      hint: { firstName: 'Maya Lin', suggestedHandle: 'maya_tg' },
    });
    if (booted.status !== 'unlinked') throw new Error('expected unlinked');

    // Invalid handle format does not consume token and returns a non-throwing error.
    const badHandle = await t.mutation(api.telegram.completeNewAccount, {
      linkToken: booted.linkToken,
      handle: 'x',
      displayName: 'Maya',
      color: '#D6F84A',
    });
    expect(badHandle).toMatchObject({ ok: false, code: 'USERNAME_TOO_SHORT' });

    const created = await t.mutation(api.telegram.completeNewAccount, {
      linkToken: booted.linkToken,
      handle: '@Maya_TG',
      displayName: 'Maya',
      color: '#D6F84A',
    });
    expect(created).toMatchObject({ ok: true, tokens: { accessToken: expect.any(String), refreshToken: expect.any(String) } });
    if (!created.ok) throw new Error('expected ok');

    const asMaya = t.withIdentity(authTest.sessionIdentity(created.tokens));
    expect(await asMaya.query(api.users.me, {})).toMatchObject({
      handle: 'maya_tg',
      displayName: 'Maya',
      color: '#D6F84A',
      hasRecovery: false,
      hasPassword: false,
      telegramLinked: true,
    });

    // Handle is reserved in both users and authUsername, blocking web sign-up collision.
    expect(await t.query(api.users.handleAvailable, { handle: 'maya_tg' })).toBe(false);
    const webDup = await t.mutation(api.auth.signUpWithUsernamePassword, {
      username: 'maya_tg',
      password: PASSWORD,
    });
    expect(webDup).toMatchObject({ status: 'error', userError: { error: 'USERNAME_TAKEN' } });

    // Replaying the consumed linkToken is refused with TOKEN_USED.
    const replay = await t.mutation(api.telegram.completeNewAccount, {
      linkToken: booted.linkToken,
      handle: 'maya_other',
      displayName: 'Maya',
      color: '#D6F84A',
    });
    expect(replay).toEqual({ ok: false, code: 'TOKEN_USED', retryBoot: true });

    // Subsequent boot for the same Telegram ID signs in directly.
    const secondBoot = await t.mutation(api.telegram.boot, { initData });
    expect(secondBoot).toMatchObject({
      status: 'signedIn',
      userId: created.tokens.userId,
      tokens: { userId: created.tokens.userId },
    });
  });

  it('keeps linkToken retryable across wrong passwords and surfaces RATE_LIMITED from authPassword', async () => {
    vi.useFakeTimers();
    const base = new Date('2026-06-01T12:00:00Z');
    vi.setSystemTime(base);

    const t = backend();
    await webAccount(t, 'abel', 'Abel');

    const initData = await makeInitData({ id: 77701, firstName: 'Abel' });
    const booted = await t.mutation(api.telegram.boot, { initData });
    if (booted.status !== 'unlinked') throw new Error('expected unlinked');

    // 5 wrong attempts hit authPassword's token bucket capacity (5), 6th triggers RATE_LIMITED.
    for (let i = 0; i < 5; i++) {
      const wrong = await t.mutation(api.telegram.signInAndLink, {
        handle: '@Abel',
        password: 'wrong password guess',
        linkToken: booted.linkToken,
      });
      expect(wrong).toEqual({
        ok: false,
        code: 'INVALID_CREDENTIALS',
        userError: { error: 'INVALID_CREDENTIALS' },
      });
    }

    const limited = await t.mutation(api.telegram.signInAndLink, {
      handle: 'abel',
      password: PASSWORD,
      linkToken: booted.linkToken,
    });
    expect(limited).toMatchObject({
      ok: false,
      code: 'RATE_LIMITED',
      userError: { error: 'RATE_LIMITED', retryAfterMs: expect.any(Number) },
    });

    // Advance 61s so 1 password rate-limit token refills (well within the 15m linkToken window).
    vi.setSystemTime(new Date(base.getTime() + 61_000));
    const linked = await t.mutation(api.telegram.signInAndLink, {
      handle: 'abel',
      password: PASSWORD,
      linkToken: booted.linkToken,
    });
    expect(linked).toMatchObject({ ok: true, tokens: { accessToken: expect.any(String) } });
    if (!linked.ok) throw new Error('expected ok');

    const asAbel = t.withIdentity(authTest.sessionIdentity(linked.tokens));
    expect(await asAbel.query(api.users.me, {})).toMatchObject({
      handle: 'abel',
      hasPassword: true,
      telegramLinked: true,
    });
  });

  it('guards ACCOUNT_ALREADY_LINKED after password proof without losing linkToken', async () => {
    const t = backend();
    await webAccount(t, 'abel');
    await webAccount(t, 'bethel');

    const bootA = await t.mutation(api.telegram.boot, { initData: await makeInitData({ id: 88801, firstName: 'A' }) });
    if (bootA.status !== 'unlinked') throw new Error('expected unlinked');
    const linkA = await t.mutation(api.telegram.signInAndLink, {
      handle: 'abel',
      password: PASSWORD,
      linkToken: bootA.linkToken,
    });
    expect(linkA.ok).toBe(true);

    const bootB = await t.mutation(api.telegram.boot, { initData: await makeInitData({ id: 88802, firstName: 'B' }) });
    if (bootB.status !== 'unlinked') throw new Error('expected unlinked');

    // Wrong password for already-linked abel must fail with INVALID_CREDENTIALS before ACCOUNT_ALREADY_LINKED.
    const wrongFirst = await t.mutation(api.telegram.signInAndLink, {
      handle: 'abel',
      password: 'wrong password guess',
      linkToken: bootB.linkToken,
    });
    expect(wrongFirst).toMatchObject({ ok: false, code: 'INVALID_CREDENTIALS' });

    // Correct password for already-linked abel returns ACCOUNT_ALREADY_LINKED without consuming linkToken.
    const alreadyLinked = await t.mutation(api.telegram.signInAndLink, {
      handle: 'abel',
      password: PASSWORD,
      linkToken: bootB.linkToken,
    });
    expect(alreadyLinked).toEqual({ ok: false, code: 'ACCOUNT_ALREADY_LINKED' });

    // The same linkToken still works to link bethel.
    const linkB = await t.mutation(api.telegram.signInAndLink, {
      handle: 'bethel',
      password: PASSWORD,
      linkToken: bootB.linkToken,
    });
    expect(linkB.ok).toBe(true);
  });

  it('expires linkToken after 15m, refuses replay with TOKEN_USED, and rate-limits boot after 20 tries', async () => {
    vi.useFakeTimers();
    const base = new Date('2026-06-01T12:00:00Z');
    vi.setSystemTime(base);

    const t = backend();
    await webAccount(t, 'abel');

    const initData1 = await makeInitData({ id: 99901, firstName: 'Nova', authDateSec: Math.floor(base.getTime() / 1000) });
    const booted = await t.mutation(api.telegram.boot, { initData: initData1 });
    if (booted.status !== 'unlinked') throw new Error('expected unlinked');

    // Advance past 15m linkToken expiry.
    vi.setSystemTime(new Date(base.getTime() + 15 * 60 * 1000 + 1));
    expect(
      await t.mutation(api.telegram.completeNewAccount, {
        linkToken: booted.linkToken,
        handle: 'nova_one',
        displayName: 'Nova',
        color: '#D6F84A',
      }),
    ).toEqual({ ok: false, code: 'TOKEN_EXPIRED', retryBoot: true });
    expect(
      await t.mutation(api.telegram.signInAndLink, {
        handle: 'abel',
        password: PASSWORD,
        linkToken: booted.linkToken,
      }),
    ).toEqual({ ok: false, code: 'TOKEN_EXPIRED', retryBoot: true });

    // Re-booting lazily prunes the expired linkToken and expired attempt, and issues a fresh linkToken.
    const freshBoot = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 99901, firstName: 'Nova', authDateSec: Math.floor(Date.now() / 1000) }),
    });
    expect(freshBoot.status).toBe('unlinked');
    const storedTokens = await t.run((ctx) =>
      ctx.db
        .query('telegramLinkTokens')
        .withIndex('by_telegramId', (q) => q.eq('telegramId', '99901'))
        .collect(),
    );
    expect(storedTokens).toHaveLength(1);

    // Unknown token returns TOKEN_INVALID.
    expect(
      await t.mutation(api.telegram.signInAndLink, {
        handle: 'abel',
        password: PASSWORD,
        linkToken: 'not-a-real-token',
      }),
    ).toEqual({ ok: false, code: 'TOKEN_INVALID' });

    // Consuming fresh linkToken via signInAndLink blocks subsequent replay with TOKEN_USED.
    if (freshBoot.status !== 'unlinked') throw new Error('expected unlinked');
    const linked = await t.mutation(api.telegram.signInAndLink, {
      handle: 'abel',
      password: PASSWORD,
      linkToken: freshBoot.linkToken,
    });
    expect(linked.ok).toBe(true);
    expect(
      await t.mutation(api.telegram.signInAndLink, {
        handle: 'abel',
        password: PASSWORD,
        linkToken: freshBoot.linkToken,
      }),
    ).toEqual({ ok: false, code: 'TOKEN_USED', retryBoot: true });

    // 20 boot attempts in 15 min are allowed; 21st returns rateLimited.
    const rlNow = Date.now();
    const rlInit = await makeInitData({ id: 99902, firstName: 'Spam', authDateSec: Math.floor(rlNow / 1000) });
    for (let i = 0; i < 20; i++) {
      const res = await t.mutation(api.telegram.boot, { initData: rlInit });
      expect(res.status).toBe('unlinked');
    }
    const blocked = await t.mutation(api.telegram.boot, { initData: rlInit });
    expect(blocked).toMatchObject({ status: 'rateLimited', retryAfterMs: expect.any(Number) });

    // Advancing 15m prunes expired attempts and allows boot again.
    vi.setSystemTime(new Date(rlNow + 15 * 60 * 1000 + 1));
    const afterCooldown = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 99902, firstName: 'Spam', authDateSec: Math.floor(Date.now() / 1000) }),
    });
    expect(afterCooldown.status).toBe('unlinked');
  });

  it('derives unique valid suggested handles, enforces TG_ALREADY_LINKED and NO_PASSWORD, and checks users.by_handle', async () => {
    const t = backend();
    await webAccount(t, 'abel');

    // Suggested handle skips taken handle 'abel' and picks 'abel_2'.
    const bootTaken = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 30001, firstName: 'Abel' }),
    });
    expect(bootTaken).toMatchObject({ status: 'unlinked', hint: { suggestedHandle: 'abel_2' } });

    // Emoji-only firstName falls back to valid 'player' handle.
    const bootEmoji = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 30002, firstName: '✨' }),
    });
    expect(bootEmoji).toMatchObject({ status: 'unlinked', hint: { suggestedHandle: 'player' } });
    if (bootEmoji.status !== 'unlinked') throw new Error('expected unlinked');

    // Two unlinked tokens for same telegramId: completing the first blocks the second with TG_ALREADY_LINKED.
    const bootDup1 = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 30003, firstName: 'Kai' }),
    });
    const bootDup2 = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 30003, firstName: 'Kai' }),
    });
    if (bootDup1.status !== 'unlinked' || bootDup2.status !== 'unlinked') throw new Error('expected unlinked');
    const createdKai = await t.mutation(api.telegram.completeNewAccount, {
      linkToken: bootDup1.linkToken,
      handle: 'kai_one',
      displayName: 'Kai',
      color: '#D6F84A',
    });
    expect(createdKai.ok).toBe(true);
    expect(
      await t.mutation(api.telegram.completeNewAccount, {
        linkToken: bootDup2.linkToken,
        handle: 'kai_two',
        displayName: 'Kai',
        color: '#D6F84A',
      }),
    ).toEqual({ ok: false, code: 'TG_ALREADY_LINKED', retryBoot: true });
    expect(
      await t.mutation(api.telegram.signInAndLink, {
        handle: 'abel',
        password: PASSWORD,
        linkToken: bootDup2.linkToken,
      }),
    ).toEqual({ ok: false, code: 'TG_ALREADY_LINKED', retryBoot: true });

    // Attempting signInAndLink against a passwordless Telegram account returns NO_PASSWORD without consuming token.
    const bootFourth = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 30004, firstName: 'Lia' }),
    });
    if (bootFourth.status !== 'unlinked') throw new Error('expected unlinked');
    expect(
      await t.mutation(api.telegram.signInAndLink, {
        handle: 'kai_one',
        password: PASSWORD,
        linkToken: bootFourth.linkToken,
      }),
    ).toEqual({ ok: false, code: 'NO_PASSWORD' });
    // Token still valid for abel after NO_PASSWORD.
    expect(
      (
        await t.mutation(api.telegram.signInAndLink, {
          handle: 'abel',
          password: PASSWORD,
          linkToken: bootFourth.linkToken,
        })
      ).ok,
    ).toBe(true);

    // handleAvailable returns false if handle exists in users.by_handle even without authUsername row.
    await t.run((ctx) =>
      ctx.db.insert('users', {
        handle: 'orphan_handle',
        displayName: 'Orphan',
        color: '#D6F84A',
        createdAt: Date.now(),
        rev: 0,
      }),
    );
    expect(await t.query(api.users.handleAvailable, { handle: 'orphan_handle' })).toBe(false);
  });

  it('preserves AUTH_SESSION_CONFIG 30d inactivity and 90d max session lifetimes', async () => {
    expect(AUTH_SESSION_CONFIG).toEqual({
      accessTokenTtlSeconds: 60,
      refreshInactivityTimeoutSeconds: 30 * 24 * 60 * 60,
      sessionMaxLifetimeSeconds: 90 * 24 * 60 * 60,
    });

    vi.useFakeTimers();
    const base = new Date('2026-06-01T00:00:00Z');
    vi.setSystemTime(base);

    const t = backend();
    const booted = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 60001, firstName: 'Session', authDateSec: Math.floor(base.getTime() / 1000) }),
    });
    if (booted.status !== 'unlinked') throw new Error('expected unlinked');

    const created = await t.mutation(api.telegram.completeNewAccount, {
      linkToken: booted.linkToken,
      handle: 'session_user',
      displayName: 'Session',
      color: '#D6F84A',
    });
    if (!created.ok) throw new Error('expected ok');

    // Initial refreshTokenExpiresAt reflects the 30d inactivity timeout.
    expect(created.tokens.refreshTokenExpiresAt).toBeGreaterThanOrEqual(base.getTime() + 29 * DAY_MS);
    expect(created.tokens.refreshTokenExpiresAt).toBeLessThanOrEqual(base.getTime() + 31 * DAY_MS);

    // Refreshing every 20 days keeps the session alive past 30d up to 90d.
    let refreshToken = created.tokens.refreshToken;
    for (const day of [20, 40, 60, 80]) {
      vi.setSystemTime(new Date(base.getTime() + day * DAY_MS));
      const refreshed = await t.mutation(api.auth.refreshSession, { refreshToken });
      expect(refreshed.kind).toBe('rotated');
      if (refreshed.kind !== 'rotated') throw new Error('expected rotated');
      refreshToken = refreshed.tokens.refreshToken;
      if (day === 80) {
        expect(refreshed.tokens.refreshTokenExpiresAt).toBeLessThanOrEqual(base.getTime() + 90 * DAY_MS + 1000);
      }
    }

    // Past 90d max lifetime, session expires even after recent refresh.
    vi.setSystemTime(new Date(base.getTime() + 91 * DAY_MS));
    const expiredMax = await t.mutation(api.auth.refreshSession, { refreshToken });
    expect(expiredMax).toEqual({ kind: 'noSession' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Inactivity timeout: a fresh session not refreshed for 31 days expires.
    const idleStart = Date.now();
    const idleBoot = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 60001, firstName: 'Session', authDateSec: Math.floor(idleStart / 1000) }),
    });
    if (idleBoot.status !== 'signedIn') throw new Error('expected signedIn');
    vi.setSystemTime(new Date(idleStart + 31 * DAY_MS));
    expect(await t.mutation(api.auth.refreshSession, { refreshToken: idleBoot.tokens.refreshToken })).toEqual({
      kind: 'noSession',
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });

  it('adds a web password with recovery code, enables web sign-in, and guards unlinkTelegram', async () => {
    const t = backend();
    const initData = await makeInitData({ id: 44401, firstName: 'Zara' });
    const booted = await t.mutation(api.telegram.boot, { initData });
    if (booted.status !== 'unlinked') throw new Error('expected unlinked');

    const created = await t.mutation(api.telegram.completeNewAccount, {
      linkToken: booted.linkToken,
      handle: 'zara_play',
      displayName: 'Zara',
      color: '#5CA8FF',
    });
    if (!created.ok) throw new Error('expected ok');
    const asZara = t.withIdentity(authTest.sessionIdentity(created.tokens));

    // Cannot unlink Telegram while passwordless.
    expect(await asZara.mutation(api.telegram.unlinkTelegram, {})).toEqual({
      ok: false,
      code: 'NEEDS_PASSWORD',
    });

    // Rejects weak password without setting hasPassword.
    expect(await asZara.mutation(api.telegram.setWebPassword, { password: 'short' })).toMatchObject({
      ok: false,
      code: 'PASSWORD_TOO_SHORT',
    });
    expect(await asZara.query(api.users.me, {})).toMatchObject({
      hasPassword: false,
      hasRecovery: false,
      telegramLinked: true,
    });

    // Sets password + recovery code and enables web sign-in and recovery reset.
    const setRes = await asZara.mutation(api.telegram.setWebPassword, { password: PASSWORD });
    expect(setRes).toMatchObject({
      ok: true,
      recoveryCode: expect.stringMatching(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){4}$/),
    });
    if (!setRes.ok) throw new Error('expected ok');

    expect(await asZara.query(api.users.me, {})).toMatchObject({
      hasPassword: true,
      hasRecovery: true,
      telegramLinked: true,
    });

    const webLogin = await t.mutation(api.auth.signInWithUsernamePassword, {
      username: 'zara_play',
      password: PASSWORD,
    });
    expect(webLogin.status).toBe('complete');

    const reset = await t.mutation(api.recovery.resetPassword, {
      handle: 'zara_play',
      code: setRes.recoveryCode,
      newPassword: 'another strong passphrase',
    });
    expect(reset).toMatchObject({ ok: true });

    // Now Telegram can be unlinked, and booting the same Telegram ID becomes unlinked again.
    expect(await asZara.mutation(api.telegram.unlinkTelegram, {})).toEqual({ ok: true });
    expect(await asZara.query(api.users.me, {})).toMatchObject({
      hasPassword: true,
      telegramLinked: false,
    });

    const afterUnlink = await t.mutation(api.telegram.boot, { initData });
    expect(afterUnlink.status).toBe('unlinked');
  });

  it('stores valid avatar on completeNewAccount and ignores empty or invalid avatar cleanly', async () => {
    const t = backend();

    const bootValid = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 55101, firstName: 'Ava' }),
    });
    if (bootValid.status !== 'unlinked') throw new Error('expected unlinked');
    const createdValid = await t.mutation(api.telegram.completeNewAccount, {
      linkToken: bootValid.linkToken,
      handle: 'ava_tg',
      displayName: 'Ava',
      color: '#D6F84A',
      avatar: 'bottts:bolt_01',
    });
    if (!createdValid.ok) throw new Error('expected ok');
    const asAva = t.withIdentity(authTest.sessionIdentity(createdValid.tokens));
    expect(await asAva.query(api.users.me, {})).toMatchObject({
      handle: 'ava_tg',
      avatar: 'bottts:bolt_01',
    });

    const bootBad = await t.mutation(api.telegram.boot, {
      initData: await makeInitData({ id: 55102, firstName: 'Leo' }),
    });
    if (bootBad.status !== 'unlinked') throw new Error('expected unlinked');
    const createdBad = await t.mutation(api.telegram.completeNewAccount, {
      linkToken: bootBad.linkToken,
      handle: 'leo_tg',
      displayName: 'Leo',
      color: '#5CA8FF',
      avatar: 'invalid:../bad',
    });
    expect(createdBad.ok).toBe(true);
    if (!createdBad.ok) throw new Error('expected ok');
    const asLeo = t.withIdentity(authTest.sessionIdentity(createdBad.tokens));
    const leoMe = await asLeo.query(api.users.me, {});
    expect(leoMe?.avatar).toBeUndefined();
  });
});
