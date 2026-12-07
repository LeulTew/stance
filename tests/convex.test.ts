// @vitest-environment edge-runtime
import { convexTest } from 'convex-test';
import authTest from '@convex-dev/auth/test';
import passwordTest from '@convex-dev/auth/components/password/test';
import usernameTest from '@convex-dev/auth/components/username/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, internal } from '../convex/_generated/api';
import type { Id } from '../convex/_generated/dataModel';
import schema from '../convex/schema';

/**
 * Runs the real backend functions (and the real Convex Auth sign-up and sign-in) in memory.
 * Nothing is installed or started on the machine.
 */
const modules = import.meta.glob('../convex/**/*.ts');
// Convex sets this on real deployments; the in-memory backend needs a stand-in for token issuers.
process.env.CONVEX_CLOUD_URL ??= 'https://in-memory.convex.cloud';

function backend() {
  const t = convexTest(schema, modules);
  authTest.registerCore(t);
  passwordTest.registerPassword(t, 'authPassword');
  usernameTest.registerUsername(t, 'authUsername');
  return t;
}

type T = ReturnType<typeof backend>;
const PASSWORD = 'correct horse battery staple';

async function account(t: T, handle: string, name = handle) {
  const r = await t.mutation(api.auth.signUpWithUsernamePassword, { username: handle, password: PASSWORD });
  if (r.status !== 'complete') throw new Error(`sign-up failed: ${JSON.stringify(r)}`);
  const as = t.withIdentity(authTest.sessionIdentity(r.tokens));
  await as.mutation(api.users.finishSignUp, { displayName: name, color: '#5CA8FF' });
  const me = await as.query(api.users.me, {});
  return { as, id: me!.id as string };
}

const pick = (questionId: string, choice: string | null, at: number) => ({ questionId, choice, deleted: choice === null, at });

describe('accounts', () => {
  it('signs up with a handle, stores name and color, and signs in again', async () => {
    const t = backend();
    const abel = await account(t, 'abel', 'Abel T');
    expect(await abel.as.query(api.users.me, {})).toMatchObject({ handle: 'abel', displayName: 'Abel T', color: '#5CA8FF' });
    const again = await t.mutation(api.auth.signInWithUsernamePassword, { username: 'abel', password: PASSWORD });
    expect(again.status).toBe('complete');
    const wrong = await t.mutation(api.auth.signInWithUsernamePassword, { username: 'abel', password: 'nope nope nope' });
    expect(wrong).toMatchObject({ status: 'error', userError: { error: 'INVALID_CREDENTIALS' } });
  });

  it('refuses a taken handle and reports availability', async () => {
    const t = backend();
    await account(t, 'abel');
    const dup = await t.mutation(api.auth.signUpWithUsernamePassword, { username: 'abel', password: PASSWORD });
    expect(dup).toMatchObject({ status: 'error', userError: { error: 'USERNAME_TAKEN' } });
    expect(await t.query(api.users.handleAvailable, { handle: 'abel' })).toBe(false);
    expect(await t.query(api.users.handleAvailable, { handle: 'fresh_one' })).toBe(true);
    expect(await t.query(api.users.handleAvailable, { handle: 'Bad Name' })).toBe(false);
  });

  it('refuses everything to signed-out callers', async () => {
    const t = backend();
    await expect(t.query(api.stances.mine, {})).rejects.toThrow(/Sign in/);
    await expect(t.mutation(api.friends.request, { handle: 'abel' })).rejects.toThrow(/Sign in/);
    expect(await t.query(api.users.me, {})).toBeNull();
  });
});

describe('picks', () => {
  it('stores picks, keeps the newest, and returns what it stored', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const r1 = await a.as.mutation(api.stances.push, { rows: [pick('Q001', 'Team Iron Man', 1000)], expectedUser: a.id });
    expect(r1).toEqual([pick('Q001', 'Team Iron Man', 1000)]);
    const older = await a.as.mutation(api.stances.push, { rows: [pick('Q001', 'Team Cap', 500)], expectedUser: a.id });
    expect(older[0].choice).toBe('Team Iron Man');
    const newer = await a.as.mutation(api.stances.push, { rows: [pick('Q001', 'Team Cap', 2000)], expectedUser: a.id });
    expect(newer[0].choice).toBe('Team Cap');
    const removed = await a.as.mutation(api.stances.push, { rows: [pick('Q001', null, 3000)], expectedUser: a.id });
    expect(removed[0]).toMatchObject({ choice: null, deleted: true });
    expect(await a.as.query(api.stances.mine, {})).toEqual([pick('Q001', null, 3000)]);
  });

  it('caps times from the future at the server clock', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const r = await a.as.mutation(api.stances.push, { rows: [pick('Q002', 'x', 9e15)], expectedUser: a.id });
    expect(r[0].at).toBeLessThanOrEqual(Date.now());
  });

  it('skips malformed rows and keeps the good ones', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const r = await a.as.mutation(api.stances.push, {
      rows: [pick('Q003', 'x'.repeat(121), 1), pick('bad id', 'x', 1), pick('Q004', '  ', 1), pick('Q005', 'Marvel', 1)],
      expectedUser: a.id,
    });
    expect(r.map((x) => x.questionId)).toEqual(['Q005']);
  });

  it('refuses a batch meant for another account', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    await expect(a.as.mutation(api.stances.push, { rows: [pick('Q006', 'x', 1)], expectedUser: b.id })).rejects.toThrow(/different account/);
  });

  it('tells the time', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    expect(Math.abs((await a.as.mutation(api.stances.serverNow, {})) - Date.now())).toBeLessThan(60_000);
  });
});

describe('friends', () => {
  it('keeps picks private until the other person accepts', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    await a.as.mutation(api.stances.push, { rows: [pick('Q001', 'Team Cap', 1)], expectedUser: a.id });
    expect(await b.as.query(api.circle.picksOf, { userId: a.id })).toEqual([]);

    expect(await a.as.mutation(api.friends.request, { handle: '@BETHEL' })).toBe('requested');
    expect(await b.as.query(api.circle.picksOf, { userId: a.id })).toEqual([]);
    // The requester cannot accept their own request.
    expect(await a.as.mutation(api.friends.respond, { peerId: b.id, accept: true })).toBe('gone');

    const incoming = await b.as.query(api.circle.snapshot, {});
    expect(incoming.friends).toEqual([expect.objectContaining({ status: 'pending_incoming', profile: expect.objectContaining({ handle: 'abel' }) })]);
    expect(await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true })).toBe('accepted');
    expect(await b.as.query(api.circle.picksOf, { userId: a.id })).toEqual([{ questionId: 'Q001', choice: 'Team Cap' }]);
    expect((await a.as.query(api.circle.snapshot, {})).friends[0].status).toBe('accepted');
  });

  it('asking back accepts, unknown and self are reported', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    await account(t, 'caleb');
    const c = await t.mutation(api.auth.signInWithUsernamePassword, { username: 'caleb', password: PASSWORD });
    if (c.status !== 'complete') throw new Error('sign-in failed');
    const cAs = t.withIdentity(authTest.sessionIdentity(c.tokens));
    expect(await cAs.mutation(api.friends.request, { handle: 'abel' })).toBe('requested');
    expect(await a.as.mutation(api.friends.request, { handle: 'caleb' })).toBe('accepted');
    expect(await a.as.mutation(api.friends.request, { handle: 'caleb' })).toBe('already_friends');
    expect(await a.as.mutation(api.friends.request, { handle: 'nobody' })).toBe('not_found');
    expect(await a.as.mutation(api.friends.request, { handle: 'abel' })).toBe('self');
  });

  it('removing ends access both ways, and either can ask again', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    await b.as.mutation(api.stances.push, { rows: [pick('Q010', 'Yes', 1)], expectedUser: b.id });
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    expect(await a.as.query(api.circle.picksOf, { userId: b.id })).toEqual([{ questionId: 'Q010', choice: 'Yes' }]);
    await b.as.mutation(api.friends.remove, { peerId: a.id });
    expect(await a.as.query(api.circle.picksOf, { userId: b.id })).toEqual([]);
    expect((await a.as.query(api.circle.snapshot, {})).friends).toEqual([]);
    expect(await b.as.mutation(api.friends.request, { handle: 'abel' })).toBe('requested');
  });

  it('a declined person cannot ask again for a week, but the decliner can', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    expect(await b.as.mutation(api.friends.respond, { peerId: a.id, accept: false })).toBe('declined');
    expect(await a.as.mutation(api.friends.request, { handle: 'bethel' })).toBe('requested');
    expect((await b.as.query(api.circle.snapshot, {})).friends).toEqual([]); // nothing new reached Bethel
    expect(await b.as.mutation(api.friends.request, { handle: 'abel' })).toBe('requested');
    expect((await a.as.query(api.circle.snapshot, {})).friends[0].status).toBe('pending_incoming');
  });
});

