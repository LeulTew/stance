import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import questionsData from '../data/questions.json';
import packsData from '../data/packs.json';
import {
  SEED_CUSTOM_QUESTIONS,
  SEED_DEMO_STANCES,
  SEED_FRIENDS,
} from '../data/mockGraph';
import { formatPlural, sanitizeHandle } from '../lib/format';
import type {
  CuratedPack,
  FriendRecord,
  StanceQuestion,
  UserProfile,
} from '../types/stance';

export type QaFixtureMode = 'demo' | 'worst' | 'empty' | 'one';

interface PersistedState {
  user: UserProfile | null;
  stances: Record<string, string>;
  friends: FriendRecord[];
  customQuestions: StanceQuestion[];
}

const STORAGE_KEY = 'where_u_stand_state_v1';
const HAS_SUPABASE_ENV = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
);

async function loadSupabaseApi() {
  return import('../lib/supabase');
}

const DEFAULT_DEMO_USER: UserProfile = {
  id: 'local-you',
  handle: 'leul',
  displayName: 'Leul',
  monogramColor: '#C82E15',
  createdAt: '2026-11-01T12:00:00Z',
};

function loadInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      return {
        user: parsed.user ?? null,
        stances: parsed.stances ?? {},
        friends: Array.isArray(parsed.friends)
          ? parsed.friends
          : HAS_SUPABASE_ENV
            ? []
            : SEED_FRIENDS,
        customQuestions: Array.isArray(parsed.customQuestions)
          ? parsed.customQuestions
          : HAS_SUPABASE_ENV
            ? []
            : SEED_CUSTOM_QUESTIONS,
      };
    }
  } catch {
    // Fallback cleanly if storage is unavailable
  }
  return {
    user: null,
    stances: {},
    friends: HAS_SUPABASE_ENV ? [] : SEED_FRIENDS,
    customQuestions: HAS_SUPABASE_ENV ? [] : SEED_CUSTOM_QUESTIONS,
  };
}

