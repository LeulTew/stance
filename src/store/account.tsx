import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ConvexError } from 'convex/values';
import { ConvexReactClient, useConvexAuth, useQuery } from 'convex/react';
import { ConvexAuthProvider, useAuthActions } from '@convex-dev/auth/react';
import { useSignInWithUsernamePassword, useSignUpWithUsernamePassword } from '@convex-dev/auth/methods/username-password/react';
import { api } from '../../convex/_generated/api';
import type { NotifyKind } from '../../convex/link';
import { buildTelegramMiniAppUrl, getRuntime, getSignedOutSuppressionKey, telegramBotUsername } from '../lib/runtime';
import { requestTelegramWriteAccess } from '../lib/telegram';
import { createConvexRemote, toProfile, watchCircle, withTimeout } from '../lib/convexRemote';
import type { Remote } from '../lib/sync';
import type { FriendSearchResult, FriendSuggestion } from '../types/stance';
import { AppProvider } from './useAppStore';

/** `timedOut`: no answer in time, but the server may still have done it. */
export type AuthResult = { error: string | null; timedOut?: boolean };

export type TgBootState = 'idle' | 'booting' | 'unlinked' | 'expired' | 'rateLimited' | 'unavailable' | 'error';

export type TgHint = { firstName: string; suggestedHandle: string };

export interface AccountBridge {
  /** True until Convex knows whether this device is signed in. */
  loading: boolean;
  authenticated: boolean;
  me:
    | {
        id: string;
        handle: string;
        displayName: string;
        color: string;
        avatar?: string;
        seenRelease?: string;
        createdAt: number;
        hasRecovery: boolean;
        hasPassword: boolean;
        telegramLinked: boolean;
        botDigestOptOut: boolean;
        notify?: Record<NotifyKind, boolean>;
      }
    | null
    | undefined;
  tgBootState: TgBootState;
  tgHint: TgHint | null;
  tgError: string | null;
  remote: (userId: string) => Remote;
  watch: (onChange: () => void) => () => void;
  handleAvailable: (handle: string) => Promise<boolean>;
  signUp: (handle: string, password: string) => Promise<AuthResult>;
  signIn: (handle: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  finishSignUp: (p: { displayName: string; color: string; avatar?: string }) => Promise<void>;
  updateProfile: (p: { displayName?: string; color?: string; avatar?: string | null }) => Promise<{ error: string | null }>;
  markReleaseSeen: (releaseId: string) => Promise<void>;
  createRecoveryCode: () => Promise<string>;
  createShortLink: (payload: string) => Promise<string>;
  getShortLink: (code: string) => Promise<string | null>;
  resetPassword: (handle: string, code: string, newPassword: string) => Promise<{ error: string | null; newCode?: string }>;
  requestFriend: (handle: string) => Promise<string>;
  respondFriend: (peerId: string, accept: boolean) => Promise<string>;
  removeFriend: (peerId: string) => Promise<string>;
  getFriendSuggestions: () => Promise<FriendSuggestion[]>;
  searchUsers: (query: string) => Promise<FriendSearchResult[]>;
  bootTelegram: (opts?: { force?: boolean }) => Promise<void>;
  completeTelegramSignUp: (p: { handle: string; displayName: string; color: string; avatar?: string }) => Promise<AuthResult>;
  signInAndLinkTelegram: (p: { handle: string; password: string }) => Promise<AuthResult>;
  setWebPassword: (password: string) => Promise<{ error: string | null; recoveryCode?: string }>;
  unlinkTelegram: () => Promise<{ error: string | null }>;
  deleteAccount: () => Promise<{ error: string | null }>;
  setDigestPreference: (optOut: boolean) => Promise<{ error: string | null }>;
  setNotify: (kind: NotifyKind, on: boolean) => Promise<{ error: string | null }>;
  /** Web → Telegram: a bot deep link that links this account when opened. */
  connectTelegram: () => Promise<{ link: string | null; error: string | null }>;
  redeemConnectCode: (code: string) => Promise<{ status: 'linked' | 'telegram_taken' | 'account_taken' | 'expired' | 'error'; handle?: string; error: string | null }>;
  /** Telegram → web: a one-time link that signs the browser or installed app into this account. */
  createWebLogin: () => Promise<{ url: string | null; error: string | null }>;
  redeemWebLogin: (token: string) => Promise<{ error: string | null; handle?: string }>;
  removeCustomQuestion: (id: string) => Promise<{ ok: boolean; error?: string }>;
  removeCustomStack: (id: string) => Promise<{ ok: boolean; error?: string }>;
  suppressTgAutoBoot: () => void;
  clearTgAutoBootSuppression: () => void;
}

const OFFLINE = 'No connection. Try again when u are online.';
const SLOW = 'The server is not answering. Check ur connection and try again.';

type UserError = { error: string; minimumLength?: number; maximumLength?: number; retryAfterMs?: number; cause?: unknown };

type BootResult =
  | { status: 'signedIn'; tokens: Parameters<ReturnType<typeof useAuthActions>['setSession']>[0]; userId: string }
  | { status: 'unlinked'; linkToken: string; hint: TgHint }
  | { status: 'expired' }
  | { status: 'rateLimited'; retryAfterMs: number }
  | { status: 'unavailable'; reason: 'TG_NOT_CONFIGURED' };

const inFlightBoots = new Map<string, Promise<BootResult>>();

function readSessionFlag(key: string): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeSessionFlag(key: string, on: boolean) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (on) sessionStorage.setItem(key, '1');
    else sessionStorage.removeItem(key);
  } catch {
    // storage can be blocked
  }
}