describe('questions and live updates', () => {
  const q = {
    id: 'CTEA1',
    question: 'Tea or coffee',
    category: 'Custom',
    options: ['Tea', 'Coffee'],
    allowBoth: false,
    allowNeither: false,
    heatLevel: 'Debate',
    audienceTags: ['Friends'],
    visualAssetConcept: '',
  };

  it('only friends see a player’s questions; bad ones are refused for good', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    await a.as.mutation(api.questions.push, { q });
    await a.as.mutation(api.questions.push, { q }); // sending again is harmless
    expect(await b.as.query(api.circle.questionsOf, { userId: a.id })).toEqual([]);
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    expect((await b.as.query(api.circle.questionsOf, { userId: a.id })).map((x) => x.id)).toEqual(['CTEA1']);
    await expect(a.as.mutation(api.questions.push, { q: { ...q, id: 'Q001' } })).rejects.toThrow(/breaks the rules/);
    await expect(a.as.mutation(api.questions.push, { q: { ...q, id: 'CONE1', options: ['Only'] } })).rejects.toThrow(/breaks the rules/);
    await expect(b.as.mutation(api.questions.push, { q })).rejects.toThrow(/already uses/);
  });

  it('stores valid optionArtIds and rejects traversal or count mismatches', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    await a.as.mutation(api.questions.push, {
      q: { ...q, id: 'CART1', optionArtIds: ['obj:tea-cup', 'item:coffee-mug'] },
    });
    await a.as.mutation(api.questions.push, {
      q: { ...q, id: 'CART2', optionArtIds: ['obj:tea-cup', null] },
    });
    const stored = await a.as.query(api.circle.questionsOf, { userId: a.id });
    const cart1 = stored.find((x) => x.id === 'CART1');
    const cart2 = stored.find((x) => x.id === 'CART2');
    expect(cart1?.optionArtIds).toEqual(['obj:tea-cup', 'item:coffee-mug']);
    expect(typeof cart1?.createdAt).toBe('number');
    expect(cart2?.optionArtIds).toEqual(['obj:tea-cup', null]);

    await expect(
      a.as.mutation(api.questions.push, { q: { ...q, id: 'CBAD1', optionArtIds: ['../etc', 'item:coffee-mug'] } })
    ).rejects.toThrow(/breaks the rules/);
    await expect(
      a.as.mutation(api.questions.push, { q: { ...q, id: 'CBAD2', optionArtIds: ['obj:a', 'obj:b', 'obj:c'] } })
    ).rejects.toThrow(/breaks the rules/);
  });

  it('removes a custom question for its creator, tombstones creator stance, bumps version, and is idempotent', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    await a.as.mutation(api.questions.push, { q: { ...q, id: 'CDEL1' } });
    await a.as.mutation(api.stances.push, { rows: [pick('CDEL1', 'Tea', 1000)], expectedUser: a.id });

    await expect(b.as.mutation(api.questions.remove, { id: 'CDEL1' })).rejects.toThrow(/Only the creator/);
    await expect(a.as.mutation(api.questions.remove, { id: 'Q001' })).rejects.toThrow(/Invalid question id/);

    const v1 = await a.as.query(api.circle.version, {});
    expect(await a.as.mutation(api.questions.remove, { id: 'CDEL1' })).toEqual({ removed: true });
    const v2 = await a.as.query(api.circle.version, {});
    expect(v2).not.toBe(v1);

    expect((await a.as.query(api.circle.questionsOf, { userId: a.id })).find((x) => x.id === 'CDEL1')).toBeUndefined();
    const myStances = await a.as.query(api.stances.mine, {});
    expect(myStances.find((s) => s.questionId === 'CDEL1')).toMatchObject({
      questionId: 'CDEL1',
      choice: null,
      deleted: true,
    });
    expect(await a.as.mutation(api.questions.remove, { id: 'CDEL1' })).toEqual({ removed: false });
  });

  it('the version moves when a friend picks, and not for strangers', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    const c = await account(t, 'caleb');
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    const v1 = await a.as.query(api.circle.version, {});
    await c.as.mutation(api.stances.push, { rows: [pick('Q001', 'x', 1)], expectedUser: c.id });
    expect(await a.as.query(api.circle.version, {})).toBe(v1);
    await b.as.mutation(api.stances.push, { rows: [pick('Q001', 'y', 1)], expectedUser: b.id });
    expect(await a.as.query(api.circle.version, {})).not.toBe(v1);
  });
});

describe('recovery codes', () => {
  it('reset a forgotten password once, then the code is used up', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const code = await a.as.mutation(api.recovery.createCode, {});
    expect(code).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){4}$/);
    const r = await t.mutation(api.recovery.resetPassword, { handle: '@Abel', code: code.toLowerCase().replace(/-/g, ' '), newPassword: 'a brand new passphrase' });
    expect(r).toMatchObject({ ok: true });
    const signed = await t.mutation(api.auth.signInWithUsernamePassword, { username: 'abel', password: 'a brand new passphrase' });
    expect(signed.status).toBe('complete');
    const again = await t.mutation(api.recovery.resetPassword, { handle: 'abel', code, newPassword: 'another new passphrase' });
    expect(again).toMatchObject({ ok: false });
  });

  it('a new code replaces the old one, and weak passwords are refused', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const old = await a.as.mutation(api.recovery.createCode, {});
    const fresh = await a.as.mutation(api.recovery.createCode, {});
    expect((await t.mutation(api.recovery.resetPassword, { handle: 'abel', code: old, newPassword: 'a brand new passphrase' })).ok).toBe(false);
    const weak = await t.mutation(api.recovery.resetPassword, { handle: 'abel', code: fresh, newPassword: 'short' });
    expect(weak).toMatchObject({ ok: false, error: 'PASSWORD_TOO_SHORT' });
  });

  it('locks recovery after 5 wrong codes', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const code = await a.as.mutation(api.recovery.createCode, {});
    for (let i = 0; i < 5; i++) await t.mutation(api.recovery.resetPassword, { handle: 'abel', code: 'AAAA-AAAA-AAAA-AAAA-AAAA', newPassword: 'whatever passphrase' });
    const locked = await t.mutation(api.recovery.resetPassword, { handle: 'abel', code, newPassword: 'a brand new passphrase' });
    expect(locked).toMatchObject({ ok: false, error: expect.stringMatching(/Too many wrong codes/) });
  });

  it('gives the same answer for unknown handles and wrong codes', async () => {
    const t = backend();
    await account(t, 'abel');
    const unknown = await t.mutation(api.recovery.resetPassword, { handle: 'nobody', code: 'AAAA-AAAA-AAAA-AAAA-AAAA', newPassword: 'x' });
    const wrong = await t.mutation(api.recovery.resetPassword, { handle: 'abel', code: 'AAAA-AAAA-AAAA-AAAA-AAAA', newPassword: 'x' });
    expect(unknown).toEqual(wrong);
  });
});

describe('question images', () => {
  it('accepts images made in the app and refuses outside links', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const base = { question: 'Tea or coffee', category: 'Custom', options: ['Tea', 'Coffee'], allowBoth: false, allowNeither: false, heatLevel: 'Debate', audienceTags: [], visualAssetConcept: '' };
    await a.as.mutation(api.questions.push, { q: { ...base, id: 'CIMG1', customImageUrl: 'data:image/webp;base64,UklGRg==' } });
    await expect(a.as.mutation(api.questions.push, { q: { ...base, id: 'CIMG2', customImageUrl: 'https://tracker.example/pixel.png' } })).rejects.toThrow(/breaks the rules/);
  });

  it('validates optionImages per-side and combined image size limits', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const base = { question: 'Tea or coffee', category: 'Custom', options: ['Tea', 'Coffee'], allowBoth: false, allowNeither: false, heatLevel: 'Debate', audienceTags: [], visualAssetConcept: '' };
    const pngSide = 'data:image/png;base64,' + 'A'.repeat(100);
    const jpegSide = 'data:image/jpeg;base64,' + 'B'.repeat(100);

    await a.as.mutation(api.questions.push, {
      q: { ...base, id: 'COPT1', optionImages: [pngSide, null] },
    });
    const stored = await a.as.query(api.circle.questionsOf, { userId: a.id });
    expect(stored.find((x) => x.id === 'COPT1')?.optionImages).toEqual([pngSide, null]);

    // Rejects external URL in optionImages
    await expect(
      a.as.mutation(api.questions.push, { q: { ...base, id: 'CBADOPT1', optionImages: ['https://evil.example/a.png', null] } })
    ).rejects.toThrow(/breaks the rules/);

    // Rejects optionImages longer than options
    await expect(
      a.as.mutation(api.questions.push, { q: { ...base, id: 'CBADOPT2', optionImages: [pngSide, jpegSide, null] } })
    ).rejects.toThrow(/breaks the rules/);

    // Rejects single side image > 90_000 chars
    const tooBigSide = 'data:image/webp;base64,' + 'A'.repeat(90_000);
    await expect(
      a.as.mutation(api.questions.push, { q: { ...base, id: 'CBADOPT3', optionImages: [tooBigSide, null] } })
    ).rejects.toThrow(/breaks the rules/);

    // Rejects combined customImageUrl + optionImages > 300_000 chars even when each fits individually
    const bigCover = 'data:image/webp;base64,' + 'A'.repeat(200_000);
    const side60k = 'data:image/webp;base64,' + 'B'.repeat(60_000);
    await expect(
      a.as.mutation(api.questions.push, {
        q: { ...base, id: 'CBADOPT4', customImageUrl: bigCover, optionImages: [side60k, side60k] },
      })
    ).rejects.toThrow(/breaks the rules/);
  });
});

