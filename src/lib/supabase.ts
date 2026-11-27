import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { FriendRecord, HeatLevel, QuestionCategory, StanceQuestion, UserProfile } from '../types/stance';
import { PermanentError, type Remote, type ServerStance } from './sync';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

type ProfileRow = { id: string; handle: string; display_name: string; monogram_color: string; created_at: string };

export function mapProfileRow(row: ProfileRow): UserProfile {
  return { id: row.id, handle: row.handle, displayName: row.display_name, monogramColor: row.monogram_color, createdAt: row.created_at };
}

const PAGE = 1000;

type DbError = { message: string; code?: string } | null;
type Page<T> = PromiseLike<{ data: T[] | null; error: DbError }>;

/** Bad data the server will refuse every time (check or unique rules, bad input), not a network blip. */
export function toError(error: { message: string; code?: string }): Error {
  // 23503 (missing profile row) heals once the profile exists, so it is worth retrying.
  return error.code && /^(22|23)/.test(error.code) && error.code !== '23503' ? new PermanentError(error.message) : new Error(error.message);
}

/**
 * Reads a whole result by key, a page at a time, until an empty page comes back. Paging by key
 * never skips rows when others insert meanwhile, and works whatever the project's row cap is.
 */
export async function selectAll<T>(page: (after: string | null) => Page<T>, key: (row: T) => string): Promise<T[]> {
  const out: T[] = [];
  let after: string | null = null;
  for (;;) {
    const { data, error } = await page(after);
    if (error) throw toError(error);
    if (!data || data.length === 0) return out;
    out.push(...data);
    after = key(data[data.length - 1]);
  }
}

function friendlyAuthError(message: string): string {
  if (/already registered|already been registered/i.test(message)) return 'That email already has an account. Sign in instead.';
  if (/Database error saving new user/i.test(message)) return 'That handle was just taken. Try another.';
  if (/Invalid login credentials/i.test(message)) return 'Wrong email or password.';
  if (/Email not confirmed/i.test(message)) return 'Confirm ur email first, then sign in.';
  if (/Failed to fetch|NetworkError|network/i.test(message)) return 'No connection. Try again when u are online.';
  return message;
}

export async function isHandleAvailable(handle: string): Promise<boolean | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('handle_available', { p_handle: handle });
  if (error) return null;
  return Boolean(data);
}

export async function remoteSignUp(params: {
  email: string;
  password: string;
  displayName: string;
  handle: string;
  monogramColor: string;
}): Promise<{ user: UserProfile | null; needsConfirm: boolean; error: string | null }> {
  if (!supabase) return { user: null, needsConfirm: false, error: 'Accounts are not set up yet.' };
  const available = await isHandleAvailable(params.handle);
  if (available === false) return { user: null, needsConfirm: false, error: `@${params.handle} is taken. Try another.` };

  const { data, error } = await supabase.auth.signUp({
    email: params.email,
    password: params.password,
    options: {
      emailRedirectTo: `${window.location.origin}/auth`,
      data: { display_name: params.displayName, handle: params.handle, monogram_color: params.monogramColor },
    },
  });
  if (error) return { user: null, needsConfirm: false, error: friendlyAuthError(error.message) };
  if (!data.user) return { user: null, needsConfirm: false, error: 'Could not create the account.' };
  // Supabase hides existing emails by returning a user with no identities.
  if (data.user.identities && data.user.identities.length === 0) {
    return { user: null, needsConfirm: false, error: 'That email already has an account. Sign in instead.' };
  }
  const user: UserProfile = {
    id: data.user.id,
    handle: params.handle,
    displayName: params.displayName,
    monogramColor: params.monogramColor,
    createdAt: data.user.created_at,
  };
  return { user, needsConfirm: !data.session, error: null };
}

export async function remoteSignIn(params: { email: string; password: string }): Promise<{ error: string | null }> {
  if (!supabase) return { error: 'Accounts are not set up yet.' };
  const { error } = await supabase.auth.signInWithPassword(params);
  return { error: error ? friendlyAuthError(error.message) : null };
}

