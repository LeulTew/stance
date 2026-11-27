import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { FriendRecord, QuestionCategory, HeatLevel, StanceQuestion, UserProfile } from '../types/stance';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

function mapProfileRow(row: {
  id: string;
  handle: string;
  display_name: string;
  monogram_color: string;
  created_at: string;
}): UserProfile {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    monogramColor: row.monogram_color,
    createdAt: row.created_at,
  };
}

export async function remoteSignUp(params: {
  email: string;
  password: string;
  displayName: string;
  handle: string;
  monogramColor: string;
}): Promise<{ user: UserProfile | null; error: string | null }> {
  if (!supabase) return { user: null, error: 'Supabase not configured' };

  const { data, error } = await supabase.auth.signUp({
    email: params.email,
    password: params.password,
    options: {
      data: {
        display_name: params.displayName,
        handle: params.handle,
        monogram_color: params.monogramColor,
      },
    },
  });

  if (error) return { user: null, error: error.message };
  if (!data.user) return { user: null, error: 'Could not create account' };

  const profileRow = {
    id: data.user.id,
    handle: params.handle,
    display_name: params.displayName,
    monogram_color: params.monogramColor,
  };

  const { error: profileError } = await supabase.from('profiles').upsert(profileRow);
  if (profileError) return { user: null, error: profileError.message };

  return {
    user: {
      id: data.user.id,
      handle: params.handle,
      displayName: params.displayName,
      monogramColor: params.monogramColor,
      createdAt: new Date().toISOString(),
    },
    error: null,
  };
}

export async function remoteSignIn(params: {
  email: string;
  password: string;
}): Promise<{ user: UserProfile | null; error: string | null }> {
  if (!supabase) return { user: null, error: 'Supabase not configured' };

  const { data, error } = await supabase.auth.signInWithPassword({
    email: params.email,
    password: params.password,
  });

  if (error) return { user: null, error: error.message };
  if (!data.user) return { user: null, error: 'Account not found' };

  const { data: profile, error: profErr } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', data.user.id)
    .maybeSingle();

  if (profErr || !profile) {
    return { user: null, error: profErr?.message ?? 'Profile not found' };
  }

  return {
    user: mapProfileRow(profile),
    error: null,
  };
}