describe('custom stacks', () => {
  const baseQ = {
    question: 'Stack card',
    category: 'Custom',
    options: ['Left', 'Right'],
    allowBoth: false,
    allowNeither: false,
    heatLevel: 'Debate',
    audienceTags: [],
    visualAssetConcept: '',
  };

  it('validates, upserts with LWW, enforces ownership, lists mine, and removes cleanly', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');

    // Validation failures
    await expect(
      a.as.mutation(api.stacks.upsert, {
        stack: { id: 'BAD1', name: 'Valid Name', questionIds: ['Q001', 'Q002'], createdAt: 10, updatedAt: 10 },
      })
    ).rejects.toThrow(/breaks the rules/);
    await expect(
      a.as.mutation(api.stacks.upsert, {
        stack: { id: 'STCK1', name: 'A', questionIds: ['Q001', 'Q002'], createdAt: 10, updatedAt: 10 },
      })
    ).rejects.toThrow(/breaks the rules/);
    await expect(
      a.as.mutation(api.stacks.upsert, {
        stack: { id: 'STCK1', name: 'Too Short', questionIds: ['Q001', 'Q001'], createdAt: 10, updatedAt: 10 },
      })
    ).rejects.toThrow(/breaks the rules/);
    await expect(
      a.as.mutation(api.stacks.upsert, {
        stack: {
          id: 'STCK1',
          name: 'Too Many',
          questionIds: Array.from({ length: 16 }, (_, i) => `Q${String(i + 1).padStart(3, '0')}`),
          createdAt: 10,
          updatedAt: 10,
        },
      })
    ).rejects.toThrow(/breaks the rules/);

    // Insert
    await a.as.mutation(api.stacks.upsert, {
      stack: { id: 'STCK1', name: '  Late Night  ', questionIds: ['Q001', 'Q002'], createdAt: 100, updatedAt: 100 },
    });
    expect(await a.as.query(api.stacks.mine, {})).toEqual([
      { id: 'STCK1', name: 'Late Night', questionIds: ['Q001', 'Q002'], createdAt: 100, updatedAt: 100 },
    ]);

    // Stale LWW update ignored
    await a.as.mutation(api.stacks.upsert, {
      stack: { id: 'STCK1', name: 'Stale Name', questionIds: ['Q003', 'Q004'], createdAt: 100, updatedAt: 50 },
    });
    expect((await a.as.query(api.stacks.mine, {}))[0].name).toBe('Late Night');

    // Newer LWW update applied & version bumped
    const v1 = await a.as.query(api.circle.version, {});
    await a.as.mutation(api.stacks.upsert, {
      stack: { id: 'STCK1', name: 'Fresh Name', questionIds: ['Q001', 'Q003', 'Q004'], createdAt: 100, updatedAt: 200 },
    });
    expect(await a.as.query(api.circle.version, {})).not.toBe(v1);
    expect(await a.as.query(api.stacks.mine, {})).toEqual([
      { id: 'STCK1', name: 'Fresh Name', questionIds: ['Q001', 'Q003', 'Q004'], createdAt: 100, updatedAt: 200 },
    ]);

    // Ownership checks
    await expect(
      b.as.mutation(api.stacks.upsert, {
        stack: { id: 'STCK1', name: 'Hijack', questionIds: ['Q001', 'Q002'], createdAt: 100, updatedAt: 300 },
      })
    ).rejects.toThrow(/already uses/);
    await expect(b.as.mutation(api.stacks.remove, { id: 'STCK1' })).rejects.toThrow(/Only the creator/);
    await expect(a.as.mutation(api.stacks.remove, { id: 'BAD' })).rejects.toThrow(/Invalid stack id/);

    // Remove & idempotency
    const v2 = await a.as.query(api.circle.version, {});
    expect(await a.as.mutation(api.stacks.remove, { id: 'STCK1' })).toEqual({ removed: true });
    expect(await a.as.query(api.circle.version, {})).not.toBe(v2);
    expect(await a.as.query(api.stacks.mine, {})).toEqual([]);
    expect(await a.as.mutation(api.stacks.remove, { id: 'STCK1' })).toEqual({ removed: false });
  });

  it('cascades custom question removal onto customStacks (2->1 kept, 1->0 deleted)', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    await a.as.mutation(api.questions.push, { q: { ...baseQ, id: 'CCAS1', question: 'Card one?' } });
    await a.as.mutation(api.questions.push, { q: { ...baseQ, id: 'CCAS2', question: 'Card two?' } });

    await a.as.mutation(api.stacks.upsert, {
      stack: { id: 'SCAS1', name: 'Two Customs', questionIds: ['CCAS1', 'CCAS2'], createdAt: 100, updatedAt: 100 },
    });
    await a.as.mutation(api.stacks.upsert, {
      stack: { id: 'SCAS2', name: 'Mixed Stack', questionIds: ['CCAS1', 'Q001'], createdAt: 100, updatedAt: 100 },
    });

    // Remove CCAS1 -> both stacks shrink from 2 to 1 and remain kept
    await a.as.mutation(api.questions.remove, { id: 'CCAS1' });
    const afterFirst = await a.as.query(api.stacks.mine, {});
    expect(afterFirst.find((s) => s.id === 'SCAS1')?.questionIds).toEqual(['CCAS2']);
    expect(afterFirst.find((s) => s.id === 'SCAS2')?.questionIds).toEqual(['Q001']);

    // Remove CCAS2 -> SCAS1 goes 1->0 and is deleted; SCAS2 remains
    await a.as.mutation(api.questions.remove, { id: 'CCAS2' });
    const afterSecond = await a.as.query(api.stacks.mine, {});
    expect(afterSecond.map((s) => s.id)).toEqual(['SCAS2']);
    expect(afterSecond[0].questionIds).toEqual(['Q001']);
  });
});

describe('short links', () => {
  it('stores a challenge under a 7-character code and gives the same code for the same challenge', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    const payload = 'N4IgzgxgFgpgdgFwBYgFwgEoEMB2ATAGwE8QAaEAZwFcwYBhAOxpDIHJ0B3I';
    const code = await a.as.mutation(api.challenges.create, { payload });
    expect(code).toMatch(/^[A-Za-z0-9]{9}$/);
    expect(await a.as.mutation(api.challenges.create, { payload })).toBe(code);
    expect(await b.as.query(api.challenges.get, { code })).toBe(payload);
    expect(await b.as.query(api.challenges.get, { code: 'nope12345' })).toBeNull();
    expect(await t.query(api.challenges.get, { code })).toBe(payload); // works before sign-in finishes
    expect(await b.as.query(api.challenges.get, { code: '../etc' })).toBeNull();
  });

  it('needs an account and refuses junk', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    await expect(t.mutation(api.challenges.create, { payload: 'abc' })).rejects.toThrow(/Sign in/);
    await expect(a.as.mutation(api.challenges.create, { payload: '<script>' })).rejects.toThrow(/can not be shortened/);
    await expect(a.as.mutation(api.challenges.create, { payload: 'a'.repeat(20_001) })).rejects.toThrow(/can not be shortened/);
  });

  it('limits how many links one player makes in an hour', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    for (let i = 0; i < 60; i++) await a.as.mutation(api.challenges.create, { payload: `p${i}` });
    await expect(a.as.mutation(api.challenges.create, { payload: 'one-too-many' })).rejects.toThrow(/Too many links/);
  });
});

