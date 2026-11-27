import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Session } from '@supabase/supabase-js';
import { toast } from 'sonner';
import questionsData from '../data/questions.json';
import packsData from '../data/packs.json';
import { formatPlural, sanitizeHandle } from '../lib/format';
import { migrateLegacyStorage } from '../lib/legacy';
import { GUEST, openLocalStore } from '../lib/localDb';
import { SyncEngine, type SyncStatus } from '../lib/sync';
import type { CuratedPack, FriendRecord, StanceQuestion, UserProfile } from '../types/stance';

const ACCOUNTS_ENABLED = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
const loadSupabase = () => import('../lib/supabase');

/** Old pack ids that still appear in shared links. */
const DECK_ALIASES: Record<string, string> = { 'gf-close': 'closest-friends' };

interface AppContextValue {
  ready: boolean;
  accountsEnabled: boolean;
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
  /** False when the pick could not be saved (too long or empty). */
  setStance: (questionId: string, choice: string) => boolean;
  clearStance: (questionId: string) => void;
  signUp: (params: {
    displayName: string;
    handle: string;
    monogramColor: string;
    email: string;
    password: string;
  }) => Promise<{ error: string | null; needsConfirm?: boolean }>;
  signIn: (params: { email: string; password: string }) => Promise<{ error: string | null }>;
  /** Refuses (returns the count) when picks on this device have not reached the server, unless forced. */
  signOut: (opts?: { force?: boolean }) => Promise<{ unsynced: number }>;
  addFriendByHandle: (handleInput: string) => Promise<{ ok: boolean; message: string }>;
  acceptFriend: (friendId: string) => Promise<void>;
  declineFriend: (friendId: string) => Promise<void>;
  removeFriend: (friendId: string) => Promise<void>;
  publishCustomQuestion: (
    q: Omit<StanceQuestion, 'id' | 'isCustom' | 'creatorHandle'>,
    initialChoice?: string
  ) => Promise<StanceQuestion>;
  importExternalCustomQuestions: (questions: StanceQuestion[]) => void;
  getDeckQuestions: (deckId: string) => { title: string; subtitle: string; questions: StanceQuestion[] };
}

const AppContext = createContext<AppContextValue | null>(null);

function profileFromSession(session: Session): UserProfile {
  const m = session.user.user_metadata ?? {};
  const handle = sanitizeHandle(String(m.handle ?? session.user.email?.split('@')[0] ?? 'me'));
  return {
    id: session.user.id,
    handle,
    displayName: String(m.display_name ?? handle),
    monogramColor: String(m.monogram_color ?? '#D6F84A'),
    createdAt: session.user.created_at,
  };
}

