import { ConvexError } from 'convex/values';
import type { ConvexReactClient } from 'convex/react';
import { api } from '../../convex/_generated/api';
import type { CustomStack, FriendRecord, HeatLevel, QuestionCategory, StanceQuestion, UserProfile } from '../types/stance';
import { debug } from './debug';
import { PermanentError, type Remote } from './sync';

type ProfileRow = { id: string; handle: string; displayName: string; color: string; avatar?: string; createdAt: number };

export function toProfile(p: ProfileRow): UserProfile {
  return {
    id: p.id,
    handle: p.handle,
    displayName: p.displayName,
    monogramColor: p.color,
    ...(p.avatar ? { avatar: p.avatar } : {}),
    createdAt: new Date(p.createdAt).toISOString(),
  };
}

/** How long a server call may take before sync treats it as failed and retries later. */
export const CALL_TIMEOUT_MS = 15_000;

/**
 * Rejects if `p` hasn't settled in time. The Convex client holds calls while its connection is
 * down; giving up on our side is safe because every call here is a read or an idempotent write.
 */
export function withTimeout<T>(p: Promise<T>, ms = CALL_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('The server took too long. Will retry.')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

/** Errors the server will repeat for the same data become PermanentError, so sync stops retrying them. */
async function call<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await withTimeout(fn());
  } catch (e) {
    if (e instanceof ConvexError && (e.data as { permanent?: boolean } | undefined)?.permanent) {
      throw new PermanentError((e.data as { message?: string }).message ?? 'Refused');
    }
    throw e;
  }
}

/** The Convex side of sync for one signed-in player. */
export function createConvexRemote(client: ConvexReactClient, userId: string): Remote {
  return {
    serverNow: () => call(() => client.mutation(api.stances.serverNow, {})),

    // expectedUser makes the server refuse the batch if this tab's login changed to another account.
    pushStances: (rows) => call(() => client.mutation(api.stances.push, { rows, expectedUser: userId })),

    pullOwnStances: () => call(() => client.query(api.stances.mine, {})),

    pushCustomQuestion: async (q) => {
      await call(() =>
        client.mutation(api.questions.push, {
          q: {
            id: q.id,
            question: q.question,
            category: q.category,
            options: q.options,
            allowBoth: q.allowBoth,
            allowNeither: q.allowNeither,
            heatLevel: q.heatLevel,
            audienceTags: q.audienceTags ?? [],
            visualAssetConcept: q.visualAssetConcept || 'Custom question',
            visualBadgeId: q.visualBadgeId,
            ...(q.optionArtIds ? { optionArtIds: q.optionArtIds } : {}),
            ...(q.optionImages !== undefined ? { optionImages: q.optionImages } : {}),
            customImageUrl: q.customImageUrl,
            ...(q.subcategory ? { subcategory: q.subcategory } : {}),
            ...(q.spice !== undefined ? { spice: q.spice } : {}),
            ...(q.triviaReveal !== undefined ? { triviaReveal: q.triviaReveal } : {}),
          },
        })
      );
    },

    pushStack: async (s: CustomStack) => {
      await call(() =>
        client.mutation(api.stacks.upsert, {
          stack: {
            id: s.id,
            name: s.name,
            questionIds: s.questionIds,
            createdAt: s.createdAt,
            updatedAt: s.updatedAt,
          },
        })
      );
    },

    pullOwnStacks: () => call(() => client.query(api.stacks.mine, {})),

    async pullSocial() {
      const snap = await call(() => client.query(api.circle.snapshot, {}));
      const accepted = snap.friends.filter((f) => f.status === 'accepted');
      const [picks, questions] = await Promise.all([
        Promise.all(accepted.map((f) => call(() => client.query(api.circle.picksOf, { userId: f.profile.id })))),
        Promise.all([userId, ...accepted.map((f) => f.profile.id)].map((id) => call(() => client.query(api.circle.questionsOf, { userId: id })))),
      ]);
      const picksById = new Map(accepted.map((f, i) => [f.profile.id, picks[i]]));
      const friends: FriendRecord[] = snap.friends.map((f) => ({
        profile: toProfile(f.profile),
        status: f.status as FriendRecord['status'],
        stances: Object.fromEntries((picksById.get(f.profile.id) ?? []).map((p) => [p.questionId, p.choice])),
      }));
      const customQuestions: StanceQuestion[] = questions.flat().map((c) => ({
        id: c.id,
        question: c.question,
        category: c.category as QuestionCategory,
        ...(c.subcategory ? { subcategory: c.subcategory } : {}),
        ...(c.spice !== undefined ? { spice: c.spice } : {}),
        ...(c.triviaReveal !== undefined ? { triviaReveal: c.triviaReveal } : {}),
        audienceRaw: 'Custom',
        audienceTags: c.audienceTags,
        heatLevel: c.heatLevel as HeatLevel,
        options: c.options,
        allowBoth: c.allowBoth,
        allowNeither: c.allowNeither,
        visualAssetConcept: c.visualAssetConcept,
        isCustom: true,
        creatorHandle: c.creatorHandle,
        visualBadgeId: c.visualBadgeId,
        optionArtIds: c.optionArtIds,
        optionImages: c.optionImages,
        customImageUrl: c.customImageUrl,
        createdAt: c.createdAt,
      }));
      return { profile: snap.profile ? toProfile(snap.profile) : null, friends, customQuestions };
    },
  };
}

/**
 * Calls `onChange` when anything this player can see changes on the server. Convex queries are
 * live, so watching one small "version" query is enough. It also fires once on (re)connect.
 */
export function watchCircle(client: ConvexReactClient, onChange: () => void): () => void {
  const watch = client.watchQuery(api.circle.version, {});
  let last: string | undefined;
  return watch.onUpdate(() => {
    let v: string | undefined;
    try {
      v = watch.localQueryResult();
    } catch (e) {
      debug('version watch error', (e as Error).message);
      return; // signed out mid-flight; the store switches away
    }
    debug('version', v === last ? 'same' : 'changed', v === undefined ? 'pending' : '');
    if (v !== undefined && v !== last) {
      last = v;
      onChange();
    }
  });
}