describe('profiles and sticker avatars', () => {
  it('saves valid avatar in finishSignUp and ignores empty or invalid avatar', async () => {
    const t = backend();

    const r1 = await t.mutation(api.auth.signUpWithUsernamePassword, { username: 'sticker_one', password: PASSWORD });
    if (r1.status !== 'complete') throw new Error('sign-up failed');
    const as1 = t.withIdentity(authTest.sessionIdentity(r1.tokens));
    await as1.mutation(api.users.finishSignUp, {
      displayName: 'Sticker One',
      color: '#D6F84A',
      avatar: 'thumbs:spark_1',
    });
    expect(await as1.query(api.users.me, {})).toMatchObject({
      handle: 'sticker_one',
      avatar: 'thumbs:spark_1',
    });

    const r2 = await t.mutation(api.auth.signUpWithUsernamePassword, { username: 'sticker_two', password: PASSWORD });
    if (r2.status !== 'complete') throw new Error('sign-up failed');
    const as2 = t.withIdentity(authTest.sessionIdentity(r2.tokens));
    await as2.mutation(api.users.finishSignUp, {
      displayName: 'Sticker Two',
      color: '#5CA8FF',
      avatar: 'bad_style:abc',
    });
    expect((await as2.query(api.users.me, {}))?.avatar).toBeUndefined();
  });

  it('validates updateProfile, resets avatar with null, and invalidates circle.version for self and accepted friends', async () => {
    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    const b = await account(t, 'bethel', 'Bethel');
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });

    await expect(a.as.mutation(api.users.updateProfile, { displayName: '   ' })).rejects.toThrow(/display name/);
    await expect(a.as.mutation(api.users.updateProfile, { color: 'red' })).rejects.toThrow(/valid color/);
    await expect(a.as.mutation(api.users.updateProfile, { avatar: 'unknown:abc' })).rejects.toThrow(/Invalid sticker/);

    const aVer1 = await a.as.query(api.circle.version, {});
    const bVer1 = await b.as.query(api.circle.version, {});

    const updated = await a.as.mutation(api.users.updateProfile, {
      displayName: '  Abel Prime  ',
      color: '#FF5A47',
      avatar: 'lorelei:night_owl',
    });
    expect(updated).toEqual({
      id: a.id,
      handle: 'abel',
      displayName: 'Abel Prime',
      color: '#FF5A47',
      avatar: 'lorelei:night_owl',
    });
    expect(await a.as.query(api.users.me, {})).toMatchObject({
      displayName: 'Abel Prime',
      color: '#FF5A47',
      avatar: 'lorelei:night_owl',
    });
    expect((await b.as.query(api.circle.snapshot, {})).friends[0].profile).toMatchObject({
      handle: 'abel',
      displayName: 'Abel Prime',
      color: '#FF5A47',
      avatar: 'lorelei:night_owl',
    });

    const aVer2 = await a.as.query(api.circle.version, {});
    const bVer2 = await b.as.query(api.circle.version, {});
    expect(aVer2).not.toBe(aVer1);
    expect(bVer2).not.toBe(bVer1);

    const cleared = await a.as.mutation(api.users.updateProfile, { avatar: null });
    expect(cleared.avatar).toBeUndefined();
    expect((await a.as.query(api.users.me, {}))?.avatar).toBeUndefined();
    expect((await b.as.query(api.circle.snapshot, {})).friends[0].profile.avatar).toBeUndefined();
    expect(await a.as.query(api.circle.version, {})).not.toBe(aVer2);
    expect(await b.as.query(api.circle.version, {})).not.toBe(bVer2);
  });
});