export async function fetchProfile(userId: string): Promise<UserProfile | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? mapProfileRow(data as ProfileRow) : null;
}

export type FriendRequestResult = 'requested' | 'accepted' | 'already_friends' | 'not_found' | 'self';

export async function requestFriend(handle: string): Promise<FriendRequestResult> {
  const { data, error } = await supabase!.rpc('request_friend', { p_handle: handle });
  if (error) throw new Error(friendlyAuthError(error.message));
  return data as FriendRequestResult;
}

export async function respondFriend(peerId: string, accept: boolean): Promise<string> {
  const { data, error } = await supabase!.rpc('respond_friend', { p_peer: peerId, p_accept: accept });
  if (error) throw new Error(friendlyAuthError(error.message));
  return data as string;
}

export async function removeFriend(peerId: string): Promise<void> {
  const { error } = await supabase!.rpc('remove_friend', { p_peer: peerId });
  if (error) throw new Error(friendlyAuthError(error.message));
}

type CustomRow = {
  id: string;
  creator_id: string;
  category: string;
  audience_tags: string[] | null;
  heat_level: string;
  question: string;
  options: unknown;
  allow_both: boolean;
  allow_neither: boolean;
  visual_asset_concept: string | null;
  visual_badge_id: string | null;
  custom_image_url: string | null;
};

function mapCustom(c: CustomRow, handleById: Map<string, string>): StanceQuestion {
  return {
    id: c.id,
    question: c.question,
    category: (c.category as QuestionCategory) ?? 'Custom',
    audienceRaw: 'Custom',
    audienceTags: Array.isArray(c.audience_tags) ? c.audience_tags : ['Friends'],
    heatLevel: (c.heat_level as HeatLevel) ?? 'Debate',
    options: Array.isArray(c.options) ? (c.options as string[]) : ['Side A', 'Side B'],
    allowBoth: Boolean(c.allow_both),
    allowNeither: Boolean(c.allow_neither),
    visualAssetConcept: c.visual_asset_concept ?? '',
    isCustom: true,
    creatorHandle: handleById.get(c.creator_id) ?? 'friend',
    visualBadgeId: c.visual_badge_id ?? undefined,
    customImageUrl: c.custom_image_url ?? undefined,
  };
}