/** Plain words for every error the sign-in methods can return. */
export function describeAuthError(e: UserError): string {
  switch (e.error) {
    case 'USERNAME_TAKEN':
      return 'That handle is taken. Try another.';
    case 'USER_NOT_FOUND':
      return 'No account with that handle.';
    case 'INVALID_CREDENTIALS':
      return 'Wrong password.';
    case 'RATE_LIMITED':
      return `Too many tries. Wait ${Math.ceil((e.retryAfterMs ?? 60_000) / 1000)}s and try again.`;
    case 'PASSWORD_TOO_SHORT':
      return `Password needs ${e.minimumLength ?? 10}+ characters.`;
    case 'PASSWORD_TOO_LONG':
      return `Password can be at most ${e.maximumLength ?? 1000} characters.`;
    case 'PASSWORD_TOO_COMMON':
      return 'That password is too common. Pick a harder one.';
    case 'PASSWORD_HAS_SURROUNDING_WHITESPACE':
      return 'No spaces at the start or end of the password.';
    case 'USERNAME_TOO_SHORT':
    case 'USERNAME_TOO_LONG':
    case 'USERNAME_HAS_SURROUNDING_WHITESPACE':
    case 'USERNAME_HAS_INVALID_CHARACTERS':
      return 'Handle can only use a-z, 0-9 and _.';
    case 'NO_PASSWORD':
      return 'That account has no password yet. Reopen Telegram or use recovery.';
    case 'ACCOUNT_ALREADY_LINKED':
      return 'That @handle is already linked to another Telegram account.';
    case 'NEEDS_PASSWORD':
      return 'Set a web password before unlinking Telegram.';
    case 'TOKEN_EXPIRED':
    case 'TOKEN_USED':
    case 'TOKEN_INVALID':
      return 'Telegram link expired. Trying again.';
    case 'TG_ALREADY_LINKED':
      return 'This Telegram is already linked. Signing u in.';
    default:
      return navigator.onLine ? 'Something went wrong. Try again.' : 'No connection. Try again when u are online.';
  }
}