export async function fetchSupabaseSnapshot(userId: string): Promise<{
  user: UserProfile | null;
  stances: Record<string, string>;
  friends: FriendRecord[];
  customQuestions: StanceQuestion[];
  error: string | null;
}> {
  if (!supabase) {
    return { user: null, stances: {}, friends: [], customQuestions: [], error: null };
  }

  const [
    { data: profile, error: pErr },
    { data: myStancesRows, error: sErr },
    { data: friendships, error: fErr },
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase.from('stances').select('question_id, choice').eq('user_id', userId),
    supabase
      .from('friendships')
      .select('requester_id, addressee_id, status')
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`),
  ]);

  if (pErr || sErr || fErr) {
    return {
      user: null,
      stances: {},
      friends: [],
      customQuestions: [],
      error: pErr?.message ?? sErr?.message ?? fErr?.message ?? 'Sync failed',
    };
  }

  const stances: Record<string, string> = {};
  for (const row of myStancesRows ?? []) {
    stances[row.question_id] = row.choice;
  }

  const peerIds = new Set<string>();
  const peerStatus = new Map<string, FriendRecord['status']>();
  for (const f of friendships ?? []) {
    const isRequester = f.requester_id === userId;
    const peerId = isRequester ? f.addressee_id : f.requester_id;
    peerIds.add(peerId);
    if (f.status === 'accepted') {
      peerStatus.set(peerId, 'accepted');
    } else {
      peerStatus.set(peerId, isRequester ? 'pending_outgoing' : 'pending_incoming');
    }
  }

  let friends: FriendRecord[] = [];
  if (peerIds.size > 0) {
    const idList = Array.from(peerIds);
    const [{ data: peerProfiles }, { data: peerStances }] = await Promise.all([
      supabase.from('profiles').select('*').in('id', idList),
      supabase.from('stances').select('user_id, question_id, choice').in('user_id', idList),
    ]);

    const stancesByPeer = new Map<string, Record<string, string>>();
    for (const s of peerStances ?? []) {
      const bucket = stancesByPeer.get(s.user_id) ?? {};
      bucket[s.question_id] = s.choice;
      stancesByPeer.set(s.user_id, bucket);
    }

    friends = (peerProfiles ?? []).map((p) => ({
      profile: mapProfileRow(p),
      status: peerStatus.get(p.id) ?? 'pending_outgoing',
      stances: stancesByPeer.get(p.id) ?? {},
    }));
  }

  const visibleCreators = [userId, ...Array.from(peerIds)];
  const { data: customRows } = await supabase
    .from('custom_questions')
    .select('*')
    .in('creator_id', visibleCreators);

  const handleById = new Map<string, string>();
  if (profile) handleById.set(profile.id, profile.handle);
  for (const f of friends) handleById.set(f.profile.id, f.profile.handle);

  const customQuestions: StanceQuestion[] = (customRows ?? []).map((c) => ({
    id: c.id,
    question: c.question,
    category: (c.category as QuestionCategory) ?? 'Custom',
    audienceRaw: 'Custom',
    audienceTags: Array.isArray(c.audience_tags) ? c.audience_tags : ['Everyone'],
    heatLevel: (c.heat_level as HeatLevel) ?? 'Debate',
    options: Array.isArray(c.options) ? c.options : ['Side A', 'Side B'],
    allowBoth: Boolean(c.allow_both),
    allowNeither: Boolean(c.allow_neither),
    visualAssetConcept: c.visual_asset_concept ?? 'Custom question card',
    isCustom: true,
    creatorHandle: handleById.get(c.creator_id) ?? 'friend',
    visualBadgeId: c.visual_badge_id ?? 'stamp-lightning',
    customImageUrl: c.custom_image_url ?? undefined,
  }));

  return {
    user: profile ? mapProfileRow(profile) : null,
    stances,
    friends,
    customQuestions,
    error: null,
  };
}

export async function remoteUpsertStance(
  userId: string,
  questionId: string,
  choice: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: null };
  const { error } = await supabase.from('stances').upsert(
    {
      user_id: userId,
      question_id: questionId,
      choice,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,question_id' }
  );
  return { error: error?.message ?? null };
}

export async function remoteDeleteStance(
  userId: string,
  questionId: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: null };
  const { error } = await supabase
    .from('stances')
    .delete()
    .eq('user_id', userId)
    .eq('question_id', questionId);
  return { error: error?.message ?? null };
}

export async function remotePublishCustomQuestion(
  creatorId: string,
  q: StanceQuestion
): Promise<{ error: string | null }> {
  if (!supabase) return { error: null };
  const { error } = await supabase.from('custom_questions').insert({
    id: q.id,
    creator_id: creatorId,
    category: q.category,
    audience_tags: q.audienceTags,
    heat_level: q.heatLevel,
    question: q.question,
    options: q.options,
    allow_both: q.allowBoth,
    allow_neither: q.allowNeither,
    visual_asset_concept: q.visualAssetConcept,
    visual_badge_id: q.visualBadgeId ?? 'stamp-lightning',
    custom_image_url: q.customImageUrl ?? null,
    visibility: 'friends',
  });
  return { error: error?.message ?? null };
}

export async function remoteAddFriendByHandle(
  currentUserId: string,
  targetHandle: string
): Promise<{ friend: FriendRecord | null; error: string | null }> {
  if (!supabase) return { friend: null, error: null };

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('handle', targetHandle)
    .maybeSingle();

  if (error || !profile) {
    return { friend: null, error: `No account found for @${targetHandle}` };
  }
  if (profile.id === currentUserId) {
    return { friend: null, error: 'You cannot add your own handle' };
  }

  const { error: reqErr } = await supabase.from('friendships').insert({
    requester_id: currentUserId,
    addressee_id: profile.id,
    status: 'pending',
  });

  if (reqErr) return { friend: null, error: reqErr.message };

  return {
    friend: {
      profile: mapProfileRow(profile),
      status: 'pending_outgoing',
      stances: {},
    },
    error: null,
  };
}

export async function remoteAcceptFriend(
  userId: string,
  friendId: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: null };
  const { error } = await supabase
    .from('friendships')
    .update({ status: 'accepted' })
    .eq('requester_id', friendId)
    .eq('addressee_id', userId);
  return { error: error?.message ?? null };
}

export async function remoteDeclineFriend(
  userId: string,
  friendId: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: null };
  const { error } = await supabase
    .from('friendships')
    .delete()
    .or(
      `and(requester_id.eq.${userId},addressee_id.eq.${friendId}),and(requester_id.eq.${friendId},addressee_id.eq.${userId})`
    );
  return { error: error?.message ?? null };
}