describe('friend suggestions', () => {
  it('discovers 2nd-degree mutuals, excludes direct/pending/declined/strangers, and counts shared questions privately', async () => {
    const t = backend();
    const a = await account(t, 'alice', 'Alice K');
    const b = await account(t, 'bob', 'Bob M');
    const d = await account(t, 'dina', 'Dina R');
    const c = await account(t, 'carol', 'Carol S');
    const e = await account(t, 'evan', 'Evan T');
    const pend = await account(t, 'pend', 'Pending P');
    const decl = await account(t, 'decl', 'Declined D');
    const stranger = await account(t, 'stranger', 'Stranger');

    // Empty when Alice has no accepted friends yet
    expect(await a.as.query(api.friends.suggestions, {})).toEqual([]);

    // Accepted: Alice <-> Bob, Alice <-> Dina
    await a.as.mutation(api.friends.request, { handle: 'bob' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    await a.as.mutation(api.friends.request, { handle: 'dina' });
    await d.as.mutation(api.friends.respond, { peerId: a.id, accept: true });

    // 2nd degree: Bob <-> Carol, Dina <-> Carol (2 mutuals), Bob <-> Evan (1 mutual)
    await b.as.mutation(api.friends.request, { handle: 'carol' });
    await c.as.mutation(api.friends.respond, { peerId: b.id, accept: true });
    await d.as.mutation(api.friends.request, { handle: 'carol' });
    await c.as.mutation(api.friends.respond, { peerId: d.id, accept: true });
    await b.as.mutation(api.friends.request, { handle: 'evan' });
    await e.as.mutation(api.friends.respond, { peerId: b.id, accept: true });

    // Excluded 2nd degree: Bob <-> Pending (Alice has pending request to Pending), Bob <-> Declined (Alice declined Declined within a week)
    await b.as.mutation(api.friends.request, { handle: 'pend' });
    await pend.as.mutation(api.friends.respond, { peerId: b.id, accept: true });
    await a.as.mutation(api.friends.request, { handle: 'pend' });

    await b.as.mutation(api.friends.request, { handle: 'decl' });
    await decl.as.mutation(api.friends.respond, { peerId: b.id, accept: true });
    await decl.as.mutation(api.friends.request, { handle: 'alice' });
    await a.as.mutation(api.friends.respond, { peerId: decl.id, accept: false });

    // Stranger has no connection to Alice's friends
    await stranger.as.mutation(api.stances.push, { rows: [pick('Q001', 'Yes', 10)], expectedUser: stranger.id });

    // Shared question count without leaking choices (including tombstoned pick ignored)
    await a.as.mutation(api.stances.push, {
      rows: [pick('Q001', 'A', 10), pick('Q002', 'B', 10), pick('Q003', null, 10)],
      expectedUser: a.id,
    });
    await c.as.mutation(api.stances.push, {
      rows: [pick('Q001', 'X', 10), pick('Q002', 'Y', 10), pick('Q003', 'Z', 10)],
      expectedUser: c.id,
    });
    await e.as.mutation(api.stances.push, { rows: [pick('Q001', 'X', 10)], expectedUser: e.id });
    await c.as.mutation(api.users.updateProfile, { avatar: 'pixel:carol_9' });

    const list = await a.as.query(api.friends.suggestions, {});
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({
      profile: {
        id: c.id,
        handle: 'carol',
        displayName: 'Carol S',
        color: '#5CA8FF',
        avatar: 'pixel:carol_9',
        createdAt: expect.any(Number),
      },
      mutualCount: 2,
      mutualNames: expect.arrayContaining(['Bob', 'Dina']),
      sharedQuestionsCount: 0, // a non-friend's answers stay private
    });
    expect(list[1]).toEqual({
      profile: {
        id: e.id,
        handle: 'evan',
        displayName: 'Evan T',
        color: '#5CA8FF',
        createdAt: expect.any(Number),
      },
      mutualCount: 1,
      mutualNames: ['Bob'],
      sharedQuestionsCount: 0,
    });
    expect(JSON.stringify(list)).not.toContain('"X"');
    expect(JSON.stringify(list)).not.toContain('"Y"');
  });

  it('searches by handle or display name, flags relationships, and excludes declined peers', async () => {
    const t = backend();
    const alice = await account(t, 'alice', 'Alice K');
    const sara = await account(t, 'sara_eth', 'Sara Tesfaye');
    const sam = await account(t, 'sammy', 'Samira H');
    const decl = await account(t, 'decl', 'Declined Sam');

    // Mutual setup: alice <-> sam -> mutual sara
    await alice.as.mutation(api.friends.request, { handle: 'sammy' });
    await sam.as.mutation(api.friends.respond, { peerId: alice.id, accept: true });
    await sam.as.mutation(api.friends.request, { handle: 'sara_eth' });
    await sara.as.mutation(api.friends.respond, { peerId: sam.id, accept: true });

    // Declined peer within 7 days must not surface
    await decl.as.mutation(api.friends.request, { handle: 'alice' });
    await alice.as.mutation(api.friends.respond, { peerId: decl.id, accept: false });

    expect(await alice.as.query(api.friends.searchUsers, { query: 's' })).toEqual([]);

    const byName = await alice.as.query(api.friends.searchUsers, { query: 'Sara' });
    expect(byName).toHaveLength(1);
    expect(byName[0]).toMatchObject({
      profile: { handle: 'sara_eth', displayName: 'Sara Tesfaye' },
      relationship: 'none',
      mutualCount: 1,
      mutualNames: ['Samira'],
    });

    const byPrefix = await alice.as.query(api.friends.searchUsers, { query: '@sam' });
    expect(byPrefix.map((r) => [r.profile.handle, r.relationship])).toEqual([['sammy', 'accepted']]);
  });

  it('never suggests someone u removed', async () => {
    const t = backend();
    const a = await account(t, 'alice');
    const b = await account(t, 'bob');
    const c = await account(t, 'carol');
    await a.as.mutation(api.friends.request, { handle: 'bob' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    await b.as.mutation(api.friends.request, { handle: 'carol' });
    await c.as.mutation(api.friends.respond, { peerId: b.id, accept: true });
    await a.as.mutation(api.friends.request, { handle: 'carol' });
    await c.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    await a.as.mutation(api.friends.remove, { peerId: c.id });
    expect((await a.as.query(api.friends.suggestions, {})).map((x) => x.profile.handle)).not.toContain('carol');
  });
});

describe('telegram webhook', () => {
  it('refuses updates when no secret is configured, and wrong secrets', async () => {
    const t = backend();
    const saved = process.env.TELEGRAM_WEBHOOK_SECRET;
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    const none = await t.fetch('/telegram-webhook', { method: 'POST', body: JSON.stringify({ update_id: 1 }) });
    expect(none.status).toBe(503);
    process.env.TELEGRAM_WEBHOOK_SECRET = 'right-secret';
    const wrong = await t.fetch('/telegram-webhook', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'nope' }, body: '{}' });
    expect(wrong.status).toBe(401);
    if (saved === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = saved;
  });
});

describe('telegram bot announcements and friend notifications', () => {
  const originalFetch = globalThis.fetch;
  const originalBotToken = process.env.TELEGRAM_BOT_TOKEN;
  const originalOwnerId = process.env.OWNER_TELEGRAM_ID;

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    if (originalBotToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = originalBotToken;
    if (originalOwnerId === undefined) delete process.env.OWNER_TELEGRAM_ID;
    else process.env.OWNER_TELEGRAM_ID = originalOwnerId;
  });

  it('sends announcements idempotently via botDeliveries and supports dryRun and /whatsnew and /announce', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    process.env.OWNER_TELEGRAM_ID = '9001';

    const t = backend();
    const linked = await account(t, 'linked_u', 'Linked');
    const muted = await account(t, 'muted_u', 'Muted');
    const webOnly = await account(t, 'web_u', 'WebOnly');

    await t.run(async (ctx) => {
      await ctx.db.patch(linked.id as Id<'users'>, { telegramId: '1111' });
      await ctx.db.patch(muted.id as Id<'users'>, { telegramId: '2222', botDigestOptOut: true });
    });
    expect(webOnly.id).toBeTruthy();

    const fetchCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      fetchCalls.push({ url: String(input), body: parsed });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    // Dry run returns only linked & unmuted handle with zero fetches
    const dry = await t.action(internal.bot.sendStacksLaunchAnnouncement, { dryRun: true });
    expect(dry).toEqual({
      campaign: 'stacks_v2_2026_11',
      totalRemaining: 1,
      sent: 0,
      failed: 0,
      dryRun: true,
      handles: ['linked_u'],
    });
    expect(fetchCalls).toHaveLength(0);

    // First real run sends once to linked_u and records delivery
    const first = await t.action(internal.bot.sendStacksLaunchAnnouncement, { dryRun: false });
    expect(first).toEqual({
      campaign: 'stacks_v2_2026_11',
      totalRemaining: 1,
      sent: 1,
      failed: 0,
      dryRun: false,
      handles: ['linked_u'],
    });
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toContain('/sendMessage');
    expect(fetchCalls[0].body.chat_id).toBe('1111');
    expect(fetchCalls[0].body.parse_mode).toBe('HTML');
    expect(fetchCalls[0].body.reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: 'Build a stack', web_app: { url: 'https://where-u-stand.vercel.app/create/stack' } },
          { text: 'Pick ur sticker', web_app: { url: 'https://where-u-stand.vercel.app/me#sticker' } },
        ],
      ],
    });

    const deliveries = await t.run((ctx) =>
      ctx.db
        .query('botDeliveries')
        .withIndex('by_campaign', (q) => q.eq('campaign', 'stacks_v2_2026_11'))
        .collect(),
    );
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toMatchObject({ telegramId: '1111', ok: true });

    // Second run is idempotent: 0 remaining, 0 extra fetches
    const second = await t.action(internal.bot.sendStacksLaunchAnnouncement, { dryRun: false });
    expect(second).toEqual({
      campaign: 'stacks_v2_2026_11',
      totalRemaining: 0,
      sent: 0,
      failed: 0,
      dryRun: false,
      handles: [],
    });
    expect(fetchCalls).toHaveLength(1);

    // Failed delivery is logged with ok: false and retried on the next run
    await t.run(async (ctx) => {
      await ctx.db.patch(muted.id as Id<'users'>, { botDigestOptOut: false });
    });
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      fetchCalls.push({ url: String(input), body: parsed });
      return new Response('rate limited', { status: 429 });
    }) as typeof fetch;

    const failedCustom = await t.action(internal.bot.announceFeature, {
      campaign: 'retry_test',
      title: 'Test Drop',
      body: 'Check this out',
      primaryLabel: 'Open',
      primaryPath: '/play/quick-15',
    });
    expect(failedCustom).toMatchObject({ totalRemaining: 2, sent: 0, failed: 2 });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      fetchCalls.push({ url: String(input), body: parsed });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;
    const retryCustom = await t.action(internal.bot.announceFeature, {
      campaign: 'retry_test',
      title: 'Test Drop',
      body: 'Check this out',
    });
    expect(retryCustom).toMatchObject({ totalRemaining: 2, sent: 2, failed: 0 });

    // /whatsnew and owner-only /announce commands
    await t.action(internal.bot.handleTelegramUpdate, {
      update: { message: { text: '/whatsnew', chat: { id: 1111 }, from: { id: 1111 } } },
    });
    await t.action(internal.bot.handleTelegramUpdate, {
      update: { message: { text: '/announce stacks', chat: { id: 1111 }, from: { id: 1111 } } },
    });
    await t.action(internal.bot.handleTelegramUpdate, {
      update: { message: { text: '/announce dryrun stacks', chat: { id: 9001 }, from: { id: 9001 } } },
    });
    const lastBodies = fetchCalls.slice(-3).map((c) => String(c.body.text));
    expect(lastBodies[0]).toContain('New in Stance: Stacks + Sticker Faces');
    expect(lastBodies[1]).toContain('owner-only');
    expect(lastBodies[2]).toContain('Dry run (stacks_v2_2026_11): 1 remaining');
    expect(lastBodies[2]).toContain('@muted_u');
  });

  it('schedules Telegram notifications on friend request/accept and suppresses them on silent cooldown decline', async () => {
    vi.useFakeTimers();
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';

    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    const b = await account(t, 'bethel', 'Bethel');
    await t.run(async (ctx) => {
      await ctx.db.patch(a.id as Id<'users'>, { telegramId: '3001' });
      await ctx.db.patch(b.id as Id<'users'>, { telegramId: '3002' });
    });

    const sent: Array<{ chat_id: string; text: string; reply_markup?: unknown }> = [];
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as { chat_id: string; text: string; reply_markup?: unknown };
      sent.push(parsed);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    // 1. New request notifies Bethel with Accept / Decline right in the chat
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent).toHaveLength(1);
    expect(sent[0].chat_id).toBe('3002');
    expect(sent[0].reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: 'Accept', callback_data: `fr:a:${a.id}` },
          { text: 'Decline', callback_data: `fr:d:${a.id}` },
        ],
        [{ text: 'Open requests', web_app: { url: 'https://where-u-stand.vercel.app/friends?tab=requests' } }],
      ],
    });

    // 2. Decline does NOT notify Abel, and silent retry within a week does NOT notify Bethel
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: false });
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent).toHaveLength(1);

    // 3. Bethel requesting Abel back notifies Abel, and accepting notifies Bethel
    await b.as.mutation(api.friends.request, { handle: 'abel' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent).toHaveLength(2);
    expect(sent[1].chat_id).toBe('3001');

    await a.as.mutation(api.friends.respond, { peerId: b.id, accept: true });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent).toHaveLength(3);
    expect(sent[2].chat_id).toBe('3002');
    expect(sent[2].reply_markup).toEqual({
      inline_keyboard: [[{ text: 'Compare picks', web_app: { url: 'https://where-u-stand.vercel.app/friends/abel' } }]],
    });
  });

  it('falls back to callback-only buttons if Telegram rejects web_app button with 400 and still records prompt', async () => {
    vi.useFakeTimers();
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    const b = await account(t, 'bethel', 'Bethel');
    await t.run(async (ctx) => {
      await ctx.db.patch(b.id as Id<'users'>, { telegramId: '3009' });
    });

    const attempts: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
      attempts.push(parsed);
      const markup = JSON.stringify(parsed.reply_markup ?? {});
      if (markup.includes('web_app')) {
        return new Response(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: BUTTON_TYPE_INVALID' }), { status: 400 });
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 501 } }), { status: 200 });
    }) as typeof fetch;

    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(attempts).toHaveLength(2);
    expect(attempts[1].chat_id).toBe('3009');
    expect(attempts[1].reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: 'Accept', callback_data: `fr:a:${a.id}` },
          { text: 'Decline', callback_data: `fr:d:${a.id}` },
        ],
      ],
    });
    expect(errSpy).toHaveBeenCalled();

    const row = await t.run(async (ctx) => ctx.db.query('friendships').first());
    expect(row?.botPrompts).toEqual([{ chatId: '3009', messageId: 501 }]);
  });

  it('auto-marks current release on new signup and lets existing users dismiss via markReleaseSeen', async () => {
    const t = backend();
    const fresh = await account(t, 'fresh_u', 'Fresh');
    const meFresh = await fresh.as.query(api.users.me, {});
    expect(meFresh?.seenRelease).toBe('stacks_v2_2026_11');

    // Simulate a legacy existing user before seenRelease existed.
    await t.run(async (ctx) => {
      await ctx.db.patch(fresh.id as Id<'users'>, { seenRelease: undefined });
    });
    expect((await fresh.as.query(api.users.me, {}))?.seenRelease).toBeUndefined();

    await expect(fresh.as.mutation(api.users.markReleaseSeen, { releaseId: 'bad id!' })).rejects.toThrow(/BAD_RELEASE/);
    await fresh.as.mutation(api.users.markReleaseSeen, { releaseId: 'stacks_v2_2026_11' });
    expect((await fresh.as.query(api.users.me, {}))?.seenRelease).toBe('stacks_v2_2026_11');
  });
});