function Bridge({ client, children }: { client: ConvexReactClient; children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : 'skip');
  const { setSession, signOut } = useAuthActions();
  const { signIn } = useSignInWithUsernamePassword(api.auth);
  const { signUp } = useSignUpWithUsernamePassword(api.auth);

  const runtime = getRuntime();
  const rawInitData = runtime.isTma ? runtime.telegram?.initData ?? null : null;
  const suppressedKey = getSignedOutSuppressionKey(runtime);

  const [tgBootState, setTgBootState] = useState<TgBootState>('idle');
  const [tgHint, setTgHint] = useState<TgHint | null>(null);
  const [tgLinkToken, setTgLinkToken] = useState<string | null>(null);
  const [tgError, setTgError] = useState<string | null>(null);
  const linkTokenRef = useRef<string | null>(null);
  linkTokenRef.current = tgLinkToken;
  const tgBootRef = useRef<TgBootState>('idle');
  tgBootRef.current = tgBootState;

  const suppressTgAutoBoot = useCallback(() => {
    writeSessionFlag(suppressedKey, true);
    setTgLinkToken(null);
    setTgHint(null);
    setTgError(null);
    setTgBootState('idle');
  }, [suppressedKey]);

  const clearTgAutoBootSuppression = useCallback(() => {
    writeSessionFlag(suppressedKey, false);
  }, [suppressedKey]);

  const runBootRequest = useCallback(
    (initData: string): Promise<BootResult> => {
      const existing = inFlightBoots.get(initData);
      if (existing) return existing;
      const req = withTimeout(client.mutation(api.telegram.boot, { initData }) as Promise<BootResult>, 12_000).finally(() => {
        if (inFlightBoots.get(initData) === req) inFlightBoots.delete(initData);
      });
      inFlightBoots.set(initData, req);
      return req;
    },
    [client]
  );

  const bootTelegram = useCallback(
    async (opts?: { force?: boolean }) => {
      const rt = getRuntime();
      const initData = rt.telegram?.initData;
      if (!rt.isTma || !initData) return;
      if (opts?.force) writeSessionFlag(suppressedKey, false);
      if (!opts?.force && (tgBootRef.current === 'booting' || readSessionFlag(suppressedKey))) return;
      if (!navigator.onLine) {
        setTgBootState('error');
        setTgError(OFFLINE);
        return;
      }

      setTgBootState('booting');
      setTgError(null);
      try {
        const res = await runBootRequest(initData);
        if (res.status === 'signedIn') {
          writeSessionFlag(suppressedKey, false);
          setTgLinkToken(null);
          setTgHint(null);
          await setSession(res.tokens);
          setTgBootState('idle');
          return;
        }
        if (res.status === 'unlinked') {
          setTgLinkToken(res.linkToken);
          setTgHint(res.hint);
          setTgBootState('unlinked');
          return;
        }
        if (res.status === 'expired') {
          setTgLinkToken(null);
          setTgBootState('expired');
          setTgError('Telegram login timed out. Reopen Stance from Telegram, or use ur handle.');
          return;
        }
        if (res.status === 'rateLimited') {
          const secs = Math.ceil(res.retryAfterMs / 1000);
          setTgBootState('rateLimited');
          setTgError(`Too many tries. Wait ${secs}s and try again.`);
          return;
        }
        setTgBootState('unavailable');
        setTgError('Telegram 1-tap login is off on this preview. Use ur handle.');
      } catch {
        setTgBootState('error');
        setTgError(SLOW);
      }
    },
    [runBootRequest, setSession, suppressedKey]
  );

  useEffect(() => {
    const surface = runtime.isTma ? 'tma' : runtime.isStandalone ? 'pwa' : 'web';
    const pingKey = `stance_pinged_${surface}_${me?.id ?? 'anon'}`;
    try {
      if (sessionStorage.getItem(pingKey)) return;
      sessionStorage.setItem(pingKey, '1');
    } catch {
      // ignore storage failure
    }
    void client.mutation(api.analytics.trackEvent, { kind: 'app_open', surface }).catch(() => {});
  }, [client, runtime.isTma, runtime.isStandalone, me?.id]);

  useEffect(() => {
    if (!runtime.isTma || isLoading || isAuthenticated) return;
    if (!rawInitData || tgBootState !== 'idle') return;
    if (readSessionFlag(suppressedKey)) return;
    void bootTelegram();
  }, [runtime.isTma, isLoading, isAuthenticated, rawInitData, tgBootState, suppressedKey, bootTelegram]);

  const account = useMemo<AccountBridge>(
    () => ({
      loading: isLoading || (isAuthenticated && me === undefined) || (runtime.isTma && !isAuthenticated && tgBootState === 'booting'),
      authenticated: isAuthenticated,
      me,
      tgBootState,
      tgHint,
      tgError,
      remote: (userId) => createConvexRemote(client, userId),
      watch: (onChange) => watchCircle(client, onChange),
      handleAvailable: (handle) => withTimeout(client.query(api.users.handleAvailable, { handle }), 8000),
      async signUp(handle, password) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          const r = await withTimeout(signUp({ username: handle, password }));
          return { error: r.status === 'complete' ? null : describeAuthError(r.userError as UserError) };
        } catch {
          return { error: SLOW, timedOut: true };
        }
      },
      async signIn(handle, password) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          const r = await withTimeout(signIn({ username: handle, password }));
          return { error: r.status === 'complete' ? null : describeAuthError(r.userError as UserError) };
        } catch {
          return { error: SLOW };
        }
      },
      signOut,
      async finishSignUp(p) {
        await withTimeout(
          client.mutation(api.users.finishSignUp, {
            displayName: p.displayName,
            color: p.color,
            ...(p.avatar ? { avatar: p.avatar } : {}),
          })
        );
      },
      async updateProfile(p) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          await withTimeout(client.mutation(api.users.updateProfile, p));
          return { error: null };
        } catch (e) {
          if (e instanceof ConvexError) {
            const data = e.data as { code?: string; message?: string } | undefined;
            if (data?.code === 'BAD_NAME') return { error: data.message || 'Type a display name.' };
            if (data?.code === 'BAD_COLOR') return { error: data.message || 'Pick a valid color.' };
            if (data?.code === 'BAD_AVATAR') return { error: data.message || 'Invalid sticker look.' };
          }
          const msg = e instanceof Error ? e.message : '';
          if (msg.includes('BAD_NAME')) return { error: 'Type a display name.' };
          if (msg.includes('BAD_COLOR')) return { error: 'Pick a valid color.' };
          if (msg.includes('BAD_AVATAR')) return { error: 'Invalid sticker look.' };
          return { error: navigator.onLine ? SLOW : OFFLINE };
        }
      },
      async markReleaseSeen(releaseId) {
        if (!navigator.onLine) return;
        try {
          await withTimeout(client.mutation(api.users.markReleaseSeen, { releaseId }));
        } catch {
          // Local storage dismissal still prevents repeat banners on this device.
        }
      },
      createRecoveryCode: () => withTimeout(client.mutation(api.recovery.createCode, {})),
      createShortLink: (payload) => withTimeout(client.mutation(api.challenges.create, { payload }), 8000),
      getShortLink: (code) => withTimeout(client.query(api.challenges.get, { code })),
      async resetPassword(handle, code, newPassword) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          const r = await withTimeout(client.mutation(api.recovery.resetPassword, { handle, code, newPassword }));
          if (r.ok) return { error: null, newCode: r.newCode };
          return { error: /^[A-Z_]+$/.test(r.error) ? describeAuthError({ error: r.error }) : r.error };
        } catch {
          return { error: SLOW };
        }
      },
      requestFriend: (handle) => withTimeout(client.mutation(api.friends.request, { handle })),
      respondFriend: (peerId, accept) => withTimeout(client.mutation(api.friends.respond, { peerId, accept })),
      removeFriend: (peerId) => withTimeout(client.mutation(api.friends.remove, { peerId })),
      async getFriendSuggestions() {
        const rows = await withTimeout(client.query(api.friends.suggestions, {}));
        return rows.map((row) => ({
          profile: toProfile(row.profile),
          mutualCount: row.mutualCount,
          mutualNames: row.mutualNames,
          sharedQuestionsCount: row.sharedQuestionsCount,
        }));
      },
      async searchUsers(query) {
        if (!navigator.onLine) return [];
        const rows = await withTimeout(client.query(api.friends.searchUsers, { query }));
        return rows.map((row) => ({
          profile: toProfile(row.profile),
          relationship: row.relationship,
          mutualCount: row.mutualCount,
          mutualNames: row.mutualNames,
          sharedQuestionsCount: row.sharedQuestionsCount,
        }));
      },
      bootTelegram,
      suppressTgAutoBoot,
      clearTgAutoBootSuppression,
      async completeTelegramSignUp({ handle, displayName, color, avatar }) {
        if (!navigator.onLine) return { error: OFFLINE };
        const linkToken = linkTokenRef.current;
        if (!linkToken) return { error: 'Reopen Stance from Telegram to finish.' };
        try {
          const r = await withTimeout(
            client.mutation(api.telegram.completeNewAccount, {
              linkToken,
              handle,
              displayName,
              color,
              ...(avatar ? { avatar } : {}),
            })
          );
          if (r.ok) {
            writeSessionFlag(suppressedKey, false);
            setTgLinkToken(null);
            setTgHint(null);
            setTgBootState('idle');
            await setSession(r.tokens as Parameters<typeof setSession>[0]);
            void requestTelegramWriteAccess();
            return { error: null };
          }
          if ('retryBoot' in r && r.retryBoot) {
            setTgLinkToken(null);
            setTgBootState('idle');
            void bootTelegram({ force: true });
          }
          const errObj = ('userError' in r && r.userError ? r.userError : { error: r.code }) as UserError;
          return { error: describeAuthError(errObj) };
        } catch {
          return { error: SLOW };
        }
      },
      async signInAndLinkTelegram({ handle, password }) {
        if (!navigator.onLine) return { error: OFFLINE };
        const linkToken = linkTokenRef.current;
        if (!linkToken) return { error: 'Reopen Stance from Telegram to link.' };
        try {
          const r = await withTimeout(client.mutation(api.telegram.signInAndLink, { handle, password, linkToken }));
          if (r.ok) {
            writeSessionFlag(suppressedKey, false);
            setTgLinkToken(null);
            setTgHint(null);
            setTgBootState('idle');
            await setSession(r.tokens as Parameters<typeof setSession>[0]);
            void requestTelegramWriteAccess();
            return { error: null };
          }
          if ('retryBoot' in r && r.retryBoot) {
            setTgLinkToken(null);
            setTgBootState('idle');
            void bootTelegram({ force: true });
          }
          const errObj = ('userError' in r && r.userError ? r.userError : { error: r.code }) as UserError;
          return { error: describeAuthError(errObj) };
        } catch {
          return { error: SLOW };
        }
      },
      async setWebPassword(password) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          const r = await withTimeout(client.mutation(api.telegram.setWebPassword, { password }));
          if (r.ok) return { error: null, recoveryCode: r.recoveryCode };
          return { error: describeAuthError(r.userError as UserError) };
        } catch {
          return { error: SLOW };
        }
      },
      async unlinkTelegram() {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          const r = await withTimeout(client.mutation(api.telegram.unlinkTelegram, {}));
          if (r.ok) return { error: null };
          return { error: describeAuthError({ error: r.code }) };
        } catch {
          return { error: SLOW };
        }
      },
      async deleteAccount() {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          await withTimeout(client.mutation(api.users.deleteAccount, {}));
          return { error: null };
        } catch {
          return { error: SLOW };
        }
      },
      async setNotify(kind, on) {
        try {
          await withTimeout(client.mutation(api.link.setNotify, { kind, on }));
          return { error: null };
        } catch {
          return { error: SLOW };
        }
      },
      async connectTelegram() {
        const bot = telegramBotUsername();
        if (!bot) return { link: null, error: 'Telegram is not set up yet.' };
        try {
          const r = await withTimeout(client.mutation(api.link.createConnectCode, {}));
          if (r.status === 'linked') return { link: null, error: 'Already connected.' };
          const link = buildTelegramMiniAppUrl(`link_${r.code}`) ?? `https://t.me/${bot}?start=c_${r.code}`;
          return { link, error: null };
        } catch {
          return { link: null, error: SLOW };
        }
      },
      async redeemConnectCode(code) {
        const initData = getRuntime().telegram?.initData;
        if (!initData) {
          return { status: 'error', error: 'Open this link inside Telegram.' };
        }
        try {
          const r = await withTimeout(client.mutation(api.link.linkByConnectCodeFromTma, { code, initData }));
          if (r.status === 'linked') {
            await setSession(r.tokens);
            void requestTelegramWriteAccess();
            return { status: 'linked', handle: r.handle, error: null };
          }
          if (r.status === 'telegram_taken') {
            return {
              status: 'telegram_taken',
              handle: r.handle,
              error: `This Telegram is already linked to @${r.handle}. Delete or unlink @${r.handle} on Ur account first, then tap Connect Telegram again.`,
            };
          }
          if (r.status === 'account_taken') {
            return {
              status: 'account_taken',
              handle: r.handle,
              error: `@${r.handle} is already linked to another Telegram.`,
            };
          }
          return {
            status: 'expired',
            error: 'That link expired. Go back to the app and tap Connect Telegram again.',
          };
        } catch {
          return { status: 'error', error: SLOW };
        }
      },
      async createWebLogin() {
        try {
          const token = await withTimeout(client.mutation(api.link.createWebLogin, {}));
          return { url: `${window.location.origin}/l/${token}`, error: null };
        } catch {
          return { url: null, error: SLOW };
        }
      },
      async redeemWebLogin(token) {
        try {
          const r = await withTimeout(client.mutation(api.link.redeemWebLogin, { token }));
          if (r.status !== 'signedIn') return { error: r.status === 'expired' ? 'That link expired. Get a new one from the bot with /web.' : 'That link already worked once or is wrong. Get a new one with /web.' };
          await setSession(r.tokens as Parameters<typeof setSession>[0]);
          return { error: null, handle: r.handle };
        } catch {
          return { error: SLOW };
        }
      },
      async setDigestPreference(optOut) {
        if (!navigator.onLine) return { error: OFFLINE };
        try {
          await withTimeout(client.mutation(api.users.setDigestPreference, { optOut }));
          return { error: null };
        } catch {
          return { error: SLOW };
        }
      },
      async removeCustomQuestion(id) {
        if (!navigator.onLine) return { ok: false, error: OFFLINE };
        try {
          await withTimeout(client.mutation(api.questions.remove, { id }));
          return { ok: true };
        } catch (e) {
          const msg = e instanceof Error ? e.message : '';
          if (msg.includes('NOT_OWNER')) return { ok: false, error: 'Only the creator can delete this question.' };
          if (msg.includes('BAD_ID')) return { ok: false, error: 'Invalid question id.' };
          return { ok: false, error: SLOW };
        }
      },
      async removeCustomStack(id) {
        if (!navigator.onLine) return { ok: false, error: OFFLINE };
        try {
          await withTimeout(client.mutation(api.stacks.remove, { id }));
          return { ok: true };
        } catch (e) {
          const msg = e instanceof Error ? e.message : '';
          if (msg.includes('NOT_OWNER')) return { ok: false, error: 'Only the creator can delete this stack.' };
          if (msg.includes('BAD_ID')) return { ok: false, error: 'Invalid stack id.' };
          return { ok: false, error: SLOW };
        }
      },
    }),
    [
      client,
      isLoading,
      isAuthenticated,
      me,
      runtime.isTma,
      tgBootState,
      tgHint,
      tgError,
      signIn,
      signUp,
      signOut,
      setSession,
      bootTelegram,
      suppressTgAutoBoot,
      clearTgAutoBootSuppression,
      suppressedKey,
    ]
  );

  return <AppProvider account={account}>{children}</AppProvider>;
}

const CONVEX_URL = import.meta.env.VITE_CONVEX_URL as string | undefined;
const client = CONVEX_URL ? new ConvexReactClient(CONVEX_URL) : null;
/** True when a Convex deployment is configured, so Convex hooks are safe to call. */
export const hasConvex = Boolean(client);

/** Accounts when a Convex deployment is configured; otherwise guest mode on this device. */
export function AccountProvider({ children }: { children: ReactNode }) {
  if (!client) return <AppProvider account={null}>{children}</AppProvider>;
  const runtime = getRuntime();
  return (
    <ConvexAuthProvider
      key={runtime.authNamespace ?? 'default'}
      client={client}
      api={api.auth}
      storageNamespace={runtime.authNamespace}
    >
      <Bridge client={client}>{children}</Bridge>
    </ConvexAuthProvider>
  );
}