/** The Supabase side of sync for one signed-in player. */
export function createSupabaseRemote(userId: string): Remote {
  const db = supabase!;
  return {
    async serverNow() {
      const { data, error } = await db.rpc('server_now');
      if (error) throw toError(error);
      return new Date(data as string).getTime();
    },

    async pushStances(rows) {
      // p_user makes the server refuse the batch if this tab's login changed to another account.
      const { data, error } = await db.rpc('push_stances', { p_rows: rows, p_user: userId });
      if (error) throw new Error(error.message);
      return (data ?? []) as ServerStance[];
    },

    async pullOwnStances() {
      return selectAll<ServerStance>(
        (after) => {
          const q = db.from('stances').select('question_id, choice, deleted, client_updated_at').eq('user_id', userId).order('question_id').limit(PAGE);
          return after === null ? q : q.gt('question_id', after);
        },
        (r) => r.question_id
      );
    },

    async pushCustomQuestion(q) {
      const { error } = await db.from('custom_questions').upsert(
        {
          id: q.id,
          creator_id: userId,
          category: q.category,
          audience_tags: q.audienceTags,
          heat_level: q.heatLevel,
          question: q.question,
          options: q.options,
          allow_both: q.allowBoth,
          allow_neither: q.allowNeither,
          visual_asset_concept: q.visualAssetConcept || 'Custom question',
          visual_badge_id: q.visualBadgeId ?? 'stamp-lightning',
          custom_image_url: q.customImageUrl ?? null,
          visibility: 'friends',
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
      if (error) throw toError(error);
    },

    async pullSocial() {
      const [profileRow, friendships] = await Promise.all([
        fetchProfile(userId),
        selectAll<{ id: string; requester_id: string; addressee_id: string; status: string }>(
          (after) => {
            const q = db.from('friendships').select('id, requester_id, addressee_id, status').or(`requester_id.eq.${userId},addressee_id.eq.${userId}`).order('id').limit(PAGE);
            return after === null ? q : q.gt('id', after);
          },
          (r) => r.id
        ),
      ]);

      const status = new Map<string, FriendRecord['status']>();
      for (const f of friendships) {
        if (f.status !== 'accepted' && f.status !== 'pending') continue;
        const mine = f.requester_id === userId;
        const peer = mine ? f.addressee_id : f.requester_id;
        status.set(peer, f.status === 'accepted' ? 'accepted' : mine ? 'pending_outgoing' : 'pending_incoming');
      }
      const peerIds = [...status.keys()];
      const acceptedIds = peerIds.filter((id) => status.get(id) === 'accepted');

      const [peerProfiles, peerStances, customRows] = await Promise.all([
        peerIds.length
          ? selectAll<ProfileRow>(
              (after) => {
                const q = db.from('profiles').select('*').in('id', peerIds).order('id').limit(PAGE);
                return after === null ? q : q.gt('id', after);
              },
              (r) => r.id
            )
          : Promise.resolve([]),
        acceptedIds.length
          ? selectAll<{ id: string; user_id: string; question_id: string; choice: string }>(
              (after) => {
                const q = db.from('stances').select('id, user_id, question_id, choice').in('user_id', acceptedIds).eq('deleted', false).order('id').limit(PAGE);
                return after === null ? q : q.gt('id', after);
              },
              (r) => r.id
            )
          : Promise.resolve([]),
        selectAll<CustomRow>(
          (after) => {
            const q = db.from('custom_questions').select('*').in('creator_id', [userId, ...acceptedIds]).order('id').limit(PAGE);
            return after === null ? q : q.gt('id', after);
          },
          (r) => r.id
        ),
      ]);

      const stancesByPeer = new Map<string, Record<string, string>>();
      for (const s of peerStances) {
        const bucket = stancesByPeer.get(s.user_id) ?? {};
        bucket[s.question_id] = s.choice;
        stancesByPeer.set(s.user_id, bucket);
      }
      const friends: FriendRecord[] = peerProfiles.map((p) => ({
        profile: mapProfileRow(p),
        status: status.get(p.id)!,
        stances: stancesByPeer.get(p.id) ?? {},
      }));

      const handleById = new Map<string, string>(peerProfiles.map((p) => [p.id, p.handle]));
      if (profileRow) handleById.set(profileRow.id, profileRow.handle);

      return { profile: profileRow, friends, customQuestions: customRows.map((c) => mapCustom(c, handleById)) };
    },
  };
}

/**
 * Calls `onChange` when something this player can see changes on the server: their friendships
 * (both directions) and the picks and questions of themselves and their friends. Each stream is
 * filtered on the server, so a client only hears about its own circle.
 */
export function subscribeToChanges(userId: string, friendIds: string[], onChange: () => void): () => void {
  if (!supabase) return () => {};
  const db = supabase;
  const channel = db.channel(`stance-${userId}-${Math.random().toString(36).slice(2)}`);
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `requester_id=eq.${userId}` }, onChange);
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `addressee_id=eq.${userId}` }, onChange);
  // Realtime "in" filters take at most 100 values, so large circles get several streams.
  const ids = [userId, ...friendIds];
  for (let i = 0; i < ids.length; i += 100) {
    const list = ids.slice(i, i + 100).join(',');
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'stances', filter: `user_id=in.(${list})` }, onChange);
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'custom_questions', filter: `creator_id=in.(${list})` }, onChange);
  }
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') onChange();
  });
  return () => {
    void db.removeChannel(channel);
  };
}