describe('one account on web and Telegram, and the bot', () => {
  const originalFetch = globalThis.fetch;
  type Sent = { method: string; body: Record<string, unknown> };
  let sent: Sent[] = [];

  function mockTelegram() {
    sent = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = String(input).split('/').pop() ?? '';
      sent.push({ method, body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {} });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;
  }

  async function botUpdate(t: T, update: unknown) {
    const res = await t.fetch('/telegram-webhook', {
      method: 'POST',
      headers: { 'X-Telegram-Bot-Api-Secret-Token': 'hook-secret' },
      body: JSON.stringify(update),
    });
    expect(res.status).toBe(200);
  }
  const message = (from: string, text: string) => ({ message: { text, chat: { id: from }, from: { id: from } } });
  const lastText = () => String([...sent].reverse().find((s) => s.method === 'sendMessage')?.body.text ?? '');

  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    process.env.TELEGRAM_WEBHOOK_SECRET = 'hook-secret';
    mockTelegram();
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
  });

  it('links a web account to Telegram through the bot, once, and refuses a second Telegram', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const res = await a.as.mutation(api.link.createConnectCode, {});
    if (res.status !== 'ok') throw new Error('no code');
    await botUpdate(t, message('5001', `/start c_${res.code}`));
    expect(lastText()).toMatch(/Linked .*@abel/);
    expect((await a.as.query(api.users.me, {}))?.telegramLinked).toBe(true);
    expect(await a.as.mutation(api.link.createConnectCode, {})).toEqual({ status: 'linked' });

    // A used or made-up code does nothing.
    await botUpdate(t, message('5002', `/start c_${res.code}`));
    expect(lastText()).toMatch(/expired/);

    // A Telegram already linked to someone else is refused.
    const b = await account(t, 'bethel');
    const rb = await b.as.mutation(api.link.createConnectCode, {});
    if (rb.status !== 'ok') throw new Error('no code');
    await botUpdate(t, message('5001', `/start c_${rb.code}`));
    expect(lastText()).toMatch(/already linked to @abel/);
    expect((await b.as.query(api.users.me, {}))?.telegramLinked).toBe(false);
  });

  it('signs in on the web with a one-time link, and never twice', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    const token = await a.as.mutation(api.link.createWebLogin, {});
    const first = await t.mutation(api.link.redeemWebLogin, { token });
    expect(first.status).toBe('signedIn');
    if (first.status !== 'signedIn') return;
    const viaLink = t.withIdentity(authTest.sessionIdentity(first.tokens));
    expect((await viaLink.query(api.users.me, {}))?.handle).toBe('abel');
    expect((await t.mutation(api.link.redeemWebLogin, { token })).status).toBe('invalid');
    expect((await t.mutation(api.link.redeemWebLogin, { token: 'nope' })).status).toBe('invalid');
  });

  it('/web gives a sign-in link only to a linked Telegram', async () => {
    const t = backend();
    const a = await account(t, 'abel');
    await botUpdate(t, message('6001', '/web'));
    expect(lastText()).toMatch(/Open Stance first/);
    const c = await a.as.mutation(api.link.createConnectCode, {});
    if (c.status !== 'ok') throw new Error('no code');
    await botUpdate(t, message('6001', `/start c_${c.code}`));
    await botUpdate(t, message('6001', '/web'));
    const link = /\/l\/([0-9a-f]{64})/.exec(lastText())?.[1];
    expect(link).toBeTruthy();
    expect((await t.mutation(api.link.redeemWebLogin, { token: link! })).status).toBe('signedIn');
  });

  it('accepts a friend from the Accept button in the chat, and /add sends requests', async () => {
    vi.useFakeTimers();
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    await t.run(async (ctx) => {
      await ctx.db.patch(b.id as Id<'users'>, { telegramId: '7002' });
      await ctx.db.patch(a.id as Id<'users'>, { telegramId: '7001' });
    });
    await botUpdate(t, message('7001', '/add @Bethel'));
    expect(lastText()).toBe('Request sent to @bethel.');
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const ping = sent.find((s) => s.method === 'sendMessage' && s.body.chat_id === '7002');
    expect(ping).toBeTruthy();

    await botUpdate(t, { callback_query: { id: 'cb1', data: `fr:a:${a.id}`, from: { id: '7002' }, message: { chat: { id: '7002' }, message_id: 9 } } });
    expect(sent.some((s) => s.method === 'answerCallbackQuery' && String(s.body.text).startsWith('Friends now'))).toBe(true);
    expect((await a.as.query(api.circle.snapshot, {})).friends[0]?.status).toBe('accepted');

    // Someone else's button can't act for them: a stranger's tap only finds their own (no) request.
    await botUpdate(t, { callback_query: { id: 'cb2', data: `fr:a:${b.id}`, from: { id: '9999' } } });
    expect(sent.at(-1)?.body.text).toMatch(/Open Stance first/);
    vi.useRealTimers();
  });

  it('respects notification settings from the app and from /settings', async () => {
    vi.useFakeTimers();
    const t = backend();
    const a = await account(t, 'abel');
    const b = await account(t, 'bethel');
    await t.run(async (ctx) => {
      await ctx.db.patch(b.id as Id<'users'>, { telegramId: '8002' });
    });
    await b.as.mutation(api.link.setNotify, { kind: 'requests', on: false });
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent.filter((s) => s.body.chat_id === '8002')).toHaveLength(0);

    await botUpdate(t, { callback_query: { id: 'cb', data: 'ns:requests:1', from: { id: '8002' }, message: { chat: { id: '8002' }, message_id: 3 } } });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: false });
    await a.as.mutation(api.friends.remove, { peerId: b.id });
    const c = await account(t, 'caleb');
    await c.as.mutation(api.friends.request, { handle: 'bethel' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent.some((s) => s.method === 'sendMessage' && s.body.chat_id === '8002')).toBe(true);
    vi.useRealTimers();
  });

  it('sends clean HTML owner reports and player stats without dot-separated AI slop', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    process.env.OWNER_TELEGRAM_ID = '9001';

    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    const b = await account(t, 'bethel', 'Bethel');
    await t.run(async (ctx) => {
      await ctx.db.patch(a.id as Id<'users'>, { telegramId: '9001', lastSurface: 'tma' });
      await ctx.db.patch(b.id as Id<'users'>, { telegramId: '9002', lastSurface: 'pwa' });
    });
    await a.as.mutation(api.stances.push, { rows: [pick('Q001', 'Team Iron Man', Date.now())], expectedUser: a.id });
    await b.as.mutation(api.stances.push, { rows: [pick('Q001', 'Team Iron Man', Date.now())], expectedUser: b.id });
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });

    const calls: Array<{ url: string; text: string; parseMode?: string; hasPhoto?: boolean }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/render-stats')) {
        return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200 });
      }
      if (init?.body instanceof FormData) {
        calls.push({
          url,
          text: String(init.body.get('caption') ?? ''),
          parseMode: init.body.get('parse_mode') ? String(init.body.get('parse_mode')) : undefined,
          hasPhoto: init.body.has('photo'),
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push({
        url,
        text: String(body.text ?? ''),
        parseMode: typeof body.parse_mode === 'string' ? body.parse_mode : undefined,
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    await t.action(internal.bot.handleTelegramUpdate, {
      update: { message: { text: '/report', chat: { id: 9001 }, from: { id: 9001 } } },
    });
    const reportCall = calls.find((c) => c.url.includes('/sendPhoto'));
    expect(reportCall).toBeTruthy();
    expect(reportCall?.parseMode).toBe('HTML');
    expect(reportCall?.text).toContain('<b>Stance right now</b>');
    expect(reportCall?.text).toContain('accounts');
    expect(reportCall?.text).toContain('Telegram 1, PWA 1, Web 0');
    expect(reportCall?.text).not.toContain('·');
    expect(reportCall?.text).not.toMatch(/DAILY PULSE|ON-DEMAND REPORT|USAGE & ENGAGEMENT/);

    calls.length = 0;
    await t.action(internal.bot.handleTelegramUpdate, {
      update: { message: { text: '/stats', chat: { id: 9001 }, from: { id: 9001 } } },
    });
    const statsCall = calls.find((c) => c.url.includes('/sendPhoto'));
    expect(statsCall?.parseMode).toBe('HTML');
    expect(statsCall?.text).toContain('<b>@abel</b> (1 pick). Top match: <b>@bethel</b> (100%).');
    expect(statsCall?.text).not.toContain('·');
  });

  it('updates or hides Telegram request messages when responded to or cancelled from the app', async () => {
    vi.useFakeTimers();
    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    const b = await account(t, 'bethel', 'Bethel');
    const c = await account(t, 'caleb', 'Caleb');
    await t.run(async (ctx) => {
      await ctx.db.patch(a.id as Id<'users'>, { telegramId: '9101' });
      await ctx.db.patch(b.id as Id<'users'>, { telegramId: '9102' });
      await ctx.db.patch(c.id as Id<'users'>, { telegramId: '9103' });
    });

    let nextMsgId = 40;
    let failDelete = false;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = String(input).split('/').pop() ?? '';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      sent.push({ method, body });
      if (method === 'sendMessage') {
        nextMsgId += 1;
        return new Response(JSON.stringify({ ok: true, result: { message_id: nextMsgId } }), { status: 200 });
      }
      if (method === 'deleteMessage' && failDelete) {
        return new Response(JSON.stringify({ ok: false }), { status: 400 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    // 1. Friend request sends msg 41, and /requests sends msg 42 — both tracked and updated on app accept
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await botUpdate(t, message('9102', '/requests'));

    sent.length = 0;
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const edits = sent.filter((s) => s.method === 'editMessageText' && s.body.chat_id === '9102');
    expect(edits.map((e) => e.body.message_id).sort()).toEqual([41, 42]);
    for (const edit of edits) {
      expect(String(edit.body.text)).toContain('is ur friend now.');
      expect(edit.body.reply_markup).toEqual({
        inline_keyboard: [[{ text: 'Compare picks', web_app: { url: 'https://where-u-stand.vercel.app/friends/abel' } }]],
      });
    }

    // 2. Tapping a pre-existing stale button after already accepted in app heals that message cleanly
    sent.length = 0;
    await botUpdate(t, { callback_query: { id: 'cb_old', data: `fr:a:${a.id}`, from: { id: '9102' }, message: { chat: { id: '9102' }, message_id: 9 } } });
    expect(sent.some((s) => s.method === 'answerCallbackQuery' && s.body.text === 'Already friends ✅')).toBe(true);
    const healed = sent.find((s) => s.method === 'editMessageText' && s.body.message_id === 9);
    expect(healed).toBeTruthy();
    expect(healed?.body.reply_markup).toEqual({
      inline_keyboard: [[{ text: 'Compare picks', web_app: { url: 'https://where-u-stand.vercel.app/friends/abel' } }]],
    });

    // 3. Declining in the app deletes the Telegram prompt (and falls back to editMessageText if delete fails)
    sent.length = 0;
    await c.as.mutation(api.friends.request, { handle: 'bethel' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const cPromptId = sent.find((s) => s.method === 'sendMessage' && s.body.chat_id === '9102')?.body.text;
    expect(cPromptId).toContain('@caleb');

    sent.length = 0;
    await b.as.mutation(api.friends.respond, { peerId: c.id, accept: false });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent.some((s) => s.method === 'deleteMessage' && s.body.chat_id === '9102')).toBe(true);

    // 4. Sender cancelling via remove triggers deleteMessage with editMessageText fallback if >48h
    failDelete = true;
    await b.as.mutation(api.friends.request, { handle: 'caleb' });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    sent.length = 0;
    await b.as.mutation(api.friends.remove, { peerId: c.id });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent.some((s) => s.method === 'deleteMessage' && s.body.chat_id === '9103')).toBe(true);
    const cancelFallback = sent.find((s) => s.method === 'editMessageText' && s.body.chat_id === '9103');
    expect(cancelFallback?.body.text).toBe('Request cancelled.');
    expect(cancelFallback?.body.reply_markup).toEqual({ inline_keyboard: [] });

    vi.useRealTimers();
  });

  it('supports /friends management, /share, /start menu buttons, and inline queries in the bot', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
    process.env.TELEGRAM_BOT_USERNAME = 'stance_test_bot';

    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    const b = await account(t, 'bethel', 'Bethel');
    const c = await account(t, 'caleb', 'Caleb');
    await t.run(async (ctx) => {
      await ctx.db.patch(a.id as Id<'users'>, { telegramId: '9201' });
      await ctx.db.patch(b.id as Id<'users'>, { telegramId: '9202' });
      await ctx.db.patch(c.id as Id<'users'>, { telegramId: '9203' });
    });

    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    await a.as.mutation(api.friends.request, { handle: 'caleb' });

    const sent: Array<{ method: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = String(input).split('/').pop() ?? '';
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      sent.push({ method, body });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 77 } }), { status: 200 });
    }) as typeof fetch;

    // 1. /start sends hero image with Play Stance + Options side-by-side and colored top-6 grid
    await botUpdate(t, message('9201', '/start'));
    const startMsg = sent.find((s) => s.method === 'sendPhoto');
    expect(startMsg?.body.photo).toBe('https://where-u-stand.vercel.app/og-card.png');
    expect(startMsg?.body.reply_markup).toEqual({
      inline_keyboard: [
        [
          { text: 'Play Stance', web_app: { url: 'https://where-u-stand.vercel.app' }, style: 'primary' },
          { text: '☰ Options', callback_data: 'menu:home', style: 'success' },
        ],
        [
          { text: '👥 Friends', callback_data: 'fm:home', style: 'primary' },
          { text: '📩 Requests', callback_data: 'fm:req', style: 'primary' },
        ],
        [
          { text: '↗️ Share App', callback_data: 'sh:menu', style: 'success' },
          { text: '🃏 Match Card', callback_data: 'fm:stats' },
        ],
        [
          { text: '🎯 Who Guessed', callback_data: 'gm:list' },
          { text: '🔔 Pings', callback_data: 'ns:menu' },
        ],
      ],
    });
    expect(sent.some((s) => s.method === 'setChatMenuButton')).toBe(true);

    // 2. /share works for both unlinked and linked users with promo video + group drop button
    sent.length = 0;
    await botUpdate(t, message('9999', '/share'));
    const unlinkedShare = sent.find((s) => s.method === 'sendVideo');
    expect(unlinkedShare?.body.video).toBe('https://where-u-stand.vercel.app/promo-v3.mp4');
    expect(String(unlinkedShare?.body.caption)).toContain('https://t.me/stance_test_bot?startapp');
    expect(JSON.stringify(unlinkedShare?.body.reply_markup)).toContain('switch_inline_query_chosen_chat');
    expect(JSON.stringify(unlinkedShare?.body.reply_markup)).not.toContain('/i/');

    sent.length = 0;
    await botUpdate(t, message('9201', '/share'));
    const linkedShare = sent.find((s) => s.method === 'sendVideo');
    expect(String(linkedShare?.body.caption)).toContain('https://t.me/stance_test_bot?startapp=i_abel');
    expect(String(linkedShare?.body.caption)).toContain('https://where-u-stand.vercel.app/i/abel');
    expect(JSON.stringify(linkedShare?.body.reply_markup)).toContain('Share ur invite link');
    expect(JSON.stringify(linkedShare?.body.reply_markup)).toContain(encodeURIComponent('https://t.me/stance_test_bot?startapp=i_abel'));

    // 3. /friends lists accepted friends + pending sent, and fm:list -> fm:rm removes a friend
    sent.length = 0;
    await botUpdate(t, message('9201', '/friends'));
    const friendsMsg = sent.find((s) => s.method === 'sendMessage');
    expect(String(friendsMsg?.body.text)).toContain('<b>Ur friends (1)</b>');
    expect(String(friendsMsg?.body.text)).toContain('@bethel');
    expect(String(friendsMsg?.body.text)).toContain('Pending sent (1): @caleb');

    sent.length = 0;
    await botUpdate(t, { callback_query: { id: 'cb_list', data: 'fm:list', from: { id: '9201' }, message: { chat: { id: '9201' }, message_id: 77 } } });
    const listEdit = sent.find((s) => s.method === 'editMessageText');
    expect(JSON.stringify(listEdit?.body.reply_markup)).toContain(`fm:rm:${b.id}`);
    expect(JSON.stringify(listEdit?.body.reply_markup)).toContain(`fm:rm:${c.id}`);

    sent.length = 0;
    await botUpdate(t, { callback_query: { id: 'cb_rm', data: `fm:rm:${b.id}`, from: { id: '9201' }, message: { chat: { id: '9201' }, message_id: 77 } } });
    expect(sent.some((s) => s.method === 'answerCallbackQuery' && s.body.text === 'Removed')).toBe(true);

    const overviewAfter = await t.query(internal.friends.overviewForUser, { userId: a.id as Id<'users'> });
    expect(overviewAfter.totalFriends).toBe(0);
    expect(overviewAfter.outgoing).toHaveLength(1);

    // 4. inline_query returns promo video, Share Stance, and personal invite card
    sent.length = 0;
    await botUpdate(t, { inline_query: { id: 'iq_1', from: { id: '9201' }, query: '' } });
    const iqCall = sent.find((s) => s.method === 'answerInlineQuery');
    expect(iqCall).toBeTruthy();
    const results = iqCall?.body.results as Array<{ id: string; title: string }>;
    expect(results.map((r) => r.id)).toEqual(['share_promo_video', 'share_stance', 'share_invite']);
    expect(results[2].title).toBe('Invite as @abel');

    delete process.env.TELEGRAM_BOT_USERNAME;
  });

  it('auto-discovers bot username via getMe when TELEGRAM_BOT_USERNAME is unset', async () => {
    delete process.env.TELEGRAM_BOT_USERNAME;
    process.env.TELEGRAM_BOT_TOKEN = 'test-getme-token';

    const t = backend();
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/getMe')) {
        return new Response(JSON.stringify({ ok: true, result: { username: 'auto_stance_bot' } }), { status: 200 });
      }
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      sent.push({ url, body });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 88 } }), { status: 200 });
    }) as typeof fetch;

    await botUpdate(t, message('9998', '/share'));
    const shareMsg = sent.find((s) => s.url.endsWith('/sendVideo'));
    expect(String(shareMsg?.body.caption)).toContain('https://t.me/auto_stance_bot?startapp');
  });

  it('deletes an account, wipes user-owned data, and frees the handle', async () => {
    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    const b = await account(t, 'bethel', 'Bethel');

    await a.as.mutation(api.stances.push, {
      expectedUser: a.id,
      rows: [{ questionId: 'q1', choice: 'A', deleted: false, at: Date.now() }],
    });
    await a.as.mutation(api.friends.request, { handle: 'bethel' });
    await b.as.mutation(api.friends.respond, { peerId: a.id, accept: true });
    await a.as.mutation(api.challenges.create, { payload: 'p1' });

    await t.run(async (ctx) => {
      await ctx.db.patch(a.id as Id<'users'>, { telegramId: '9501' });
    });

    expect(await t.query(api.users.handleAvailable, { handle: 'abel' })).toBe(false);

    const res = await a.as.mutation(api.users.deleteAccount, {});
    expect(res).toEqual({ ok: true });

    expect(await t.query(api.users.handleAvailable, { handle: 'abel' })).toBe(true);
    const remaining = await t.run(async (ctx) => {
      const user = await ctx.db.get(a.id as Id<'users'>);
      const stances = await ctx.db.query('stances').withIndex('by_user', (q) => q.eq('userId', a.id as Id<'users'>)).collect();
      const friendships = await ctx.db.query('friendships').withIndex('by_a', (q) => q.eq('a', a.id as Id<'users'>)).collect();
      const challenges = await ctx.db.query('challenges').withIndex('by_creator', (q) => q.eq('creatorId', a.id as Id<'users'>)).collect();
      return { user, stances, friendships, challenges };
    });
    expect(remaining.user).toBeNull();
    expect(remaining.stances).toHaveLength(0);
    expect(remaining.friendships).toHaveLength(0);
    expect(remaining.challenges).toHaveLength(0);
  });

  it('selects daily digest when friends were active in 24h and weekly fallback when inactive', async () => {
    const t = backend();
    const activeUser = await account(t, 'active_u', 'Active');
    const activeFriend = await account(t, 'active_f', 'ActiveFriend');
    const quietUser = await account(t, 'quiet_u', 'Quiet');
    const quietFriend = await account(t, 'quiet_f', 'QuietFriend');

    await activeUser.as.mutation(api.friends.request, { handle: 'active_f' });
    await activeFriend.as.mutation(api.friends.respond, { peerId: activeUser.id, accept: true });
    await quietUser.as.mutation(api.friends.request, { handle: 'quiet_f' });
    await quietFriend.as.mutation(api.friends.respond, { peerId: quietUser.id, accept: true });

    const now = Date.now();
    await t.run(async (ctx) => {
      // activeUser got a digest 2 days ago, but their friend was active 1 hour ago -> daily
      await ctx.db.patch(activeUser.id as Id<'users'>, { telegramId: '7101', lastDigestSentAt: now - 2 * 24 * 60 * 60 * 1000 });
      await ctx.db.patch(activeFriend.id as Id<'users'>, { telegramId: '7102', lastActiveAt: now - 60 * 60 * 1000 });

      // quietUser got a digest 2 days ago, and their friend was inactive (10 days ago) -> skipped until 6d
      await ctx.db.patch(quietUser.id as Id<'users'>, { telegramId: '7103', lastDigestSentAt: now - 2 * 24 * 60 * 60 * 1000 });
      await ctx.db.patch(quietFriend.id as Id<'users'>, { telegramId: '7104', lastActiveAt: now - 10 * 24 * 60 * 60 * 1000 });
    });

    const first = await t.query(internal.bot.listDailyDigestCandidates, {});
    expect(first.find((c) => c.handle === 'active_u')?.reason).toBe('daily');
    expect(first.find((c) => c.handle === 'quiet_u')).toBeUndefined();

    // Once quietUser's lastDigestSentAt is >6 days old, they get the weekly fallback
    await t.run(async (ctx) => {
      await ctx.db.patch(quietUser.id as Id<'users'>, { lastDigestSentAt: now - 7 * 24 * 60 * 60 * 1000 });
    });
    const second = await t.query(internal.bot.listDailyDigestCandidates, {});
    expect(second.find((c) => c.handle === 'quiet_u')?.reason).toBe('weekly');
  });

  it('broadcasts new bot menu + stats once per Telegram user idempotently', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-broadcast-token';
    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    await t.run(async (ctx) => {
      await ctx.db.patch(a.id as Id<'users'>, { telegramId: '8801' });
    });

    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url.split('/').pop() ?? '');
      if (url.endsWith('/getWebhookInfo')) {
        return new Response(JSON.stringify({ ok: true, result: { url: 'https://example.com/hook', allowed_updates: ['message'] } }), { status: 200 });
      }
      if (url.endsWith('/api/render-stats')) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 99 } }), { status: 200 });
    }) as typeof fetch;

    const first = await t.action(internal.bot.sendBotMenuAndStatsBroadcast, {});
    expect(first).toMatchObject({ totalRemaining: 1, sent: 1, failed: 0 });
    expect(calls).toContain('setWebhook');
    expect(calls).toContain('sendPhoto');

    const second = await t.action(internal.bot.sendBotMenuAndStatsBroadcast, {});
    expect(second).toMatchObject({ totalRemaining: 0, sent: 0, failed: 0 });
  });

  it('broadcasts share promo video once per Telegram user idempotently', async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-promo-broadcast-token';
    const t = backend();
    const a = await account(t, 'abel', 'Abel');
    await t.run(async (ctx) => {
      await ctx.db.patch(a.id as Id<'users'>, { telegramId: '8802' });
    });

    const sentVideos: Array<Record<string, unknown>> = [];
    const deletedMessages: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/getMe')) {
        return new Response(JSON.stringify({ ok: true, result: { username: 'where_u_stand_bot' } }), { status: 200 });
      }
      if (url.endsWith('/getWebhookInfo')) {
        return new Response(JSON.stringify({ ok: true, result: { url: 'https://example.com/hook', allowed_updates: ['message', 'callback_query', 'inline_query'] } }), { status: 200 });
      }
      if (url.endsWith('/sendVideo')) {
        sentVideos.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      }
      if (url.endsWith('/deleteMessage')) {
        deletedMessages.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 101 } }), { status: 200 });
    }) as typeof fetch;

    const first = await t.action(internal.bot.sendPromoVideoShareBroadcast, {});
    expect(first).toMatchObject({ totalRemaining: 1, sent: 1, failed: 0 });
    expect(sentVideos).toHaveLength(1);
    expect(sentVideos[0].video).toBe('https://where-u-stand.vercel.app/promo-v3.mp4');
    expect(String(sentVideos[0].caption)).toContain('https://t.me/where_u_stand_bot?startapp=i_abel');
    expect(String(sentVideos[0].caption)).toContain('https://where-u-stand.vercel.app/i/abel');

    const second = await t.action(internal.bot.sendPromoVideoShareBroadcast, {});
    expect(second).toMatchObject({ totalRemaining: 0, sent: 0, failed: 0 });

    const recalled = await t.action(internal.bot.recallCampaignMessages, {
      campaign: 'promo_video_share_v3_2026_12',
    });
    expect(recalled).toMatchObject({ matched: 1, deleted: 1, failed: 0, dryRun: false });
    expect(deletedMessages).toEqual([{ chat_id: '8802', message_id: 101 }]);

    const recalledAgain = await t.action(internal.bot.recallCampaignMessages, {
      campaign: 'promo_video_share_v3_2026_12',
    });
    expect(recalledAgain).toMatchObject({ matched: 0, deleted: 0, failed: 0, dryRun: false });
  });
});