interface AppContextValue {
  user: UserProfile | null;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  baseQuestions: StanceQuestion[];
  customQuestions: StanceQuestion[];
  allQuestions: StanceQuestion[];
  packs: CuratedPack[];
  stances: Record<string, string>;
  friends: FriendRecord[];
  qaMode: QaFixtureMode;
  setQaMode: (mode: QaFixtureMode) => void;
  setStance: (questionId: string, choice: string) => void;
  clearStance: (questionId: string) => void;
  signUp: (params: {
    displayName: string;
    handle: string;
    monogramColor: string;
    email?: string;
    password?: string;
    seedDemo?: boolean;
  }) => Promise<{ error: string | null }>;
  signIn: (params: {
    handleOrEmail: string;
    password?: string;
  }) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  addFriendByHandle: (handleInput: string) => Promise<{ ok: boolean; message: string }>;
  acceptFriend: (friendId: string) => void;
  declineFriend: (friendId: string) => void;
  publishCustomQuestion: (
    q: Omit<StanceQuestion, 'id' | 'isCustom' | 'creatorHandle'>,
    initialChoice?: string
  ) => Promise<StanceQuestion>;
  importExternalCustomQuestions: (questions: StanceQuestion[]) => void;
  getDeckQuestions: (deckId: string) => {
    title: string;
    subtitle: string;
    questions: StanceQuestion[];
  };
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PersistedState>(loadInitialState);
  const [worstFriends, setWorstFriends] = useState<FriendRecord[] | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document === 'undefined') return 'light';
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  });
  const [qaMode, setQaModeState] = useState<QaFixtureMode>(() => {
    if (typeof window === 'undefined') return 'demo';
    const param = new URLSearchParams(window.location.search).get('qa');
    if (param === 'worst' || param === 'empty' || param === 'one') return param;
    return 'demo';
  });

  const baseQuestions = useMemo(() => questionsData as StanceQuestion[], []);
  const packs = useMemo(() => packsData as CuratedPack[], []);

  // Dynamically load stress-test fixtures only when ?qa=worst is active
  useEffect(() => {
    if (qaMode !== 'worst' || worstFriends) return;
    let active = true;
    void import('../data/worstCaseFixtures').then((mod) => {
      if (active) setWorstFriends(mod.WORST_CASE_FRIENDS);
    });
    return () => {
      active = false;
    };
  }, [qaMode, worstFriends]);

  // Hydrate Supabase session & data strictly without demo fallbacks when env vars are set
  useEffect(() => {
    if (!HAS_SUPABASE_ENV) return;
    let unsubscribe: (() => void) | null = null;
    let cancelled = false;

    void loadSupabaseApi().then(async (supaApi) => {
      if (!supaApi.supabase || cancelled) return;
      const client = supaApi.supabase;

      const hydrateForUser = async (userId: string) => {
        const snap = await supaApi.fetchSupabaseSnapshot(userId);
        if (cancelled) return;
        if (snap.error) {
          toast.error('Could not refresh synced account data');
          return;
        }
        setState((prev) => ({
          user: snap.user ?? prev.user,
          stances: snap.stances,
          friends: snap.friends,
          customQuestions: snap.customQuestions,
        }));
      };

      const { data } = await client.auth.getSession();
      if (data.session?.user && !cancelled) {
        await hydrateForUser(data.session.user.id);
      }

      const { data: subData } = client.auth.onAuthStateChange((_event, session) => {
        if (session?.user) {
          void hydrateForUser(session.user.id);
        }
      });
      unsubscribe = () => subData.subscription.unsubscribe();
    });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  // Persist local state
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors cleanly
    }
  }, [state]);

  // Sync theme attribute & <meta name="theme-color"> for iOS status bar + Telegram
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-theme-meta]');
    if (meta) {
      meta.content = theme === 'dark' ? '#0C0E12' : '#F6F5F1';
    }
    try {
      localStorage.setItem('stance_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const setQaMode = useCallback((mode: QaFixtureMode) => {
    setQaModeState(mode);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (mode === 'demo') url.searchParams.delete('qa');
      else url.searchParams.set('qa', mode);
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const setStance = useCallback(
    (questionId: string, choice: string) => {
      setState((prev) => ({
        ...prev,
        stances: { ...prev.stances, [questionId]: choice },
      }));
      if (HAS_SUPABASE_ENV && state.user) {
        const userId = state.user.id;
        void loadSupabaseApi()
          .then((m) => m.remoteUpsertStance(userId, questionId, choice))
          .then((res) => {
            if (res.error) toast.error('Could not save answer');
          });
      }
    },
    [state.user]
  );

  const clearStance = useCallback(
    (questionId: string) => {
      setState((prev) => {
        const next = { ...prev.stances };
        delete next[questionId];
        return { ...prev, stances: next };
      });
      if (HAS_SUPABASE_ENV && state.user) {
        const userId = state.user.id;
        void loadSupabaseApi()
          .then((m) => m.remoteDeleteStance(userId, questionId))
          .then((res) => {
            if (res.error) toast.error('Could not remove saved answer');
          });
      }
    },
    [state.user]
  );

  const signUp = useCallback(
    async (params: {
      displayName: string;
      handle: string;
      monogramColor: string;
      email?: string;
      password?: string;
      seedDemo?: boolean;
    }): Promise<{ error: string | null }> => {
      const cleanName = params.displayName.trim();
      const cleanHandle = sanitizeHandle(params.handle);
      if (!cleanName) return { error: 'Enter a display name.' };
      if (cleanHandle.length < 2) {
        return { error: 'Handle needs at least 2 letters or numbers.' };
      }

      if (HAS_SUPABASE_ENV) {
        if (!params.email || !params.password) {
          return { error: 'Enter your email and password.' };
        }
        const m = await loadSupabaseApi();
        const res = await m.remoteSignUp({
          email: params.email,
          password: params.password,
          displayName: cleanName,
          handle: cleanHandle,
          monogramColor: params.monogramColor,
        });
        if (res.error || !res.user) {
          return { error: res.error ?? 'Sign-up failed.' };
        }
        setState((prev) => ({
          ...prev,
          user: res.user,
          friends: [],
          customQuestions: [],
        }));
        return { error: null };
      }

      const newUser: UserProfile = {
        id: `usr-${cleanHandle}-${Date.now()}`,
        handle: cleanHandle,
        displayName: cleanName,
        monogramColor: params.monogramColor,
        createdAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        user: newUser,
        stances:
          params.seedDemo && Object.keys(prev.stances).length === 0
            ? SEED_DEMO_STANCES
            : prev.stances,
      }));
      return { error: null };
    },
    []
  );

  const signIn = useCallback(
    async (params: { handleOrEmail: string; password?: string }): Promise<{ error: string | null }> => {
      const raw = params.handleOrEmail.trim();
      if (!raw) return { error: HAS_SUPABASE_ENV ? 'Enter your email.' : 'Enter your @handle.' };

      if (HAS_SUPABASE_ENV) {
        if (!raw.includes('@') || raw.startsWith('@') || !params.password) {
          return { error: 'Enter a valid email and password.' };
        }
        const m = await loadSupabaseApi();
        const res = await m.remoteSignIn({ email: raw, password: params.password });
        if (res.error || !res.user) {
          return { error: res.error ?? 'Could not sign in.' };
        }
        const snap = await m.fetchSupabaseSnapshot(res.user.id);
        setState({
          user: snap.user ?? res.user,
          stances: snap.stances,
          friends: snap.friends,
          customQuestions: snap.customQuestions,
        });
        return { error: null };
      }

      const handle = sanitizeHandle(raw);
      if (handle.length < 2) return { error: 'Enter a valid @handle.' };

      setState((prev) => ({
        ...prev,
        user: {
          ...DEFAULT_DEMO_USER,
          id: `usr-${handle}`,
          handle,
          displayName:
            prev.user?.handle === handle
              ? prev.user.displayName
              : handle.charAt(0).toUpperCase() + handle.slice(1),
        },
        stances: Object.keys(prev.stances).length === 0 ? SEED_DEMO_STANCES : prev.stances,
      }));
      return { error: null };
    },
    []
  );

  const signOut = useCallback(async () => {
    if (HAS_SUPABASE_ENV) {
      const m = await loadSupabaseApi();
      if (m.supabase) await m.supabase.auth.signOut();
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setState({
      user: null,
      stances: {},
      friends: HAS_SUPABASE_ENV ? [] : SEED_FRIENDS,
      customQuestions: HAS_SUPABASE_ENV ? [] : SEED_CUSTOM_QUESTIONS,
    });
  }, []);

  const addFriendByHandle = useCallback(
    async (handleInput: string): Promise<{ ok: boolean; message: string }> => {
      const clean = sanitizeHandle(handleInput);
      if (clean.length < 2) {
        return { ok: false, message: 'Enter a valid handle with 2+ characters.' };
      }
      if (state.user && clean === state.user.handle) {
        return { ok: false, message: 'That is your own handle.' };
      }
      const existing = state.friends.find((f) => f.profile.handle === clean);
      if (existing) {
        return { ok: false, message: `@${clean} is already in your circle.` };
      }

      if (HAS_SUPABASE_ENV && state.user) {
        const m = await loadSupabaseApi();
        const res = await m.remoteAddFriendByHandle(state.user.id, clean);
        if (res.error || !res.friend) {
          return { ok: false, message: res.error ?? 'Could not send friend request.' };
        }
        setState((prev) => ({ ...prev, friends: [res.friend!, ...prev.friends] }));
        return { ok: true, message: `Request sent to @${clean}.` };
      }

      const seeded = SEED_FRIENDS.find((f) => f.profile.handle === clean);
      const newFriend: FriendRecord = seeded ?? {
        profile: {
          id: `friend-${clean}-${Date.now()}`,
          handle: clean,
          displayName: clean.charAt(0).toUpperCase() + clean.slice(1),
          monogramColor: '#1849C6',
          createdAt: new Date().toISOString(),
        },
        status: 'accepted',
        stances: {
          Q001: 'Team Iron Man',
          Q014: 'Vegeta',
          Q026: 'Kendrick',
          Q037: 'Messi',
          Q047: 'iPhone',
          Q052: 'Dark mode',
          Q059: 'Criminal offense',
          Q072: 'Night owl',
          Q084: 'Brutal honesty',
          Q096: 'More wheels',
        },
      };

      setState((prev) => ({
        ...prev,
        friends: [newFriend, ...prev.friends],
      }));
      return { ok: true, message: `Added @${clean} to your friends.` };
    },
    [state.friends, state.user]
  );

  const acceptFriend = useCallback(
    (friendId: string) => {
      setState((prev) => ({
        ...prev,
        friends: prev.friends.map((f) =>
          f.profile.id === friendId ? { ...f, status: 'accepted' } : f
        ),
      }));
      if (HAS_SUPABASE_ENV && state.user) {
        const userId = state.user.id;
        void loadSupabaseApi()
          .then((m) => m.remoteAcceptFriend(userId, friendId))
          .then((res) => {
            if (res.error) toast.error('Could not accept friend request');
          });
      }
    },
    [state.user]
  );

  const declineFriend = useCallback(
    (friendId: string) => {
      setState((prev) => ({
        ...prev,
        friends: prev.friends.filter((f) => f.profile.id !== friendId),
      }));
      if (HAS_SUPABASE_ENV && state.user) {
        const userId = state.user.id;
        void loadSupabaseApi()
          .then((m) => m.remoteDeclineFriend(userId, friendId))
          .then((res) => {
            if (res.error) toast.error('Could not update friend request');
          });
      }
    },
    [state.user]
  );

  const publishCustomQuestion = useCallback(
    async (
      q: Omit<StanceQuestion, 'id' | 'isCustom' | 'creatorHandle'>,
      initialChoice?: string
    ): Promise<StanceQuestion> => {
      const id = `C${Date.now().toString(36).toUpperCase()}`;
      const created: StanceQuestion = {
        ...q,
        id,
        isCustom: true,
        creatorHandle: state.user?.handle ?? 'you',
      };

      setState((prev) => ({
        ...prev,
        customQuestions: [created, ...prev.customQuestions],
        stances: initialChoice
          ? { ...prev.stances, [id]: initialChoice }
          : prev.stances,
      }));

      if (HAS_SUPABASE_ENV && state.user) {
        const userId = state.user.id;
        const m = await loadSupabaseApi();
        const res = await m.remotePublishCustomQuestion(userId, created);
        if (res.error) {
          toast.error('Saved locally; cloud sync failed');
        }
        if (initialChoice) {
          const sRes = await m.remoteUpsertStance(userId, id, initialChoice);
          if (sRes.error) toast.error('Could not sync initial answer');
        }
      }
      return created;
    },
    [state.user]
  );

  const importExternalCustomQuestions = useCallback((questions: StanceQuestion[]) => {
    if (!questions.length) return;
    setState((prev) => {
      const existingIds = new Set(prev.customQuestions.map((c) => c.id));
      const fresh = questions.filter((q) => !existingIds.has(q.id));
      if (fresh.length === 0) return prev;
      return {
        ...prev,
        customQuestions: [...fresh, ...prev.customQuestions],
      };
    });
  }, []);

  const effectiveCustomQuestions = useMemo(() => {
    if (qaMode === 'empty') return [];
    if (qaMode === 'one') return state.customQuestions.slice(0, 1);
    return state.customQuestions;
  }, [qaMode, state.customQuestions]);

  const effectiveFriends = useMemo(() => {
    if (qaMode === 'empty') return [];
    if (qaMode === 'one') return state.friends.slice(0, 1);
    if (qaMode === 'worst') return worstFriends ?? state.friends;
    return state.friends;
  }, [qaMode, state.friends, worstFriends]);

  const allQuestions = useMemo(
    () => [...baseQuestions, ...effectiveCustomQuestions],
    [baseQuestions, effectiveCustomQuestions]
  );

  const getDeckQuestions = useCallback(
    (deckId: string) => {
      const byId = new Map(allQuestions.map((q) => [q.id, q]));

      if (byId.has(deckId)) {
        const single = byId.get(deckId)!;
        return {
          title: single.category,
          subtitle: 'Single question',
          questions: [single],
        };
      }

      const pack = packs.find((p) => p.id === deckId);
      if (pack) {
        return {
          title: pack.name,
          subtitle: pack.bestFor,
          questions: pack.questionIds
            .map((id) => byId.get(id))
            .filter((q): q is StanceQuestion => Boolean(q)),
        };
      }

      if (deckId === 'all-106' || deckId === 'all') {
        return {
          title: 'All 106',
          subtitle: 'Complete bank',
          questions: baseQuestions,
        };
      }

      if (deckId === 'friends-custom') {
        return {
          title: 'Friend Questions',
          subtitle: 'From your circle',
          questions: effectiveCustomQuestions,
        };
      }

      const decoded = decodeURIComponent(deckId);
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
      const catName = slugToCategory[decoded] ?? decoded;
      const catQuestions = allQuestions.filter((q) => q.category === catName);
      if (catQuestions.length > 0) {
        return {
          title: catName,
          subtitle: formatPlural(catQuestions.length, 'question'),
          questions: catQuestions,
        };
      }

      const fallback = packs[0];
      return {
        title: fallback.name,
        subtitle: fallback.bestFor,
        questions: fallback.questionIds
          .map((id) => byId.get(id))
          .filter((q): q is StanceQuestion => Boolean(q)),
      };
    },
    [allQuestions, baseQuestions, effectiveCustomQuestions, packs]
  );

  const value: AppContextValue = {
    user: state.user,
    theme,
    toggleTheme,
    baseQuestions,
    customQuestions: effectiveCustomQuestions,
    allQuestions,
    packs,
    stances: state.stances,
    friends: effectiveFriends,
    qaMode,
    setQaMode,
    setStance,
    clearStance,
    signUp,
    signIn,
    signOut,
    addFriendByHandle,
    acceptFriend,
    declineFriend,
    publishCustomQuestion,
    importExternalCustomQuestions,
    getDeckQuestions,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppStore(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppProvider');
  return ctx;
}
