import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import questionsData from '../data/questions.json';
import packsData from '../data/packs.json';
import taxonomyData from '../data/taxonomy.json';
import type { AccountBridge, AuthResult, TgBootState, TgHint } from './account';
import type { NotifyKind } from '../../convex/link';
import { formatPlural, sanitizeHandle } from '../lib/format';
import { migrateLegacyStorage } from '../lib/legacy';
import { openLocalStore } from '../lib/localDb';
import { getRuntime } from '../lib/runtime';
import { CURRENT_RELEASE, isReleaseUnseen, readDismissedRelease, writeDismissedRelease, type AppRelease } from '../lib/releases';
import { SyncEngine, type SyncStatus } from '../lib/sync';
import { newStackId } from '../lib/validate';
import { resolveCategory } from '../theme/palette';
import type { CuratedPack, CustomStack, FriendRecord, FriendSearchResult, FriendSuggestion, StanceQuestion, TaxonomyCategory, UserProfile } from '../types/stance';

/** Old pack ids that still appear in shared links. */
const DECK_ALIASES: Record<string, string> = { 'gf-close': 'closest-friends' };
/** Name and color picked at sign-up, kept until the server has them (survives a reload mid sign-up). */
const PENDING_PROFILE = 'stance_pending_profile';
const SAFE_MODE_KEY = 'stance_safe_mode';
const SKIPPED_PREFIX = 'stance_skipped:';
const ALL_TAXONOMY = taxonomyData as TaxonomyCategory[];