function newCustomId() {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `C${rand.slice(0, 16).toUpperCase()}`;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const localStore = useMemo(() => openLocalStore(), []);
  const channel = useMemo(() => (typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('stance-sync') : null), []);
  const engine = useMemo(() => new SyncEngine(localStore, () => channel?.postMessage('changed')), [localStore, channel]);
  const engineState = useSyncExternalStore(
    useCallback((fn) => engine.subscribe(fn), [engine]),
    () => engine.getState()
  );
  const [ready, setReady] = useState(false);
  const [sessionProfile, setSessionProfile] = useState<UserProfile | null>(null);
  const [liveUser, setLiveUser] = useState<string | null>(null);
  const switching = useRef<Promise<void>>(Promise.resolve());

  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  );

  const baseQuestions = useMemo(() => questionsData as StanceQuestion[], []);
  const packs = useMemo(() => packsData as CuratedPack[], []);

  /** Points the engine at a player (or the guest) and starts syncing. Calls run one at a time. */
  const switchTo = useCallback(
    (session: Session | null) => {
      const run = async () => {
        const uid = session?.user.id ?? GUEST;
        if (uid === engine.owner && (uid === GUEST || engine.remote)) return;
        setLiveUser(null);
        if (!session) {
          setSessionProfile(null);
          await localStore.setKv('lastOwner', GUEST);
          await engine.switchOwner(GUEST, null);
          return;
        }
        await localStore.setKv('lastOwner', uid);
        setSessionProfile(profileFromSession(session));
        const m = await loadSupabase();
        await engine.switchOwner(uid, m.createSupabaseRemote(uid), { adoptGuest: engine.owner === GUEST });
        setLiveUser(uid);
        await engine.syncNow();
      };
      switching.current = switching.current.then(run, run);
      return switching.current;
    },
    [engine, localStore]
  );

  // Boot: old storage, then this device's data, then the account if there is one.
  useEffect(() => {
    let cancelled = false;
    let unsubAuth: (() => void) | null = null;
    void (async () => {
      try {
        await migrateLegacyStorage(localStore);
      } catch (e) {
        console.error(e);
      }
      // Show the last player's own data right away; the server connection attaches below.
      const last = ACCOUNTS_ENABLED ? ((await localStore.getKv<string>('lastOwner')) ?? GUEST) : GUEST;
      await engine.load(last, null);
      if (!cancelled) setReady(true);
      if (!engine.status.persistent) {
        toast.warning('This browser is blocking storage, so picks vanish when u close it. Make an account to keep them.', { duration: 8000 });
      }
      if (ACCOUNTS_ENABLED) {
        const m = await loadSupabase();
        const { data } = await m.supabase!.auth.getSession();
        if (cancelled) return;
        await switchTo(data.session);
        const sub = m.supabase!.auth.onAuthStateChange((_event, session) => {
          // Supabase asks callers not to await its own calls inside this callback.
          setTimeout(() => void switchTo(session), 0);
        });
        unsubAuth = () => sub.data.subscription.unsubscribe();
      }
    })();
    return () => {
      cancelled = true;
      unsubAuth?.();
    };
  }, [engine, localStore, switchTo]);

  // Live updates for this player's circle. Re-subscribes when the circle changes.
  const friendKey = (engineState.snapshot?.friends ?? [])
    .filter((f) => f.status === 'accepted')
    .map((f) => f.profile.id)
    .sort()
    .join(',');
  useEffect(() => {
    if (!liveUser) return;
    let unsub: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let dead = false;
    void loadSupabase().then((m) => {
      if (dead) return;
      unsub = m.subscribeToChanges(liveUser, friendKey ? friendKey.split(',') : [], () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void engine.pull(), 400);
      });
    });
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  }, [engine, liveUser, friendKey]);

  // Keep in step with other tabs, the network, and the app coming back to the front.
  useEffect(() => {
    const onMessage = () => void engine.reloadFromDisk();
    channel?.addEventListener('message', onMessage);
    const online = () => engine.setOnline(true);
    const offline = () => engine.setOnline(false);
    const visible = () => {
      if (document.visibilityState === 'visible') void engine.syncNow();
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible') void engine.pull();
    }, 60_000);
    return () => {
      channel?.removeEventListener('message', onMessage);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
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
  const user: UserProfile | null = signedIn ? engineState.snapshot?.profile ?? sessionProfile : null;
  const friends = useMemo(() => (signedIn ? engineState.snapshot?.friends ?? [] : []), [signedIn, engineState.snapshot]);

  const customQuestions = useMemo(() => {
    const byId = new Map<string, StanceQuestion>();
    for (const q of engineState.snapshot?.customQuestions ?? []) byId.set(q.id, q);
    for (const c of engineState.customs) if (!byId.has(c.question.id)) byId.set(c.question.id, c.question);
    return [...byId.values()];
  }, [engineState.snapshot, engineState.customs]);

  const allQuestions = useMemo(() => [...baseQuestions, ...customQuestions], [baseQuestions, customQuestions]);

  const setStance = useCallback((questionId: string, choice: string) => engine.setStance(questionId, choice), [engine]);
  const clearStance = useCallback((questionId: string) => engine.setStance(questionId, null), [engine]);
  const syncNow = useCallback(() => engine.syncNow(), [engine]);

  const signUp = useCallback<AppContextValue['signUp']>(
    async (p) => {
      if (!ACCOUNTS_ENABLED) return { error: 'Accounts are not switched on yet.' };
      const name = p.displayName.trim();
      const handle = sanitizeHandle(p.handle);
      if (!name) return { error: 'Enter a name.' };
      if (handle.length < 3) return { error: 'Handle needs 3+ letters, numbers or _.' };
      const m = await loadSupabase();
      const res = await m.remoteSignUp({ email: p.email.trim(), password: p.password, displayName: name, handle, monogramColor: p.monogramColor });
      if (res.error) return { error: res.error };
      // With email confirmation off, Supabase fires SIGNED_IN and switchTo takes over.
      return { error: null, needsConfirm: res.needsConfirm };
    },
    []
  );

  const signIn = useCallback<AppContextValue['signIn']>(async (p) => {
    if (!ACCOUNTS_ENABLED) return { error: 'Accounts are not switched on yet.' };
    const m = await loadSupabase();
    const res = await m.remoteSignIn({ email: p.email.trim(), password: p.password });
    if (res.error) return res;
    const { data } = await m.supabase!.auth.getSession();
    await switchTo(data.session);
    return { error: null };
  }, [switchTo]);

  const signOut = useCallback<AppContextValue['signOut']>(
    async (opts) => {
      if (engine.owner === GUEST) return { unsynced: 0 };
      await engine.push();
      const unsynced = await engine.pendingOnDisk();
      if (unsynced > 0 && !opts?.force) return { unsynced };
      const owner = engine.owner;
      const m = await loadSupabase();
      await m.supabase!.auth.signOut({ scope: 'local' });
      await switchTo(null);
      // Picks stay on the server; clear this device so the next person starts clean.
      // A pick another tab made in the last instant stays for the next sign-in, unless forced.
      await localStore.clearOwner(owner, { keepUnsent: !opts?.force });
      return { unsynced: 0 };
    },
    [engine, localStore, switchTo]
  );

  const friendAction = useCallback(
    async (fn: (m: Awaited<ReturnType<typeof loadSupabase>>) => Promise<unknown>) => {
      if (!navigator.onLine) throw new Error('U are offline. Friend changes need a connection.');
      const m = await loadSupabase();
      await fn(m);
      await engine.pull();
    },
    [engine]
  );

  const addFriendByHandle = useCallback<AppContextValue['addFriendByHandle']>(
    async (input) => {
      const handle = sanitizeHandle(input);
      if (handle.length < 2) return { ok: false, message: 'Type their @handle.' };
      if (!signedIn) return { ok: false, message: 'Make an account first so friends can find u.' };
      if (user && handle === user.handle) return { ok: false, message: 'That is u.' };
      let result = '';
      try {
        await friendAction(async (m) => {
          result = await m.requestFriend(handle);
        });
      } catch (e) {
        return { ok: false, message: (e as Error).message };
      }
      switch (result) {
        case 'requested':
          return { ok: true, message: `Request sent to @${handle}.` };
        case 'accepted':
          return { ok: true, message: `U and @${handle} are friends now.` };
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

  const acceptFriend = useCallback((id: string) => friendAction((m) => m.respondFriend(id, true)), [friendAction]);
  const declineFriend = useCallback((id: string) => friendAction((m) => m.respondFriend(id, false)), [friendAction]);
  const removeFriend = useCallback((id: string) => friendAction((m) => m.removeFriend(id)), [friendAction]);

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

  const value: AppContextValue = {
    ready,
    accountsEnabled: ACCOUNTS_ENABLED,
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
    setStance,
    clearStance,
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

  return (
    <AppContext.Provider value={value}>
      {ready ? children : <div className="min-h-[100svh]" aria-busy="true" />}
    </AppContext.Provider>
  );
}

export function useAppStore(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppProvider');
  return ctx;
}
