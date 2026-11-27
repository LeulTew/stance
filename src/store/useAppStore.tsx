import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import questionsData from '../data/questions.json';
import packsData from '../data/packs.json';
import type { AccountBridge, AuthResult } from './account';
import { formatPlural, sanitizeHandle } from '../lib/format';
import { migrateLegacyStorage } from '../lib/legacy';
import { GUEST, openLocalStore } from '../lib/localDb';
import { SyncEngine, type SyncStatus } from '../lib/sync';
import type { CuratedPack, FriendRecord, StanceQuestion, UserProfile } from '../types/stance';

/** Old pack ids that still appear in shared links. */
const DECK_ALIASES: Record<string, string> = { 'gf-close': 'closest-friends' };
/** Name and color picked at sign-up, kept until the server has them (survives a reload mid sign-up). */
const PENDING_PROFILE = 'stance_pending_profile';

interface AppContextValue {
  ready: boolean;
  accountsEnabled: boolean;
  /**
   * 'guest' only when the app runs without a backend. With one, nobody plays signed out:
   * 'loading' while the account is being checked or set up, then 'signedIn' or 'signedOut'.
   */
  authState: 'guest' | 'loading' | 'signedIn' | 'signedOut';
  user: UserProfile | null;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  baseQuestions: StanceQuestion[];
  customQuestions: StanceQuestion[];
  allQuestions: StanceQuestion[];
  packs: CuratedPack[];
  stances: Record<string, string>;
  friends: FriendRecord[];
  sync: SyncStatus;
  syncNow: () => Promise<void>;
  refreshCircle: () => Promise<void>;
  /** False when the pick could not be saved (too long or empty). */
  setStance: (questionId: string, choice: string) => boolean;
  clearStance: (questionId: string) => void;
  isHandleAvailable: (handle: string) => Promise<boolean | null>;
  /** Signed in, but no recovery code was ever made (e.g. sign-up finished after the app gave up). */
  needsRecoveryCode: boolean;
  /** A short `/v/<code>` link for a long challenge link, or the long link if that fails. */
  shortenChallengeUrl: (longUrl: string) => Promise<string>;
  /** The challenge text behind a short code, or null if there is none. */
  resolveShortLink: (code: string) => Promise<string | null>;
  /** Makes a new recovery code for the signed-in player and returns it (shown once). */
  createRecoveryCode: () => Promise<string>;
  resetPassword: (handle: string, code: string, newPassword: string) => Promise<{ error: string | null; newCode?: string }>;
  signUp: (params: { displayName: string; handle: string; monogramColor: string; password: string }) => Promise<AuthResult>;
  signIn: (params: { handle: string; password: string }) => Promise<AuthResult>;
  /** Refuses (returns the count) when picks on this device have not reached the server, unless forced. */
  signOut: (opts?: { force?: boolean }) => Promise<{ unsynced: number }>;
  /** `friends`: they had already asked u, so u are friends now; `requested`: waiting on them. */
  addFriendByHandle: (handleInput: string) => Promise<{ ok: boolean; message: string; result?: 'friends' | 'requested' }>;
  acceptFriend: (friendId: string) => Promise<void>;
  declineFriend: (friendId: string) => Promise<void>;
  removeFriend: (friendId: string) => Promise<void>;
  publishCustomQuestion: (q: Omit<StanceQuestion, 'id' | 'isCustom' | 'creatorHandle'>, initialChoice?: string) => Promise<StanceQuestion>;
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

function readPending(): { displayName: string; color: string } | null {
  try {
    const raw = localStorage.getItem(PENDING_PROFILE);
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
  const localStore = useMemo(() => openLocalStore(), []);
  const channel = useMemo(() => (typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('stance-sync') : null), []);
  const engine = useMemo(() => new SyncEngine(localStore, () => channel?.postMessage('changed')), [localStore, channel]);
  const engineState = useSyncExternalStore(
    useCallback((fn) => engine.subscribe(fn), [engine]),
    () => engine.getState()
  );
  const [booted, setBooted] = useState(false);
  const [liveUser, setLiveUser] = useState<string | null>(null);
  const switching = useRef<Promise<void>>(Promise.resolve());
  const accountRef = useRef(account);
  accountRef.current = account;

  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  );

  const baseQuestions = useMemo(() => questionsData as StanceQuestion[], []);
  const packs = useMemo(() => packsData as CuratedPack[], []);

  /** Points the engine at a player (or the guest) and starts syncing. Calls run one at a time. */
  const switchTo = useCallback(
    (uid: string | null) => {
      const run = async () => {
        const owner = uid ?? GUEST;
        if (owner === engine.owner && (owner === GUEST || engine.remote)) return;
        setLiveUser(null);
        if (!uid) {
          await localStore.setKv('lastOwner', GUEST);
          await engine.switchOwner(GUEST, null);
          return;
        }
        const acc = accountRef.current;
        if (!acc) return;
        await localStore.setKv('lastOwner', uid);
        await engine.switchOwner(uid, acc.remote(uid), { adoptGuest: engine.owner === GUEST });
        setLiveUser(uid);
        // Not awaited: a slow network must never hold up the next account switch.
        void engine.syncNow();
      };
      switching.current = switching.current.then(run, run);
      return switching.current;
    },
    [engine, localStore]
  );

  // Boot: old storage, then this device's last player, shown at once (works offline).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await migrateLegacyStorage(localStore);
      } catch (e) {
        console.error(e);
      }
      const last = accountRef.current ? ((await localStore.getKv<string>('lastOwner')) ?? GUEST) : GUEST;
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
  }, [engine, localStore]);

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
      if (!online && engine.owner !== GUEST) return;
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
            localStorage.removeItem(PENDING_PROFILE);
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
  }, [booted, authKnown, authenticated, meId, meHandle, online, engine, switchTo]);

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
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-theme-meta]');
    if (meta) meta.content = theme === 'dark' ? '#0C0E12' : '#F6F5F1';
    try {
      localStorage.setItem('stance_theme', theme);
    } catch {
      // storage can be blocked
    }
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((p) => (p === 'light' ? 'dark' : 'light')), []);

  const signedIn = engineState.owner !== GUEST;
  const live = account?.me && account.me.handle && account.me.id === engineState.owner ? account.me : null;
  const user: UserProfile | null = signedIn
    ? live
      ? { id: live.id, handle: live.handle, displayName: live.displayName, monogramColor: live.color, createdAt: new Date(live.createdAt).toISOString() }
      : engineState.snapshot?.profile ?? null
    : null;
  const friends = useMemo(() => (signedIn ? engineState.snapshot?.friends ?? [] : []), [signedIn, engineState.snapshot]);

  const customQuestions = useMemo(() => {
    const byId = new Map<string, StanceQuestion>();
    for (const q of engineState.snapshot?.customQuestions ?? []) byId.set(q.id, q);
    for (const c of engineState.customs) if (!byId.has(c.question.id)) byId.set(c.question.id, c.question);
    return [...byId.values()];
  }, [engineState.snapshot, engineState.customs]);

  const allQuestions = useMemo(() => [...baseQuestions, ...customQuestions], [baseQuestions, customQuestions]);

  const setStance = useCallback((questionId: string, choice: string) => engine.setStance(questionId, choice), [engine]);
  const clearStance = useCallback((questionId: string) => void engine.setStance(questionId, null), [engine]);
  const syncNow = useCallback(() => engine.syncNow(), [engine]);
  const refreshCircle = useCallback(async () => {
    if (engine.pendingCount() > 0) await engine.push();
    await engine.pull();
  }, [engine]);

  const isHandleAvailable = useCallback(async (handle: string) => {
    const acc = accountRef.current;
    if (!acc) return null;
    try {
      return await acc.handleAvailable(handle);
    } catch {
      return null;
    }
  }, []);

  const shortenChallengeUrl = useCallback(async (longUrl: string) => {
    const acc = accountRef.current;
    const marker = '/verdict/';
    const at = longUrl.indexOf(marker);
    if (!acc || at === -1 || !navigator.onLine) return longUrl;
    try {
      const code = await acc.createShortLink(longUrl.slice(at + marker.length));
      return `${longUrl.slice(0, at)}/v/${code}`;
    } catch {
      return longUrl;
    }
  }, []);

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
      localStorage.setItem(PENDING_PROFILE, JSON.stringify({ displayName: p.displayName.trim(), color: p.monogramColor }));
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
      if (engine.owner === GUEST) return { unsynced: 0 };
      await engine.push();
      const unsynced = await engine.pendingOnDisk();
      if (unsynced > 0 && !opts?.force) return { unsynced };
      const owner = engine.owner;
      await accountRef.current?.signOut();
      await switchTo(null);
      // A pick another tab made in the last instant stays for the next sign-in, unless forced.
      await localStore.clearOwner(owner, { keepUnsent: !opts?.force });
      return { unsynced: 0 };
    },
    [engine, localStore, switchTo]
  );

  const friendAction = useCallback(
    async <T,>(fn: (acc: AccountBridge) => Promise<T>): Promise<T> => {
      const acc = accountRef.current;
      if (!acc) throw new Error('Accounts are not switched on yet.');
      if (!navigator.onLine) throw new Error('U are offline. Friend changes need a connection.');
      const out = await fn(acc);
      await engine.pull();
      return out;
    },
    [engine]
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

  const publishCustomQuestion = useCallback<AppContextValue['publishCustomQuestion']>(
    async (q, initialChoice) => {
      const created: StanceQuestion = { ...q, id: newCustomId(), isCustom: true, creatorHandle: user?.handle ?? 'u' };
      engine.addCustom(created, 'mine');
      if (initialChoice) engine.setStance(created.id, initialChoice);
      return created;
    },
    [engine, user]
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

      const pack = packs.find((p) => p.id === deckId);
      if (pack) return { title: pack.name, subtitle: pack.bestFor, questions: fromIds(pack.questionIds) };

      if (deckId === 'all-106' || deckId === 'all') return { title: 'All 106', subtitle: 'Complete bank', questions: baseQuestions };
      if (deckId === 'friends-custom') return { title: 'Friend Questions', subtitle: 'From ur circle', questions: customQuestions };

      const slugToCategory: Record<string, string> = {
        'cat-movies': 'Movies & Fandoms',
        'cat-anime': 'Anime & Cartoons',
        'cat-music': 'Music & Culture',
        'cat-sports': 'Sports',
        'cat-tech': 'Tech & Gaming',
        'cat-food': 'Food & Drinks',
        'cat-habits': 'Daily Habits',
        'cat-mindset': 'Mindset & Relationships',
        'cat-2am': '2 AM Debates',
      };
      const decoded = decodeURIComponent(deckId);
      const catName = slugToCategory[decoded] ?? decoded;
      const catQuestions = allQuestions.filter((q) => q.category === catName);
      if (catQuestions.length) return { title: catName, subtitle: formatPlural(catQuestions.length, 'question'), questions: catQuestions };

      const fallback = packs[0];
      return { title: fallback.name, subtitle: fallback.bestFor, questions: fromIds(fallback.questionIds) };
    },
    [allQuestions, baseQuestions, customQuestions, packs]
  );

  const authState: AppContextValue['authState'] = !account
    ? 'guest'
    : engineState.owner !== GUEST
      ? 'signedIn'
      : account.loading || account.authenticated
        ? 'loading'
        : 'signedOut';

  const value: AppContextValue = {
    ready: booted,
    accountsEnabled: Boolean(account),
    authState,
    user,
    theme,
    toggleTheme,
    baseQuestions,
    customQuestions,
    allQuestions,
    packs,
    stances: engineState.stances,
    friends,
    sync: engineState.status,
    syncNow,
    refreshCircle,
    setStance,
    clearStance,
    isHandleAvailable,
    needsRecoveryCode: Boolean(live && !live.hasRecovery),
    createRecoveryCode,
    resetPassword,
    shortenChallengeUrl,
    resolveShortLink,
    signUp,
    signIn,
    signOut,
    addFriendByHandle,
    acceptFriend,
    declineFriend,
    removeFriend,
    publishCustomQuestion,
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