function readSkippedMap(owner: string): Record<string, true> {
  try {
    const raw = localStorage.getItem(`${SKIPPED_PREFIX}${owner}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return {};
    const out: Record<string, true> = {};
    for (const id of parsed) {
      if (typeof id === 'string' && id) out[id] = true;
    }
    return out;
  } catch {
    return {};
  }
}

function writeSkippedMap(owner: string, map: Record<string, true>): void {
  try {
    localStorage.setItem(`${SKIPPED_PREFIX}${owner}`, JSON.stringify(Object.keys(map)));
  } catch {
    // ignore storage quota errors
  }
}

interface AppContextValue {
  ready: boolean;
  accountsEnabled: boolean;
  /**
   * 'guest' only when the app runs without a backend. With one, nobody plays signed out:
   * 'loading' while the account is being checked or set up, then 'signedIn' or 'signedOut'.
   */
  authState: 'guest' | 'loading' | 'signedIn' | 'signedOut';
  /** True only when Convex server auth and loaded profile match the active player. */
  canMutateServer: boolean;
  hasPassword: boolean;
  telegramLinked: boolean;
  /** Which Telegram pings the player gets. */
  notify: Record<NotifyKind, boolean>;
  botDigestOptOut: boolean;
  tgBootState: TgBootState;
  tgHint: TgHint | null;
  tgError: string | null;
  user: UserProfile | null;
  unseenRelease: AppRelease | null;
  dismissRelease: (releaseId: string) => void;
  theme: 'dark';
  toggleTheme: () => void;
  baseQuestions: StanceQuestion[];
  customQuestions: StanceQuestion[];
  myCustomQuestions: StanceQuestion[];
  myStacks: CustomStack[];
  allQuestions: StanceQuestion[];
  packs: CuratedPack[];
  taxonomy: TaxonomyCategory[];
  safeMode: boolean;
  setSafeMode: (enabled: boolean) => void;
  stances: Record<string, string>;
  friends: FriendRecord[];
  friendSuggestions: FriendSuggestion[];
  sync: SyncStatus;
  syncNow: () => Promise<void>;
  refreshCircle: () => Promise<void>;
  refreshSuggestions: () => Promise<void>;
  searchFriends: (query: string) => Promise<FriendSearchResult[]>;
  /** False when the pick could not be saved (too long or empty). */
  setStance: (questionId: string, choice: string) => boolean;
  clearStance: (questionId: string) => void;
  skippedIds: Record<string, true>;
  skipQuestion: (questionId: string) => void;
  unskipQuestion: (questionId: string) => void;
  isHandleAvailable: (handle: string) => Promise<boolean | null>;
  /** Signed in with password auth, but no recovery code was ever made. */
  needsRecoveryCode: boolean;
  /** A short `/v/<code>` link for a long challenge link, or the long link if that fails. */
  shortenChallengeUrl: (longUrl: string) => Promise<string>;
  /** Returns a cached short link synchronously if already shortened on this session. */
  peekShortUrl: (longUrl: string) => string | null;
  /** The challenge text behind a short code, or null if there is none. */
  resolveShortLink: (code: string) => Promise<string | null>;
  /** Makes a new recovery code for the signed-in player and returns it (shown once). */
  createRecoveryCode: () => Promise<string>;
  resetPassword: (handle: string, code: string, newPassword: string) => Promise<{ error: string | null; newCode?: string }>;
  signUp: (params: { displayName: string; handle: string; monogramColor: string; avatar?: string; password: string }) => Promise<AuthResult>;
  signIn: (params: { handle: string; password: string }) => Promise<AuthResult>;
  /** Refuses (returns the count) when picks on this device have not reached the server, unless forced. */
  signOut: (opts?: { force?: boolean; skipSuppressBoot?: boolean }) => Promise<{ unsynced: number }>;
  bootTelegram: (opts?: { force?: boolean }) => Promise<void>;
  completeTelegramSignUp: (params: { displayName: string; handle: string; monogramColor: string; avatar?: string }) => Promise<AuthResult>;
  signInAndLinkTelegram: (params: { handle: string; password: string }) => Promise<AuthResult>;
  updateProfile: (params: { displayName?: string; color?: string; avatar?: string | null }) => Promise<{ error: string | null }>;
  setWebPassword: (password: string) => Promise<{ error: string | null; recoveryCode?: string }>;
  unlinkTelegram: () => Promise<{ error: string | null }>;
  deleteAccount: () => Promise<{ error: string | null }>;
  setDigestPreference: (optOut: boolean) => Promise<{ error: string | null }>;
  setNotify: (kind: NotifyKind, on: boolean) => Promise<{ error: string | null }>;
  connectTelegram: () => Promise<{ link: string | null; error: string | null }>;
  redeemConnectCode: (code: string) => Promise<{ status: 'linked' | 'telegram_taken' | 'account_taken' | 'expired' | 'error'; handle?: string; error: string | null }>;
  createWebLogin: () => Promise<{ url: string | null; error: string | null }>;
  redeemWebLogin: (token: string) => Promise<{ error: string | null; handle?: string }>;
  /** `friends`: they had already asked u, so u are friends now; `requested`: waiting on them. */
  addFriendByHandle: (handleInput: string) => Promise<{ ok: boolean; message: string; result?: 'friends' | 'requested' }>;
  acceptFriend: (friendId: string) => Promise<void>;
  declineFriend: (friendId: string) => Promise<void>;
  removeFriend: (friendId: string) => Promise<void>;
  publishCustomQuestion: (q: Omit<StanceQuestion, 'id' | 'isCustom' | 'creatorHandle'>, initialChoice?: string) => Promise<StanceQuestion>;
  deleteCustomQuestion: (questionId: string) => Promise<{ ok: boolean; error?: string }>;
  isCustomUnsynced: (questionId: string) => boolean;
  saveStack: (input: { id?: string; name: string; questionIds: string[]; createdAt?: number }) => Promise<CustomStack>;
  deleteStack: (stackId: string) => Promise<{ ok: boolean; error?: string }>;
  isStackUnsynced: (stackId: string) => boolean;
  importExternalCustomQuestions: (questions: StanceQuestion[]) => void;
  getDeckQuestions: (deckId: string) => { title: string; subtitle: string; questions: StanceQuestion[] };
}

const AppContext = createContext<AppContextValue | null>(null);

function newCustomId() {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `C${rand.slice(0, 16).toUpperCase()}`;
}

function pendingProfileKey() {
  const ns = getRuntime().authNamespace;
  return ns ? `${PENDING_PROFILE}:${ns}` : PENDING_PROFILE;
}

function readPending(): { displayName: string; color: string; avatar?: string } | null {
  try {
    const raw = localStorage.getItem(pendingProfileKey());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * App state. `account` is the bridge to Convex accounts (see account.tsx); it is null when the
 * app runs without a backend, in which case everything works as a guest on this device.
 */
export function AppProvider({ account, children }: { account: AccountBridge | null; children: React.ReactNode }) {
  const runtime = getRuntime();
  const guestOwner = runtime.guestOwnerKey;
  const lastOwnerKey = runtime.lastOwnerKey;
  const localStore = useMemo(() => openLocalStore(), []);
  const channel = useMemo(() => {
    if (typeof BroadcastChannel === 'undefined') return null;
    const ch = runtime.authNamespace ? `stance-sync:${runtime.authNamespace}` : 'stance-sync';
    return new BroadcastChannel(ch);
  }, [runtime.authNamespace]);
  const engine = useMemo(() => new SyncEngine(localStore, () => channel?.postMessage('changed'), guestOwner), [localStore, channel, guestOwner]);
  const engineState = useSyncExternalStore(
    useCallback((fn) => engine.subscribe(fn), [engine]),
    () => engine.getState()
  );
  const [booted, setBooted] = useState(false);
  const [safeMode, setSafeModeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SAFE_MODE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const setSafeMode = useCallback((enabled: boolean) => {
    setSafeModeState(enabled);
    try {
      localStorage.setItem(SAFE_MODE_KEY, enabled ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, []);
  const [skippedIds, setSkippedIds] = useState<Record<string, true>>(() => readSkippedMap(engineState.owner));
  useEffect(() => {
    setSkippedIds(readSkippedMap(engineState.owner));
  }, [engineState.owner]);
  const skipQuestion = useCallback(
    (questionId: string) => {
      setSkippedIds((prev) => {
        if (prev[questionId]) return prev;
        const next = { ...prev, [questionId]: true as const };
        writeSkippedMap(engineState.owner, next);
        return next;
      });
    },
    [engineState.owner]
  );
  const unskipQuestion = useCallback(
    (questionId: string) => {
      setSkippedIds((prev) => {
        if (!prev[questionId]) return prev;
        const next = { ...prev };
        delete next[questionId];
        writeSkippedMap(engineState.owner, next);
        return next;
      });
    },
    [engineState.owner]
  );
  const [liveUser, setLiveUser] = useState<string | null>(null);
  const [friendSuggestions, setFriendSuggestions] = useState<FriendSuggestion[]>([]);
  const suggestionsReqRef = useRef(0);
  const switching = useRef<Promise<void>>(Promise.resolve());
  const accountRef = useRef(account);
  accountRef.current = account;

  const baseQuestions = useMemo(() => questionsData as StanceQuestion[], []);
  const packs = useMemo(() => packsData as CuratedPack[], []);

  /** Points the engine at a player (or the guest) and starts syncing. Calls run one at a time. */
  const switchTo = useCallback(
    (uid: string | null) => {
      const run = async () => {
        const owner = uid ?? guestOwner;
        if (owner === engine.owner && (owner === guestOwner || engine.remote)) return;
        setLiveUser(null);
        if (!uid) {
          await localStore.setKv(lastOwnerKey, guestOwner);
          await engine.switchOwner(guestOwner, null);
          return;
        }
        const acc = accountRef.current;
        if (!acc) return;
        await localStore.setKv(lastOwnerKey, uid);
        await engine.switchOwner(uid, acc.remote(uid), { adoptGuest: engine.owner === guestOwner });
        setLiveUser(uid);
        // Not awaited: a slow network must never hold up the next account switch.
        void engine.syncNow();
      };
      switching.current = switching.current.then(run, run);
      return switching.current;
    },
    [engine, localStore, guestOwner, lastOwnerKey]
  );

  // Boot: old storage (Web/PWA only), then this runtime's last player, shown at once (works offline).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!runtime.isTma) {
        try {
          await migrateLegacyStorage(localStore);
        } catch (e) {
          console.error(e);
        }
      }
      const last = accountRef.current ? ((await localStore.getKv<string>(lastOwnerKey)) ?? guestOwner) : guestOwner;
      await engine.load(last, null);
      if (cancelled) return;
      setBooted(true);
      if (!engine.status.persistent) {
        toast.warning('This browser is blocking storage, so picks vanish when u close it. Make an account to keep them.', { duration: 8000 });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [engine, localStore, runtime.isTma, guestOwner, lastOwnerKey]);

  // Follow the account: signed in (with a finished profile) or signed out.
  const meId = account?.me?.id ?? null;
  const meHandle = account?.me?.handle ?? null;
  const authKnown = account ? !account.loading : true;
  const authenticated = account?.authenticated ?? false;
  const online = engineState.status.online;
  useEffect(() => {
    const acc = accountRef.current;
    if (!booted || !acc || !authKnown) return;
    if (!authenticated) {
      // Offline, an expired token can't be refreshed; keep showing this player's own data until we know.
      if (!online && engine.owner !== guestOwner) return;
      void switchTo(null);
      return;
    }
    if (!meId) return;
    if (!meHandle) {
      // Account made, profile not saved yet (first sign-in, or a reload mid sign-up).
      const pending = readPending();
      void acc
        .finishSignUp(pending ?? { displayName: '', color: '#D6F84A' })
        .then(() => {
          try {
            localStorage.removeItem(pendingProfileKey());
          } catch {
            // ignore
          }
        })
        .catch((e) => {
          console.error(e);
          toast.error('Could not finish setting up ur account. We will try again when u reopen the app.');
        });
      return;
    }
    void switchTo(meId);
  }, [booted, authKnown, authenticated, meId, meHandle, online, engine, guestOwner, switchTo]);

  // Live updates for this player's circle.
  useEffect(() => {
    const acc = accountRef.current;
    if (!liveUser || !acc) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = acc.watch(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void engine.pull(), 300);
    });
    return () => {
      if (timer) clearTimeout(timer);
      stop();
    };
  }, [engine, liveUser]);

  // Keep in step with other tabs, the network, and the app coming back to the front.
  useEffect(() => {
    const onMessage = () => void engine.reloadFromDisk();
    channel?.addEventListener('message', onMessage);
    const goOnline = () => engine.setOnline(true);
    const goOffline = () => engine.setOnline(false);
    const visible = () => {
      if (document.visibilityState === 'visible') void engine.syncNow();
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    document.addEventListener('visibilitychange', visible);
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible') void engine.pull();
    }, 60_000);
    return () => {
      channel?.removeEventListener('message', onMessage);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      document.removeEventListener('visibilitychange', visible);
      window.clearInterval(tick);
    };
  }, [engine, channel]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'dark');
  }, []);

  const toggleTheme = useCallback(() => {}, []);

  const signedIn = engineState.owner !== guestOwner;
  const live = account?.me && account.me.handle && account.me.id === engineState.owner ? account.me : null;
  const canMutateServer = Boolean(live);
  const user: UserProfile | null = useMemo(
    () =>
      signedIn
        ? live
          ? {
              id: live.id,
              handle: live.handle,
              displayName: live.displayName,
              monogramColor: live.color,
              ...(live.avatar ? { avatar: live.avatar } : {}),
              ...(live.seenRelease ? { seenRelease: live.seenRelease } : {}),
              createdAt: new Date(live.createdAt).toISOString(),
            }
          : engineState.snapshot?.profile ?? null
        : null,
    [signedIn, live, engineState.snapshot?.profile]
  );
  const friends = useMemo(() => (signedIn ? engineState.snapshot?.friends ?? [] : []), [signedIn, engineState.snapshot]);

  const customQuestions = useMemo(() => {
    const byId = new Map<string, StanceQuestion>();
    for (const q of engineState.snapshot?.customQuestions ?? []) byId.set(q.id, q);
    for (const c of engineState.customs) if (!byId.has(c.question.id)) byId.set(c.question.id, c.question);
    return [...byId.values()];
  }, [engineState.snapshot, engineState.customs]);

  const myCustomQuestions = useMemo(() => {
    const byId = new Map<string, StanceQuestion>();
    for (const q of engineState.snapshot?.customQuestions ?? []) {
      if (user && q.creatorHandle === user.handle) byId.set(q.id, q);
    }
    for (const c of engineState.customs) {
      if (c.source === 'mine' && !byId.has(c.question.id)) {
        byId.set(c.question.id, c.question);
      }
    }
    return [...byId.values()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }, [engineState.snapshot, engineState.customs, user]);

  const myStacks = useMemo(
    () =>
      engineState.stacks
        .map((s) => s.stack)
        .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt),
    [engineState.stacks]
  );

  const allQuestions = useMemo(() => [...baseQuestions, ...customQuestions], [baseQuestions, customQuestions]);

  const setStance = useCallback(
    (questionId: string, choice: string) => {
      const ok = engine.setStance(questionId, choice);
      if (ok) unskipQuestion(questionId);
      return ok;
    },
    [engine, unskipQuestion]
  );
  const clearStance = useCallback((questionId: string) => void engine.setStance(questionId, null), [engine]);
  const syncNow = useCallback(() => engine.syncNow(), [engine]);

  const refreshSuggestions = useCallback(async () => {
    const acc = accountRef.current;
    if (!signedIn) {
      suggestionsReqRef.current += 1;
      setFriendSuggestions([]);
      return;
    }
    if (!acc || !canMutateServer || !engineState.status.online) return;
    const reqId = ++suggestionsReqRef.current;
    try {
      const list = await acc.getFriendSuggestions();
      if (suggestionsReqRef.current === reqId) {
        setFriendSuggestions(list);
      }
    } catch {
      // keep existing suggestions on transient network/query failure
    }
  }, [signedIn, canMutateServer, engineState.status.online]);

  useEffect(() => {
    if (!signedIn) {
      suggestionsReqRef.current += 1;
      setFriendSuggestions([]);
      return;
    }
    if (canMutateServer && engineState.status.online) {
      void refreshSuggestions();
    }
  }, [signedIn, canMutateServer, engineState.status.online, refreshSuggestions]);

  const refreshCircle = useCallback(async () => {
    if (engine.pendingCount() > 0) await engine.push();
    await engine.pull();
    await refreshSuggestions();
  }, [engine, refreshSuggestions]);

  const isHandleAvailable = useCallback(async (handle: string) => {
    const acc = accountRef.current;
    if (!acc) return null;
    try {
      return await acc.handleAvailable(handle);
    } catch {
      return null;
    }
  }, []);

  const shortUrlCacheRef = useRef(new Map<string, string>());

  const peekShortUrl = useCallback(
    (longUrl: string) => shortUrlCacheRef.current.get(longUrl) ?? null,
    []
  );

  const shortenChallengeUrl = useCallback(async (longUrl: string) => {
    const cached = shortUrlCacheRef.current.get(longUrl);
    if (cached) return cached;
    const acc = accountRef.current;
    const marker = '/verdict/';
    const at = longUrl.indexOf(marker);
    if (!acc || !acc.authenticated || !acc.me?.handle || acc.me.id !== engine.owner || at === -1 || !navigator.onLine) {
      return longUrl;
    }
    try {
      const code = await acc.createShortLink(longUrl.slice(at + marker.length));
      const short = `${longUrl.slice(0, at)}/v/${code}`;
      shortUrlCacheRef.current.set(longUrl, short);
      return short;
    } catch {
      return longUrl;
    }
  }, [engine]);

  const resolveShortLink = useCallback(async (code: string) => {
    const acc = accountRef.current;
    if (!acc) return null;
    return acc.getShortLink(code);
  }, []);

  const createRecoveryCode = useCallback(async () => {
    const acc = accountRef.current;
    if (!acc) throw new Error('Accounts are not switched on yet.');
    return acc.createRecoveryCode();
  }, []);

  const resetPassword = useCallback<AppContextValue['resetPassword']>(async (handle, code, newPassword) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    return acc.resetPassword(sanitizeHandle(handle), code, newPassword);
  }, []);

  const signUp = useCallback<AppContextValue['signUp']>(async (p) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    const handle = sanitizeHandle(p.handle);
    if (!p.displayName.trim()) return { error: 'Enter a name.' };
    if (handle.length < 3) return { error: 'Handle needs 3+ letters, numbers or _.' };
    try {
      localStorage.setItem(
        pendingProfileKey(),
        JSON.stringify({
          displayName: p.displayName.trim(),
          color: p.monogramColor,
          ...(p.avatar ? { avatar: p.avatar } : {}),
        })
      );
    } catch {
      // the profile falls back to the handle and default color
    }
    return acc.signUp(handle, p.password);
  }, []);

  const signIn = useCallback<AppContextValue['signIn']>(async (p) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    return acc.signIn(sanitizeHandle(p.handle), p.password);
  }, []);

  const signOut = useCallback<AppContextValue['signOut']>(
    async (opts) => {
      if (engine.owner === guestOwner) return { unsynced: 0 };
      await engine.push();
      const unsynced = await engine.pendingOnDisk();
      if (unsynced > 0 && !opts?.force) return { unsynced };
      const owner = engine.owner;
      if (runtime.isTma && !opts?.skipSuppressBoot) {
        accountRef.current?.suppressTgAutoBoot();
      }
      await accountRef.current?.signOut();
      await switchTo(null);
      // A pick another tab made in the last instant stays for the next sign-in, unless forced.
      await localStore.clearOwner(owner, { keepUnsent: !opts?.force });
      return { unsynced: 0 };
    },
    [engine, guestOwner, localStore, runtime.isTma, switchTo]
  );

  const bootTelegram = useCallback<AppContextValue['bootTelegram']>(async (opts) => {
    const acc = accountRef.current;
    if (!acc) return;
    await acc.bootTelegram(opts);
  }, []);

  const completeTelegramSignUp = useCallback<AppContextValue['completeTelegramSignUp']>(async (p) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    const cleanHandle = sanitizeHandle(p.handle);
    if (!p.displayName.trim()) return { error: 'Enter a name.' };
    if (cleanHandle.length < 3) return { error: 'Handle needs 3+ letters, numbers or _.' };
    return acc.completeTelegramSignUp({
      handle: cleanHandle,
      displayName: p.displayName.trim(),
      color: p.monogramColor,
      ...(p.avatar ? { avatar: p.avatar } : {}),
    });
  }, []);

  const signInAndLinkTelegram = useCallback<AppContextValue['signInAndLinkTelegram']>(async (p) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    const cleanHandle = sanitizeHandle(p.handle);
    if (cleanHandle.length < 3) return { error: 'Type ur handle.' };
    return acc.signInAndLinkTelegram({ handle: cleanHandle, password: p.password });
  }, []);

  const updateProfile = useCallback<AppContextValue['updateProfile']>(
    async (params) => {
      const acc = accountRef.current;
      if (!acc || !canMutateServer) return { error: 'Sign in online to update ur profile.' };
      const res = await acc.updateProfile(params);
      if (!res.error) {
        void engine.pull();
      }
      return res;
    },
    [canMutateServer, engine]
  );

  const setWebPassword = useCallback<AppContextValue['setWebPassword']>(async (password) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    return acc.setWebPassword(password);
  }, []);

  const unlinkTelegram = useCallback<AppContextValue['unlinkTelegram']>(async () => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    const res = await acc.unlinkTelegram();
    if (!res.error && runtime.isTma) {
      await signOut({ force: true, skipSuppressBoot: true });
    }
    return res;
  }, [runtime.isTma, signOut]);

  const deleteAccount = useCallback<AppContextValue['deleteAccount']>(async () => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    const res = await acc.deleteAccount();
    if (!res.error) {
      await signOut({ force: true, skipSuppressBoot: true });
    }
    return res;
  }, [signOut]);

  const setNotify = useCallback<AppContextValue['setNotify']>(async (kind, on) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    return acc.setNotify(kind, on);
  }, []);
  const connectTelegram = useCallback<AppContextValue['connectTelegram']>(async () => {
    const acc = accountRef.current;
    if (!acc) return { link: null, error: 'Accounts are not switched on yet.' };
    return acc.connectTelegram();
  }, []);
  const redeemConnectCode = useCallback<AppContextValue['redeemConnectCode']>(async (code) => {
    const acc = accountRef.current;
    if (!acc) return { status: 'error', error: 'Accounts are not switched on yet.' };
    return acc.redeemConnectCode(code);
  }, []);
  const createWebLogin = useCallback<AppContextValue['createWebLogin']>(async () => {
    const acc = accountRef.current;
    if (!acc) return { url: null, error: 'Accounts are not switched on yet.' };
    return acc.createWebLogin();
  }, []);
  const redeemWebLogin = useCallback<AppContextValue['redeemWebLogin']>(async (token) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    return acc.redeemWebLogin(token);
  }, []);

  const setDigestPreference = useCallback<AppContextValue['setDigestPreference']>(async (optOut) => {
    const acc = accountRef.current;
    if (!acc) return { error: 'Accounts are not switched on yet.' };
    return acc.setDigestPreference(optOut);
  }, []);

  const friendAction = useCallback(
    async <T,>(fn: (acc: AccountBridge) => Promise<T>): Promise<T> => {
      const acc = accountRef.current;
      if (!acc) throw new Error('Accounts are not switched on yet.');
      if (!navigator.onLine) throw new Error('U are offline. Friend changes need a connection.');
      const out = await fn(acc);
      await engine.pull();
      await refreshSuggestions();
      return out;
    },
    [engine, refreshSuggestions]
  );

  const addFriendByHandle = useCallback<AppContextValue['addFriendByHandle']>(
    async (input) => {
      const handle = sanitizeHandle(input);
      if (handle.length < 2) return { ok: false, message: 'Type their @handle.' };
      if (!signedIn) return { ok: false, message: 'Make an account first so friends can find u.' };
      if (user && handle === user.handle) return { ok: false, message: 'That is u.' };
      let result: string;
      try {
        result = await friendAction((acc) => acc.requestFriend(handle));
      } catch (e) {
        return { ok: false, message: (e as Error).message };
      }
      switch (result) {
        case 'requested':
          return { ok: true, message: `Request sent to @${handle}.`, result: 'requested' };
        case 'accepted':
          return { ok: true, message: `U and @${handle} are friends now.`, result: 'friends' };
        case 'already_friends':
          return { ok: false, message: `@${handle} is already in ur circle.` };
        case 'self':
          return { ok: false, message: 'That is u.' };
        default:
          return { ok: false, message: `No one goes by @${handle}.` };
      }
    },
    [friendAction, signedIn, user]
  );

  const acceptFriend = useCallback(async (id: string) => void (await friendAction((acc) => acc.respondFriend(id, true))), [friendAction]);
  const declineFriend = useCallback(async (id: string) => void (await friendAction((acc) => acc.respondFriend(id, false))), [friendAction]);
  const removeFriend = useCallback(async (id: string) => void (await friendAction((acc) => acc.removeFriend(id))), [friendAction]);
  const searchFriends = useCallback<AppContextValue['searchFriends']>(
    async (query) => {
      const acc = accountRef.current;
      if (!acc || !signedIn || !navigator.onLine) return [];
      try {
        return await acc.searchUsers(query);
      } catch {
        return [];
      }
    },
    [signedIn],
  );

  const publishCustomQuestion = useCallback<AppContextValue['publishCustomQuestion']>(
    async (q, initialChoice) => {
      const created: StanceQuestion = {
        ...q,
        id: newCustomId(),
        isCustom: true,
        creatorHandle: user?.handle ?? 'u',
        createdAt: Date.now(),
      };
      const saved = engine.addCustom(created, 'mine');
      if (!saved) throw new Error('That question could not be saved.');
      if (initialChoice) engine.setStance(created.id, initialChoice);
      return created;
    },
    [engine, user]
  );

  const isCustomUnsynced = useCallback(
    (questionId: string) => engine.isCustomDirty(questionId),
    [engine, engineState.customs]
  );

  const deleteCustomQuestion = useCallback<AppContextValue['deleteCustomQuestion']>(
    async (questionId) => {
      if (signedIn && canMutateServer && navigator.onLine) {
        await engine.flushPush();
      }
      const unsynced = engine.isCustomDirty(questionId);
      let serverCascaded = false;
      if (signedIn && !unsynced) {
        if (!navigator.onLine) {
          return { ok: false, error: 'Go online to delete a posted question.' };
        }
        const acc = accountRef.current;
        if (!acc || !canMutateServer) {
          return { ok: false, error: 'Sign in online to delete this question.' };
        }
        const res = await acc.removeCustomQuestion(questionId);
        if (!res.ok) return res;
        serverCascaded = true;
      }
      engine.removeLocalCustom(questionId, { serverCascaded });
      engine.setStance(questionId, null);
      if (signedIn && canMutateServer && navigator.onLine) {
        void engine.pull();
      }
      return { ok: true };
    },
    [engine, signedIn, canMutateServer]
  );

  const saveStack = useCallback<AppContextValue['saveStack']>(
    async (input) => {
      const now = Date.now();
      const stack: CustomStack = {
        id: input.id ?? newStackId(),
        name: input.name.trim(),
        questionIds: [...new Set(input.questionIds)],
        createdAt: input.createdAt ?? now,
        updatedAt: now,
      };
      if (!engine.upsertStack(stack)) throw new Error('That stack could not be saved.');
      return stack;
    },
    [engine]
  );

  const isStackUnsynced = useCallback(
    (stackId: string) => engine.isStackDirty(stackId),
    [engine, engineState.stacks]
  );

  const deleteStack = useCallback<AppContextValue['deleteStack']>(
    async (stackId) => {
      if (signedIn && canMutateServer && navigator.onLine) {
        await engine.flushPush();
      }
      const unsynced = engine.isStackDirty(stackId);
      if (signedIn && !unsynced) {
        if (!navigator.onLine) {
          return { ok: false, error: 'Go online to delete a saved stack.' };
        }
        const acc = accountRef.current;
        if (!acc || !canMutateServer) {
          return { ok: false, error: 'Sign in online to delete this stack.' };
        }
        const res = await acc.removeCustomStack(stackId);
        if (!res.ok) return res;
      }
      engine.removeLocalStack(stackId);
      if (signedIn && canMutateServer && navigator.onLine) {
        void engine.pull();
      }
      return { ok: true };
    },
    [engine, signedIn, canMutateServer]
  );

  const importExternalCustomQuestions = useCallback(
    (questions: StanceQuestion[]) => {
      for (const q of questions) engine.addCustom(q, 'imported');
    },
    [engine]
  );

  const getDeckQuestions = useCallback(
    (rawId: string) => {
      const deckId = DECK_ALIASES[rawId] ?? rawId;
      const byId = new Map(allQuestions.map((q) => [q.id, q]));
      const fromIds = (ids: string[]) => ids.map((id) => byId.get(id)).filter((q): q is StanceQuestion => Boolean(q));

      const single = byId.get(deckId);
      if (single) return { title: single.category, subtitle: 'Single question', questions: [single] };

      const stack = myStacks.find((s) => s.id === deckId);
      if (stack) {
        const qs = fromIds(stack.questionIds);
        return { title: stack.name, subtitle: formatPlural(qs.length, 'card'), questions: qs };
      }

      const pack = packs.find((p) => p.id === deckId);
      if (pack) return { title: pack.name, subtitle: pack.bestFor, questions: fromIds(pack.questionIds) };

      if (deckId === 'all-106' || deckId === 'all') return { title: `All ${baseQuestions.length}`, subtitle: 'Complete bank', questions: baseQuestions };
      if (deckId === 'after-dark') {
        const spicy = baseQuestions.filter((q) => (q.spice ?? 1) >= 2);
        return { title: 'After Dark', subtitle: 'Spicy group-chat picks', questions: spicy };
      }
      if (deckId === 'friends-custom') return { title: 'Friend Questions', subtitle: 'From ur circle', questions: customQuestions };

      if (deckId.startsWith('sub-')) {
        const subId = deckId.slice(4);
        for (const cat of ALL_TAXONOMY) {
          const sub = cat.subcategories.find((s) => s.id === subId);
          if (sub) {
            const subQs = allQuestions.filter((q) => q.subcategory === sub.id);
            if (subQs.length) return { title: sub.label, subtitle: sub.description, questions: subQs };
          }
        }
      }

      const slugToCategory: Record<string, string> = {
        'cat-movies': 'Movies & Fandoms',
        'cat-anime': 'Anime & Cartoons',
        'cat-music': 'Music & Culture',
        'cat-sports': 'Sports',
        'cat-tech': 'Tech',
        'cat-gaming': 'Gaming',
        'cat-food': 'Food & Drinks',
        'cat-habits': 'Daily Habits',
        'cat-mindset': 'Mindset & Relationships',
        'cat-moral': 'Social & Moral Wars',
        'cat-trivia': 'Trivia & Mindbenders',
        'cat-2am': '2 AM Debates',
        'cat-ethio': 'Ethio & Habesha',
        'cat-after-dark': 'After Dark',
      };
      const decoded = decodeURIComponent(deckId);
      const rawCat = slugToCategory[decoded] ?? decoded;
      const resolvedCat = resolveCategory(rawCat);
      const catName = resolvedCat !== 'Custom' ? resolvedCat : rawCat;
      const catQuestions = allQuestions.filter((q) => q.category === catName);
      if (catQuestions.length) return { title: catName, subtitle: formatPlural(catQuestions.length, 'question'), questions: catQuestions };

      const fallback = packs[0];
      return { title: fallback.name, subtitle: fallback.bestFor, questions: fromIds(fallback.questionIds) };
    },
    [allQuestions, baseQuestions, customQuestions, myStacks, packs]
  );

  const authState: AppContextValue['authState'] = !account
    ? 'guest'
    : engineState.owner !== guestOwner
      ? 'signedIn'
      : account.loading || account.authenticated
        ? 'loading'
        : 'signedOut';

  const releaseOwnerKey = user?.id ?? 'guest';
  const [dismissedReleaseId, setDismissedReleaseId] = useState<string | null>(() => readDismissedRelease('guest'));

  useEffect(() => {
    setDismissedReleaseId(readDismissedRelease(releaseOwnerKey));
  }, [releaseOwnerKey]);

  useEffect(() => {
    if (live?.seenRelease) {
      writeDismissedRelease(releaseOwnerKey, live.seenRelease);
      setDismissedReleaseId(live.seenRelease);
    }
  }, [live?.seenRelease, releaseOwnerKey]);

  const dismissRelease = useCallback(
    (releaseId: string) => {
      writeDismissedRelease(releaseOwnerKey, releaseId);
      setDismissedReleaseId(releaseId);
      const acc = accountRef.current;
      if (acc && canMutateServer) {
        void acc.markReleaseSeen(releaseId);
      }
    },
    [canMutateServer, releaseOwnerKey]
  );

  const unseenRelease = useMemo(() => {
    if (!booted || authState === 'loading') return null;
    if (signedIn && account && !live && account.loading) return null;
    return isReleaseUnseen(live?.seenRelease ?? user?.seenRelease, dismissedReleaseId) ? CURRENT_RELEASE : null;
  }, [account, authState, booted, dismissedReleaseId, live, signedIn, user?.seenRelease]);

  const value: AppContextValue = {
    ready: booted,
    accountsEnabled: Boolean(account),
    authState,
    canMutateServer,
    hasPassword: live ? live.hasPassword : true,
    telegramLinked: live ? live.telegramLinked : false,
    notify: live?.notify ?? { requests: true, accepts: true, guesses: true, questions: true, digest: !(live?.botDigestOptOut ?? false) },
    botDigestOptOut: live ? live.botDigestOptOut : false,
    tgBootState: account?.tgBootState ?? 'idle',
    tgHint: account?.tgHint ?? null,
    tgError: account?.tgError ?? null,
    user,
    unseenRelease,
    dismissRelease,
    theme: 'dark',
    toggleTheme,
    baseQuestions,
    customQuestions,
    myCustomQuestions,
    myStacks,
    allQuestions,
    packs,
    taxonomy: ALL_TAXONOMY,
    safeMode,
    setSafeMode,
    stances: engineState.stances,
    friends,
    friendSuggestions,
    sync: engineState.status,
    syncNow,
    refreshCircle,
    refreshSuggestions,
    searchFriends,
    setStance,
    clearStance,
    skippedIds,
    skipQuestion,
    unskipQuestion,
    isHandleAvailable,
    needsRecoveryCode: Boolean(live && (live.hasPassword ?? true) && !live.hasRecovery),
    createRecoveryCode,
    resetPassword,
    shortenChallengeUrl,
    peekShortUrl,
    resolveShortLink,
    signUp,
    signIn,
    signOut,
    bootTelegram,
    completeTelegramSignUp,
    signInAndLinkTelegram,
    updateProfile,
    setWebPassword,
    unlinkTelegram,
    deleteAccount,
    setDigestPreference,
    setNotify,
    connectTelegram,
    redeemConnectCode,
    createWebLogin,
    redeemWebLogin,
    addFriendByHandle,
    acceptFriend,
    declineFriend,
    removeFriend,
    publishCustomQuestion,
    deleteCustomQuestion,
    isCustomUnsynced,
    saveStack,
    deleteStack,
    isStackUnsynced,
    importExternalCustomQuestions,
    getDeckQuestions,
  };

  return <AppContext.Provider value={value}>{booted ? children : <div className="min-h-[100svh]" aria-busy="true" />}</AppContext.Provider>;
}

export function useAppStore(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppProvider');
  return ctx;
}
