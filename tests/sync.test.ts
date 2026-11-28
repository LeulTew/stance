import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withTimeout } from '../src/lib/convexRemote';
import { GUEST, openLocalStore, openMemoryStore } from '../src/lib/localDb';
import { PermanentError, SyncEngine, type Remote, type ServerStance } from '../src/lib/sync';
import { isValidCustomQuestion, isValidCustomStack, newStackId, SIDE_IMAGE_MAX, TOTAL_IMAGE_MAX } from '../src/lib/validate';
import type { CustomStack, StanceQuestion } from '../src/types/stance';

/** In-memory server with the same rules as push_stances in 002_real_users_and_sync.sql. */
class FakeServer {
  rows = new Map<string, ServerStance>();
  customs = new Map<string, StanceQuestion>();
  stacks = new Map<string, CustomStack>();
  now = () => Date.now();
  failNext = 0;
  pushes = 0;
  pushOrder: string[] = [];
  /** Who the server thinks is signed in; push_stances refuses batches for anyone else. */
  session = 'u1';
  refuseCustoms = new Set<string>();
  refuseStacks = new Set<string>();
  /** Lets a test hold a request open to interleave other work. */
  gate: Promise<void> | null = null;

  remote(user = 'u1'): Remote {
    return {
      serverNow: async () => this.now(),
      pushStances: async (rows) => {
        if (this.gate) await this.gate;
        this.pushes++;
        if (this.failNext > 0) {
          this.failNext--;
          throw new Error('network down');
        }
        if (user !== this.session) throw new Error('signed in as a different account');
        for (const r of rows) {
          if (!r.deleted && (!r.choice || r.choice.length > 120)) continue;
          const at = Math.min(r.at, this.now());
          const cur = this.rows.get(r.questionId);
          if (!cur || cur.at < at) {
            this.rows.set(r.questionId, { questionId: r.questionId, choice: r.deleted ? null : r.choice, deleted: r.deleted, at });
          }
        }
        return rows.filter((r) => this.rows.has(r.questionId)).map((r) => ({ ...this.rows.get(r.questionId)! }));
      },
      pullOwnStances: async () => {
        const snap = [...this.rows.values()].map((r) => ({ ...r }));
        if (this.gate) await this.gate;
        return snap;
      },
      pushCustomQuestion: async (q) => {
        this.pushOrder.push(`custom:${q.id}`);
        if (this.refuseCustoms.has(q.id)) throw new PermanentError('violates check constraint');
        if (!this.customs.has(q.id)) this.customs.set(q.id, q);
      },
      pushStack: async (s) => {
        this.pushOrder.push(`stack:${s.id}`);
        if (this.refuseStacks.has(s.id) || s.questionIds.length < 2) throw new PermanentError('bad stack');
        const cur = this.stacks.get(s.id);
        if (!cur || s.updatedAt >= cur.updatedAt) {
          this.stacks.set(s.id, structuredClone(s));
        }
      },
      pullOwnStacks: async () => [...this.stacks.values()].map((s) => structuredClone(s)),
      pullSocial: async () => ({ profile: null, friends: [], customQuestions: [...this.customs.values()] }),
    };
  }
}

let n = 0;
const freshStore = () => openLocalStore(`test-${++n}`);
const settle = async (e: SyncEngine) => {
  await vi.runAllTimersAsync();
  await e.push();
  await e.flushDisk();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date('2026-11-27T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('SyncEngine', () => {
  it('saves a pick on the device and confirms it with the server', async () => {
    const server = new FakeServer();
    const e = new SyncEngine(freshStore());
    await e.load('u1', server.remote());
    e.setStance('Q001', 'Team Iron Man');
    expect(e.getState().stances.Q001).toBe('Team Iron Man');
    expect(e.getState().status.pending).toBe(1);
    await settle(e);
    expect(server.rows.get('Q001')?.choice).toBe('Team Iron Man');
    expect(e.getState().status.pending).toBe(0);
  });

  it('keeps offline picks on disk across a reload and sends them when back online', async () => {
    const server = new FakeServer();
    const store = freshStore();
    const a = new SyncEngine(store);
    await a.load('u1', server.remote());
    a.setOnline(false);
    a.setStance('Q014', 'Goku');
    await settle(a);
    expect(server.rows.size).toBe(0);

    const reopened = new SyncEngine(store);
    await reopened.load('u1', server.remote());
    expect(reopened.getState().stances.Q014).toBe('Goku');
    expect(reopened.getState().status.pending).toBe(1);
    await reopened.syncNow();
    expect(server.rows.get('Q014')?.choice).toBe('Goku');
    expect(reopened.getState().status.pending).toBe(0);
  });

  it('newest pick wins when two devices disagree, and both end up the same', async () => {
    const server = new FakeServer();
    const phone = new SyncEngine(freshStore());
    const laptop = new SyncEngine(freshStore());
    await phone.load('u1', server.remote());
    await laptop.load('u1', server.remote());

    phone.setOnline(false);
    phone.setStance('Q037', 'Messi'); // 10:00:00, offline
    vi.setSystemTime(new Date('2026-11-27T10:05:00Z'));
    laptop.setStance('Q037', 'Ronaldo'); // 10:05:00, online
    await settle(laptop);

    phone.setOnline(true);
    await settle(phone);
    await phone.pull();
    expect(server.rows.get('Q037')?.choice).toBe('Ronaldo');
    expect(phone.getState().stances.Q037).toBe('Ronaldo');
    expect(phone.getState().status.pending).toBe(0);
  });

  it('a later offline pick beats an earlier online one', async () => {
    const server = new FakeServer();
    const phone = new SyncEngine(freshStore());
    const laptop = new SyncEngine(freshStore());
    await phone.load('u1', server.remote());
    await laptop.load('u1', server.remote());

    laptop.setStance('Q037', 'Ronaldo');
    await settle(laptop);
    vi.setSystemTime(new Date('2026-11-27T10:05:00Z'));
    phone.setOnline(false);
    phone.setStance('Q037', 'Messi');
    phone.setOnline(true);
    await settle(phone);
    await laptop.pull();
    expect(server.rows.get('Q037')?.choice).toBe('Messi');
    expect(laptop.getState().stances.Q037).toBe('Messi');
  });

  it('does not lose a pick changed while the previous one was being sent', async () => {
    const server = new FakeServer();
    const remote = server.remote();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: Remote = { ...remote, pushStances: async (rows) => (await gate, remote.pushStances(rows)) };
    const e = new SyncEngine(freshStore());
    await e.load('u1', slow);
    e.setStance('Q052', 'Dark mode');
    await vi.advanceTimersByTimeAsync(300);
    const inFlight = e.push();
    vi.setSystemTime(new Date('2026-11-27T10:00:01Z'));
    e.setStance('Q052', 'Light mode');
    release();
    await inFlight;
    await settle(e);
    expect(e.getState().stances.Q052).toBe('Light mode');
    expect(server.rows.get('Q052')?.choice).toBe('Light mode');
    expect(e.getState().status.pending).toBe(0);
  });

  it('sends removed picks so other devices drop them too', async () => {
    const server = new FakeServer();
    const a = new SyncEngine(freshStore());
    const b = new SyncEngine(freshStore());
    await a.load('u1', server.remote());
    await b.load('u1', server.remote());
    a.setStance('Q060', 'Coffee');
    await settle(a);
    await b.pull();
    expect(b.getState().stances.Q060).toBe('Coffee');
    vi.setSystemTime(new Date('2026-11-27T10:01:00Z'));
    a.setStance('Q060', null);
    await settle(a);
    expect(server.rows.get('Q060')?.deleted).toBe(true);
    await b.pull();
    expect(b.getState().stances.Q060).toBeUndefined();
  });

  it('a pull never overwrites a pick the server has not confirmed', async () => {
    const server = new FakeServer();
    server.rows.set('Q001', { questionId: 'Q001', choice: 'Team Cap', deleted: false, at: Date.parse('2026-11-27T09:00:00.000Z') });
    const e = new SyncEngine(freshStore());
    await e.load('u1', server.remote());
    e.setOnline(false);
    e.setStance('Q001', 'Team Iron Man');
    e.online = true;
    await e.pull();
    expect(e.getState().stances.Q001).toBe('Team Iron Man');
    await settle(e);
    expect(server.rows.get('Q001')?.choice).toBe('Team Iron Man');
  });

  it('retries after a failed send and keeps the pick queued meanwhile', async () => {
    const server = new FakeServer();
    server.failNext = 2;
    const e = new SyncEngine(freshStore());
    await e.load('u1', server.remote());
    e.setStance('Q072', 'Night owl');
    await vi.advanceTimersByTimeAsync(300);
    expect(e.getState().status.pending).toBe(1);
    expect(e.getState().status.error).toBe('network down');
    await vi.advanceTimersByTimeAsync(5000);
    await e.flushDisk();
    expect(server.rows.get('Q072')?.choice).toBe('Night owl');
    expect(e.getState().status.pending).toBe(0);
    expect(e.getState().status.error).toBeNull();
  });

  it('accepts a device clock that runs ahead without getting stuck', async () => {
    const server = new FakeServer();
    server.now = () => new Date('2026-11-27T09:00:00Z').getTime(); // device is an hour fast
    const e = new SyncEngine(freshStore());
    await e.load('u1', server.remote());
    e.setStance('Q096', 'More wheels');
    await settle(e);
    expect(e.getState().status.pending).toBe(0);
    expect(server.rows.get('Q096')?.at).toBe(Date.parse('2026-11-27T09:00:00.000Z'));
  });

  it('removes confirmed picks the server no longer has', async () => {
    const server = new FakeServer();
    const e = new SyncEngine(freshStore());
    await e.load('u1', server.remote());
    e.setStance('Q098', 'Cereal first');
    await settle(e);
    server.rows.clear();
    await e.pull();
    expect(e.getState().stances.Q098).toBeUndefined();
  });

  it('moves guest picks onto the account without beating newer account picks', async () => {
    const server = new FakeServer();
    const store = freshStore();
    const e = new SyncEngine(store);
    await e.load('u1', server.remote());
    vi.setSystemTime(new Date('2026-11-27T11:00:00Z'));
    e.setStance('Q001', 'Team Cap');
    await settle(e);

    await e.load(GUEST, null);
    vi.setSystemTime(new Date('2026-11-27T10:00:00Z'));
    e.setStance('Q001', 'Team Iron Man'); // older than the account pick
    e.setStance('Q002', 'Slytherin');
    await e.flushDisk();
    expect(e.getState().status.pending).toBe(0); // guests have nothing to send

    await e.adoptGuestData('u1');
    await e.load('u1', server.remote());
    await e.syncNow();
    expect(e.getState().stances).toEqual({ Q001: 'Team Cap', Q002: 'Slytherin' });
    expect(server.rows.get('Q002')?.choice).toBe('Slytherin');
    expect(await store.loadStances(GUEST)).toEqual([]);
  });

  it('queues account picks made before the server connection attaches', async () => {
    const server = new FakeServer();
    const store = freshStore();
    const e = new SyncEngine(store);
    await e.load('u1', null); // app opened offline as the last signed-in player
    e.setStance('Q084', 'Brutal honesty');
    await e.flushDisk();
    expect(e.getState().status.pending).toBe(1);
    await e.load('u1', server.remote());
    await e.syncNow();
    expect(server.rows.get('Q084')?.choice).toBe('Brutal honesty');
    expect(e.getState().status.pending).toBe(0);
  });

  it('uploads custom questions once and marks them confirmed', async () => {
    const server = new FakeServer();
    const e = new SyncEngine(freshStore());
    await e.load('u1', server.remote());
    const q = { id: 'CABCD', question: 'Tea or coffee', options: ['Tea', 'Coffee'], category: 'Custom' } as StanceQuestion;
    e.addCustom(q, 'mine');
    e.addCustom(q, 'mine');
    await settle(e);
    expect(server.customs.size).toBe(1);
    expect(e.getState().customs[0].dirty).toBe(false);
  });

  it('keeps picks of different accounts apart on one device', async () => {
    const server = new FakeServer();
    const store = freshStore();
    const e = new SyncEngine(store);
    await e.load('u1', server.remote());
    e.setStance('Q001', 'Team Cap');
    await settle(e);
    await e.load('u2', new FakeServer().remote());
    expect(e.getState().stances).toEqual({});
    await store.clearOwner('u1');
    await e.load('u1', null);
    expect(e.getState().stances).toEqual({});
  });

  describe('hard cases', () => {
    const hold = (server: FakeServer) => {
      let release!: () => void;
      server.gate = new Promise<void>((r) => (release = r));
      return () => {
        server.gate = null;
        release();
      };
    };

    it('a pull that started before a push finished never undoes the pick', async () => {
      const server = new FakeServer();
      const e = new SyncEngine(freshStore());
      await e.load('u1', server.remote());
      e.setStance('Q001', 'Team Cap');
      await settle(e);
      vi.setSystemTime(new Date('2026-11-27T10:01:00Z'));
      e.setStance('Q001', 'Team Iron Man');
      const release = hold(server);
      const pulling = e.pull(); // reads the server before the new pick lands
      release();
      await e.push();
      await pulling;
      await e.flushDisk();
      expect(e.getState().stances.Q001).toBe('Team Iron Man');
      const reopened = new SyncEngine(e['store']);
      await reopened.load('u1', null);
      expect(reopened.getState().stances.Q001).toBe('Team Iron Man');
    });

    it('a pull that misses a brand-new pick does not delete it', async () => {
      const server = new FakeServer();
      const e = new SyncEngine(freshStore());
      await e.load('u1', server.remote());
      const release = hold(server);
      const pulling = e.pull();
      e.setStance('Q050', 'Yes');
      release();
      await e.push();
      await pulling;
      await e.flushDisk();
      expect(e.getState().stances.Q050).toBe('Yes');
      expect(server.rows.get('Q050')?.choice).toBe('Yes');
    });

    it('a pull requested during a pull runs again afterwards', async () => {
      const server = new FakeServer();
      const e = new SyncEngine(freshStore());
      await e.load('u1', server.remote());
      const release = hold(server);
      const first = e.pull();
      server.rows.set('Q002', { questionId: 'Q002', choice: 'Slytherin', deleted: false, at: Date.parse('2026-11-27T09:00:00.000Z') });
      void e.pull(); // e.g. a realtime event while the first is still running
      release();
      await first;
      await vi.runAllTimersAsync();
      await e.pull();
      expect(e.getState().stances.Q002).toBe('Slytherin');
    });

    it('keeps a tap made while the same player is being reloaded from disk', async () => {
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load('u1', null);
      const reloading = e.reloadFromDisk();
      e.setStance('Q003', 'Superman');
      await reloading;
      await e.flushDisk();
      expect(e.getState().stances.Q003).toBe('Superman');
      expect((await store.loadStances('u1')).map((r) => r.choice)).toEqual(['Superman']);
    });

    it('two tabs on one device never overwrite each other with older picks', async () => {
      const server = new FakeServer();
      const store = freshStore();
      const tabA = new SyncEngine(store);
      const tabB = new SyncEngine(store);
      await tabA.load('u1', server.remote());
      await tabB.load('u1', server.remote());
      tabB.setStance('Q004', 'Tobey');
      const release = hold(server);
      const pushingB = tabB.push(); // B is sending "Tobey"
      vi.setSystemTime(new Date('2026-11-27T10:02:00Z'));
      tabA.setStance('Q004', 'Andrew'); // A picks again, newer, not sent yet
      await tabA.flushDisk();
      release();
      await pushingB;
      await tabB.flushDisk();
      // B's confirmation of the older pick must not replace A's newer one on disk.
      const disk = await store.loadStances('u1');
      expect(disk.find((r) => r.questionId === 'Q004')).toMatchObject({ choice: 'Andrew', dirty: true });
      await tabB.reloadFromDisk();
      expect(tabB.getState().stances.Q004).toBe('Andrew');
      await settle(tabA);
      expect(server.rows.get('Q004')?.choice).toBe('Andrew');
    });

    it('refuses picks the server would never accept, so they cannot block others', async () => {
      const server = new FakeServer();
      const e = new SyncEngine(freshStore());
      await e.load('u1', server.remote());
      expect(e.setStance('Q005', 'x'.repeat(121))).toBe(false);
      expect(e.setStance('Q006', '   ')).toBe(false);
      e.setStance('Q007', 'Sith');
      await settle(e);
      expect(e.getState().status.pending).toBe(0);
      expect([...server.rows.keys()]).toEqual(['Q007']);
    });

    it('drops a row the server skipped instead of retrying it forever', async () => {
      const server = new FakeServer();
      const store = openMemoryStore();
      // A bad row written by an older build.
      await store.putStances([{ owner: 'u1', questionId: 'Q008', choice: 'y'.repeat(130), at: 5, dirty: true }]);
      const e = new SyncEngine(store);
      await e.load('u1', server.remote());
      e.setStance('Q009', 'Ok');
      await settle(e);
      expect(e.getState().status.pending).toBe(0);
      expect(e.getState().stances.Q008).toBeUndefined();
      expect(server.rows.get('Q009')?.choice).toBe('Ok');
      expect((await store.loadStances('u1')).map((r) => r.questionId)).toEqual(['Q009']);
    });

    it('a question the server refuses stays on the device and never blocks picks', async () => {
      const server = new FakeServer();
      server.refuseCustoms.add('CBADQ');
      const e = new SyncEngine(freshStore());
      await e.load('u1', server.remote());
      e.addCustom({ id: 'CBADQ', question: 'Odd one', options: ['A', 'B'], category: 'Custom' } as StanceQuestion, 'mine');
      e.setStance('Q010', 'Yes');
      await settle(e);
      expect(server.rows.get('Q010')?.choice).toBe('Yes');
      expect(e.getState().status.pending).toBe(0);
      expect(e.getState().customs.find((c) => c.question.id === 'CBADQ')).toMatchObject({ source: 'imported', dirty: false });
    });

    it('ignores malformed questions from links, including fake built-in ids', () => {
      const e = new SyncEngine(openMemoryStore());
      expect(e.addCustom({ id: 'Q001', question: 'Hijack', options: ['A', 'B'], category: 'Custom' } as StanceQuestion, 'imported')).toBe(false);
      expect(e.addCustom({ id: 'CLONG1', question: 'Long side', options: ['A', 'z'.repeat(121)], category: 'Custom' } as StanceQuestion, 'imported')).toBe(false);
      expect(e.addCustom({ id: 'COK12', question: 'Fine one', options: ['A', 'B'], category: 'Custom' } as StanceQuestion, 'imported')).toBe(true);
      expect(e.getState().customs.map((c) => c.question.id)).toEqual(['COK12']);
    });

    it('never sends one account\'s picks under another account\'s login', async () => {
      const server = new FakeServer();
      const e = new SyncEngine(freshStore());
      await e.load('u1', server.remote('u1'));
      server.session = 'u2'; // another tab switched the shared login
      e.setStance('Q011', 'Mine');
      await vi.advanceTimersByTimeAsync(300);
      expect(server.rows.size).toBe(0);
      expect(e.getState().status.pending).toBe(1); // kept, will go once u1 is back
      server.session = 'u1';
      await vi.advanceTimersByTimeAsync(2000);
      expect(server.rows.get('Q011')?.choice).toBe('Mine');
    });

    it('stamps picks with server time, so a slow device clock cannot lose a newer pick', async () => {
      const server = new FakeServer();
      server.now = () => Date.now() + 60 * 60_000; // this device runs an hour slow
      const phone = new SyncEngine(freshStore());
      const laptop = new SyncEngine(freshStore());
      await phone.load('u1', server.remote());
      await laptop.load('u1', server.remote());
      laptop.setStance('Q012', 'Old');
      await laptop.syncNow();
      vi.setSystemTime(new Date('2026-11-27T10:00:30Z'));
      await phone.syncClock();
      phone.setStance('Q012', 'New'); // made later, on the slow phone
      await settle(phone);
      expect(server.rows.get('Q012')?.choice).toBe('New');
    });

    it('old saved picks never beat picks the account made elsewhere', async () => {
      const server = new FakeServer();
      server.rows.set('Q013', { questionId: 'Q013', choice: 'DC', deleted: false, at: Date.parse('2020-01-01T00:00:00.000Z') });
      const store = freshStore();
      await store.putStances([{ owner: GUEST, questionId: 'Q013', choice: 'Marvel', at: 1, dirty: false }]); // from legacy storage
      const e = new SyncEngine(store);
      await e.adoptGuestData('u1');
      await e.load('u1', server.remote());
      await e.syncNow();
      expect(e.getState().stances.Q013).toBe('DC');
    });

    it('a tap during sign-in lands on the account and is sent', async () => {
      const server = new FakeServer();
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load(GUEST, null);
      e.setStance('Q020', 'Before');
      const switching = e.switchOwner('u1', server.remote(), { adoptGuest: true });
      e.setStance('Q021', 'During'); // tapped while the switch is reading disk
      await switching;
      expect(e.owner).toBe('u1');
      expect(e.getState().stances).toMatchObject({ Q020: 'Before', Q021: 'During' });
      await settle(e);
      expect(server.rows.get('Q021')?.choice).toBe('During');
      expect(server.rows.get('Q020')?.choice).toBe('Before');
      expect(await store.loadStances(GUEST)).toEqual([]);
    });

    it('moving guest picks never loses a guest pick another tab made meanwhile', async () => {
      for (const delayed of [false, true]) {
        const store = openMemoryStore();
        await store.putStances([{ owner: GUEST, questionId: 'Q022', choice: 'A', at: 10, dirty: false }]);
        const realLoad = store.loadStances.bind(store);
        // Make the other tab's write land just after adoption has read the guest picks.
        store.loadStances = async (o) => {
          const rows = await realLoad(o);
          if (delayed && o === GUEST) await store.putStances([{ owner: GUEST, questionId: 'Q023', choice: 'B', at: 20, dirty: false }]);
          return rows;
        };
        if (!delayed) await store.putStances([{ owner: GUEST, questionId: 'Q023', choice: 'B', at: 20, dirty: false }]);
        await new SyncEngine(store).adoptGuestData('u1');
        const guest = (await realLoad(GUEST)).map((r) => r.questionId);
        const account = (await realLoad('u1')).map((r) => r.questionId);
        expect(account).toContain('Q022');
        expect(guest).not.toContain('Q022');
        expect([...guest, ...account]).toContain('Q023');
        if (delayed) expect(guest).toEqual(['Q023']); // left for the next move, not wiped
      }
    });

    it('counts unsent picks from disk, including ones another tab made', async () => {
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load('u1', null);
      await store.putStances([{ owner: 'u1', questionId: 'Q024', choice: 'Other tab', at: 30, dirty: true }]);
      expect(e.pendingCount()).toBe(0);
      expect(await e.pendingOnDisk()).toBe(1);
    });

    it('clearing a signed-out player can keep picks that never reached the server', async () => {
      const store = freshStore();
      await store.putStances([
        { owner: 'u1', questionId: 'Q030', choice: 'Sent', at: 1, dirty: false },
        { owner: 'u1', questionId: 'Q031', choice: 'Unsent', at: 2, dirty: true },
      ]);
      await store.clearOwner('u1', { keepUnsent: true });
      expect((await store.loadStances('u1')).map((r) => r.questionId)).toEqual(['Q031']);
      await store.clearOwner('u1');
      expect(await store.loadStances('u1')).toEqual([]);
    });

    it('a server call that never answers gives up, and the pick stays queued', async () => {
      const server = new FakeServer();
      const stuck: Remote = { ...server.remote(), pushStances: () => withTimeout(new Promise<never>(() => {}), 15_000) };
      const e = new SyncEngine(freshStore());
      await e.load('u1', stuck);
      e.setStance('Q040', 'Yes');
      const pushing = e.push();
      await vi.advanceTimersByTimeAsync(15_100);
      await pushing;
      expect(e.getState().status.error).toMatch(/took too long/);
      expect(e.getState().status.pending).toBe(1); // kept; the scheduled retry is already running
    });

    it('retries a failed pull automatically so updated friend picks are never dropped', async () => {
      const server = new FakeServer();
      let failSocial = true;
      const flaky: Remote = {
        ...server.remote(),
        pullSocial: async () => {
          if (failSocial) {
            failSocial = false;
            throw new Error('temporary network blip');
          }
          return {
            profile: null,
            friends: [
              {
                profile: { id: 'f1', handle: 'bethel', displayName: 'Bethel', monogramColor: '#5CA8FF', createdAt: '2026-11-27T00:00:00Z' },
                status: 'accepted',
                stances: { Q001: 'Team Iron Man', Q086: 'Solutions' },
              },
            ],
            customQuestions: [],
          };
        },
      };
      const e = new SyncEngine(freshStore());
      await e.load('u1', flaky);
      await e.pull();
      expect(e.getState().status.error).toBe('temporary network blip');
      expect(e.getState().snapshot).toBeNull();
      await vi.advanceTimersByTimeAsync(1100);
      await e.flushDisk();
      expect(e.getState().status.error).toBeNull();
      expect(e.getState().snapshot?.friends[0].stances).toEqual({ Q001: 'Team Iron Man', Q086: 'Solutions' });
    });

    it('works without IndexedDB, on memory', async () => {
      const store = openMemoryStore();
      const e = new SyncEngine(store);
      await e.load(GUEST, null);
      e.setStance('Q014', 'Goku');
      expect(e.getState().stances.Q014).toBe('Goku');
      expect(e.getState().status.persistent).toBe(false);
    });

    it('isolates scoped TMA guest picks from browser guest picks across adoptGuest', async () => {
      const store = openMemoryStore();
      await store.putStances([{ owner: GUEST, questionId: 'Q001', choice: 'Team Cap', at: 500, dirty: false }]);
      const server = new FakeServer();
      server.session = 'u_tg';
      const tgGuest = 'guest:tg:123';
      const e = new SyncEngine(store, undefined, tgGuest);
      await e.load(tgGuest, null);
      e.setStance('Q014', 'Goku');
      expect(e.pendingCount()).toBe(0);

      await e.switchOwner('u_tg', server.remote('u_tg'), { adoptGuest: true });
      await settle(e);
      expect(server.rows.get('Q014')?.choice).toBe('Goku');
      expect(server.rows.has('Q001')).toBe(false);
      expect((await store.loadStances(GUEST)).map((r) => r.questionId)).toEqual(['Q001']);
    });

    it('removeLocalCustom removes an unsynced offline custom question from memory, snapshot, and disk', async () => {
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load('u1', null);
      const q: StanceQuestion = {
        id: 'COFF1',
        question: 'Offline question',
        category: 'Custom',
        audienceRaw: 'Custom',
        audienceTags: [],
        heatLevel: 'Debate',
        options: ['One', 'Two'],
        allowBoth: false,
        allowNeither: false,
        visualAssetConcept: 'Custom question',
        isCustom: true,
        optionArtIds: ['obj:one', 'item:two'],
      };
      expect(e.addCustom(q, 'mine')).toBe(true);
      expect(e.isCustomDirty('COFF1')).toBe(true);
      expect(e.getState().status.pending).toBe(1);

      expect(e.removeLocalCustom('COFF1')).toBe(true);
      expect(e.removeLocalCustom('COFF1')).toBe(false);
      expect(e.isCustomDirty('COFF1')).toBe(false);
      expect(e.getState().customs).toEqual([]);
      expect(e.getState().status.pending).toBe(0);

      await e.flushDisk();
      expect(await store.loadCustoms('u1')).toEqual([]);
    });

    it('runPull prunes confirmed mine custom questions deleted remotely while keeping dirty ones', async () => {
      const server = new FakeServer();
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load('u1', server.remote());

      const confirmedQ = {
        id: 'CCON1',
        question: 'Confirmed one',
        options: ['A', 'B'],
        category: 'Custom',
      } as StanceQuestion;
      e.addCustom(confirmedQ, 'mine');
      await settle(e);
      expect(e.isCustomDirty('CCON1')).toBe(false);

      e.setOnline(false);
      const unsyncedQ = {
        id: 'CDIR1',
        question: 'Unsynced one',
        options: ['X', 'Y'],
        category: 'Custom',
      } as StanceQuestion;
      e.addCustom(unsyncedQ, 'mine');
      expect(e.isCustomDirty('CDIR1')).toBe(true);

      // Deleted on another device before this device pulls.
      server.customs.delete('CCON1');
      e.online = true;
      await e.pull();
      await e.flushDisk();

      expect(e.getState().customs.map((c) => c.question.id)).toEqual(['CDIR1']);
      expect((await store.loadCustoms('u1')).map((c) => c.question.id)).toEqual(['CDIR1']);
    });

    it('adoptGuestData preserves optionArtIds and visualBadgeId on custom questions', async () => {
      const server = new FakeServer();
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load(GUEST, null);

      const q: StanceQuestion = {
        id: 'CADO1',
        question: 'Artful guest question',
        category: 'Custom',
        audienceRaw: 'Custom',
        audienceTags: [],
        heatLevel: 'Debate',
        options: ['Sun', 'Moon'],
        allowBoth: false,
        allowNeither: false,
        visualAssetConcept: 'Celestial',
        isCustom: true,
        visualBadgeId: 'badge-sun',
        optionArtIds: ['obj:sun', 'item:moon'],
      };
      expect(e.addCustom(q, 'mine')).toBe(true);
      await e.flushDisk();

      await e.adoptGuestData('u1');
      await e.load('u1', server.remote());
      await settle(e);

      const adopted = e.getState().customs.find((c) => c.question.id === 'CADO1')?.question;
      expect(adopted).toMatchObject({
        id: 'CADO1',
        visualBadgeId: 'badge-sun',
        optionArtIds: ['obj:sun', 'item:moon'],
      });
      expect(server.customs.get('CADO1')).toMatchObject({
        visualBadgeId: 'badge-sun',
        optionArtIds: ['obj:sun', 'item:moon'],
      });
    });

    it('reloadFromDisk does not resurrect a custom question deleted by another tab', async () => {
      const store = freshStore();
      const tabA = new SyncEngine(store);
      const tabB = new SyncEngine(store);
      await tabA.load('u1', null);
      const q: StanceQuestion = {
        id: 'CTAB1',
        question: 'Cross tab delete',
        category: 'Custom',
        audienceRaw: 'Custom',
        audienceTags: [],
        heatLevel: 'Debate',
        options: ['Yes', 'No'],
        allowBoth: false,
        allowNeither: false,
        visualAssetConcept: '',
        isCustom: true,
      };
      tabA.addCustom(q, 'mine');
      await tabA.flushDisk();
      await tabB.load('u1', null);
      expect(tabB.getState().customs.map((c) => c.question.id)).toEqual(['CTAB1']);

      tabA.removeLocalCustom('CTAB1');
      await tabA.flushDisk();
      await tabB.reloadFromDisk();
      expect(tabB.getState().customs).toEqual([]);
    });

    it('flushPush waits for in-flight custom question uploads before checking dirty state', async () => {
      const server = new FakeServer();
      const store = freshStore();
      let resolvePush!: () => void;
      const base = server.remote();
      const slowRemote: Remote = {
        ...base,
        pushCustomQuestion: async (q) => {
          await new Promise<void>((resolve) => {
            resolvePush = resolve;
          });
          await base.pushCustomQuestion(q);
        },
      };
      const e = new SyncEngine(store);
      await e.load('u1', slowRemote);
      const q: StanceQuestion = {
        id: 'CINF1',
        question: 'In flight push',
        category: 'Custom',
        audienceRaw: 'Custom',
        audienceTags: [],
        heatLevel: 'Debate',
        options: ['A', 'B'],
        allowBoth: false,
        allowNeither: false,
        visualAssetConcept: '',
        isCustom: true,
      };
      e.addCustom(q, 'mine');
      const pushing = e.push();
      expect(e.isCustomDirty('CINF1')).toBe(true);

      let flushed = false;
      const waitFlush = e.flushPush().then(() => {
        flushed = true;
      });
      await Promise.resolve();
      expect(flushed).toBe(false);

      resolvePush();
      await pushing;
      await waitFlush;
      expect(flushed).toBe(true);
      expect(e.isCustomDirty('CINF1')).toBe(false);
    });
  });

  describe('stacks and v2 storage', () => {
    it('validates newStackId, CustomStack, and optionImages bounds', () => {
      const sid = newStackId();
      expect(sid).toMatch(/^S[0-9A-Z]{4,32}$/);
      expect(
        isValidCustomStack({ id: sid, name: 'Late Night', questionIds: ['Q001'], createdAt: 1, updatedAt: 1 })
      ).toBe(true);
      expect(
        isValidCustomStack({ id: sid, name: 'A', questionIds: ['Q001', 'Q002'], createdAt: 1, updatedAt: 1 })
      ).toBe(false);
      expect(
        isValidCustomStack({ id: sid, name: 'Dupes', questionIds: ['Q001', 'Q001'], createdAt: 1, updatedAt: 1 })
      ).toBe(false);

      const qBase = {
        id: 'CVAL1',
        question: 'Valid question',
        category: 'Custom',
        options: ['A', 'B'],
      };
      const sideOk = 'data:image/png;base64,' + 'A'.repeat(SIDE_IMAGE_MAX - 22);
      expect(isValidCustomQuestion({ ...qBase, optionImages: [sideOk, null] })).toBe(true);
      expect(isValidCustomQuestion({ ...qBase, optionImages: [sideOk + 'X', null] })).toBe(false);
      const cover250k = 'data:image/jpeg;base64,' + 'B'.repeat(TOTAL_IMAGE_MAX - 50_000);
      expect(isValidCustomQuestion({ ...qBase, customImageUrl: cover250k, optionImages: [sideOk, null] })).toBe(false);
    });

    it('upgrades IndexedDB from v1 to v2 preserving stances, customs, and kv', async () => {
      const dbName = `upgrade-v1-v2-${++n}`;
      const v1 = await openDB(dbName, 1, {
        upgrade(d) {
          d.createObjectStore('stances', { keyPath: ['owner', 'questionId'] }).createIndex('byOwner', 'owner');
          d.createObjectStore('customs', { keyPath: ['owner', 'id'] }).createIndex('byOwner', 'owner');
          d.createObjectStore('kv');
        },
      });
      await v1.put('stances', { owner: 'u1', questionId: 'Q001', choice: 'Team Cap', at: 100, dirty: false });
      await v1.put('customs', {
        owner: 'u1',
        id: 'CUPG1',
        question: {
          id: 'CUPG1',
          question: 'Kept after upgrade?',
          category: 'Custom',
          audienceRaw: 'Custom',
          audienceTags: [],
          heatLevel: 'Debate',
          options: ['Yes', 'No'],
          allowBoth: false,
          allowNeither: false,
          visualAssetConcept: '',
          isCustom: true,
        },
        source: 'mine',
        dirty: false,
      });
      await v1.put('kv', 1234, 'clockOffset');
      v1.close();

      const store = openLocalStore(dbName);
      expect(await store.persistent()).toBe(true);
      expect((await store.loadStances('u1')).map((s) => s.choice)).toEqual(['Team Cap']);
      expect((await store.loadCustoms('u1')).map((c) => c.question.id)).toEqual(['CUPG1']);
      expect(await store.getKv<number>('clockOffset')).toBe(1234);

      const stack: CustomStack = {
        id: 'SUPG1',
        name: 'Upgraded Stack',
        questionIds: ['Q001', 'CUPG1'],
        createdAt: 10,
        updatedAt: 10,
      };
      await store.putStacks([{ owner: 'u1', stack, dirty: true }]);
      expect(await store.loadStacks('u1')).toEqual([{ owner: 'u1', stack, dirty: true }]);
    });

    it('reloadFromDisk does not resurrect a stack deleted by another tab', async () => {
      const store = freshStore();
      const tabA = new SyncEngine(store);
      const tabB = new SyncEngine(store);
      await tabA.load('u1', null);
      const stack: CustomStack = {
        id: 'STAB1',
        name: 'Cross Tab Stack',
        questionIds: ['Q001', 'Q002'],
        createdAt: 100,
        updatedAt: 100,
      };
      expect(tabA.upsertStack(stack)).toBe(true);
      await tabA.flushDisk();

      await tabB.load('u1', null);
      expect(tabB.getState().stacks.map((s) => s.stack.id)).toEqual(['STAB1']);

      expect(tabA.removeLocalStack('STAB1')).toBe(true);
      await tabA.flushDisk();
      await tabB.reloadFromDisk();
      expect(tabB.getState().stacks).toEqual([]);
    });

    it('pushes dirtyCustoms strictly before dirtyStacks and flushPush waits for stack push', async () => {
      const server = new FakeServer();
      const store = freshStore();
      let resolveStackPush!: () => void;
      const base = server.remote();
      const slowRemote: Remote = {
        ...base,
        pushStack: async (s) => {
          await new Promise<void>((resolve) => {
            resolveStackPush = resolve;
          });
          await base.pushStack!(s);
        },
      };

      const e = new SyncEngine(store);
      await e.load('u1', slowRemote);
      const q = {
        id: 'CORD1',
        question: 'Order test card',
        options: ['A', 'B'],
        category: 'Custom',
      } as StanceQuestion;
      e.addCustom(q, 'mine');
      const s: CustomStack = {
        id: 'SORD1',
        name: 'Order Stack',
        questionIds: ['CORD1', 'Q001'],
        createdAt: 100,
        updatedAt: 100,
      };
      expect(e.upsertStack(s)).toBe(true);
      expect(e.isStackDirty('SORD1')).toBe(true);

      const pushing = e.push();
      await Promise.resolve();
      await Promise.resolve();
      // Custom must have already run before stack resolves
      expect(server.customs.has('CORD1')).toBe(true);

      let flushed = false;
      const waiting = e.flushPush().then(() => {
        flushed = true;
      });
      await Promise.resolve();
      expect(flushed).toBe(false);

      resolveStackPush();
      await pushing;
      await waiting;
      expect(flushed).toBe(true);
      expect(e.isStackDirty('SORD1')).toBe(false);
      expect(server.pushOrder).toEqual(['custom:CORD1', 'stack:SORD1']);
    });

    it('removeLocalCustom cascades onto local stacks (2->1 updated, 1->0 deleted)', async () => {
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load('u1', null);
      e.addCustom({ id: 'CCAS1', question: 'Card one', options: ['A', 'B'], category: 'Custom' } as StanceQuestion, 'mine');
      e.addCustom({ id: 'CCAS2', question: 'Card two', options: ['A', 'B'], category: 'Custom' } as StanceQuestion, 'mine');

      e.upsertStack({ id: 'SCAS1', name: 'Only Customs', questionIds: ['CCAS1', 'CCAS2'], createdAt: 10, updatedAt: 10 });
      e.upsertStack({ id: 'SCAS2', name: 'With Builtin', questionIds: ['CCAS1', 'Q001'], createdAt: 10, updatedAt: 10 });

      expect(e.removeLocalCustom('CCAS1')).toBe(true);
      expect(e.getState().stacks.find((s) => s.stack.id === 'SCAS1')).toMatchObject({
        dirty: true,
        stack: { questionIds: ['CCAS2'] },
      });
      expect(e.getState().stacks.find((s) => s.stack.id === 'SCAS2')).toMatchObject({
        dirty: true,
        stack: { questionIds: ['Q001'] },
      });

      expect(e.removeLocalCustom('CCAS2')).toBe(true);
      expect(e.getState().stacks.map((s) => s.stack.id)).toEqual(['SCAS2']);
      await e.flushDisk();
      expect((await store.loadStacks('u1')).map((s) => s.stack.id)).toEqual(['SCAS2']);
    });

    it('adoptGuestData migrates guest stacks as dirty and pushes them to server', async () => {
      const server = new FakeServer();
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load(GUEST, null);

      const s: CustomStack = {
        id: 'SGUE1',
        name: 'Guest Stack',
        questionIds: ['Q001', 'Q002'],
        createdAt: 100,
        updatedAt: 100,
      };
      expect(e.upsertStack(s)).toBe(true);
      expect(e.isStackDirty('SGUE1')).toBe(false);
      await e.flushDisk();

      await e.switchOwner('u1', server.remote(), { adoptGuest: true });
      expect(e.getState().stacks.map((x) => x.stack.id)).toEqual(['SGUE1']);
      expect(e.isStackDirty('SGUE1')).toBe(true);
      expect(await store.loadStacks(GUEST)).toEqual([]);

      await settle(e);
      expect(e.isStackDirty('SGUE1')).toBe(false);
      expect(server.stacks.get('SGUE1')?.name).toBe('Guest Stack');
    });

    it('runPull merges server stacks by updatedAt without overwriting dirty stacks and prunes removed ones', async () => {
      const server = new FakeServer();
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load('u1', server.remote());

      e.upsertStack({ id: 'SPRN1', name: 'Confirmed', questionIds: ['Q001', 'Q002'], createdAt: 10, updatedAt: 10 });
      e.upsertStack({ id: 'SLWW1', name: 'Local Old', questionIds: ['Q001', 'Q002'], createdAt: 10, updatedAt: 10 });
      await settle(e);

      // Server updates SLWW1 and deletes SPRN1, plus adds SNEW1
      server.stacks.delete('SPRN1');
      server.stacks.set('SLWW1', { id: 'SLWW1', name: 'Server New', questionIds: ['Q001', 'Q003'], createdAt: 10, updatedAt: 50 });
      server.stacks.set('SNEW1', { id: 'SNEW1', name: 'Remote Only', questionIds: ['Q004', 'Q005'], createdAt: 20, updatedAt: 20 });

      // Local has an unsent dirty stack that must not be pruned or overwritten
      e.setOnline(false);
      e.upsertStack({ id: 'SDIR1', name: 'Local Dirty', questionIds: ['Q001', 'Q002'], createdAt: 30, updatedAt: 30 });
      server.stacks.set('SDIR1', { id: 'SDIR1', name: 'Older Server', questionIds: ['Q001', 'Q002'], createdAt: 30, updatedAt: 99 });

      e.online = true;
      await e.pull();
      await e.flushDisk();

      const byId = new Map(e.getState().stacks.map((s) => [s.stack.id, s]));
      expect(byId.has('SPRN1')).toBe(false);
      expect(byId.get('SLWW1')?.stack.name).toBe('Server New');
      expect(byId.get('SNEW1')?.stack.name).toBe('Remote Only');
      expect(byId.get('SDIR1')).toMatchObject({ dirty: true, stack: { name: 'Local Dirty' } });
    });

    it('2-to-1 removeLocalCustom cascade avoids BAD_STACK pushes and preserves offline 1-card drafts across pull', async () => {
      const server = new FakeServer();
      const store = freshStore();
      const e = new SyncEngine(store);
      await e.load('u1', server.remote());

      const q: StanceQuestion = {
        id: 'CCAS9',
        question: 'Cascade custom card',
        category: 'Custom',
        audienceRaw: 'Custom',
        audienceTags: [],
        heatLevel: 'Debate',
        options: ['A', 'B'],
        allowBoth: false,
        allowNeither: false,
        visualAssetConcept: '',
        isCustom: true,
      };
      e.addCustom(q, 'mine');
      e.upsertStack({ id: 'SCAS9', name: 'Two Card', questionIds: ['CCAS9', 'Q001'], createdAt: 10, updatedAt: 10 });
      await settle(e);
      expect(e.isStackDirty('SCAS9')).toBe(false);

      // (a) Online server-cascaded delete keeps local 1-card stack clean without pushing <2 cards
      server.stacks.set('SCAS9', { id: 'SCAS9', name: 'Two Card', questionIds: ['Q001'], createdAt: 10, updatedAt: 20 });
      server.pushOrder.length = 0;
      e.removeLocalCustom('CCAS9', { serverCascaded: true });
      await settle(e);
      expect(e.getState().stacks.find((s) => s.stack.id === 'SCAS9')?.stack.questionIds).toEqual(['Q001']);
      expect(server.pushOrder).toEqual([]);
      expect(e.isStackDirty('SCAS9')).toBe(false);

      // (b) Offline dirty 2-to-1 cascade keeps stack dirty=true, skips invalid <2 push, and avoids pull pruning
      e.setOnline(false);
      const q2: StanceQuestion = { ...q, id: 'CCAS8' };
      e.addCustom(q2, 'mine');
      e.upsertStack({ id: 'SCAS8', name: 'Offline Two', questionIds: ['CCAS8', 'Q002'], createdAt: 10, updatedAt: 30 });
      e.removeLocalCustom('CCAS8');
      expect(e.isStackDirty('SCAS8')).toBe(true);

      e.online = true;
      await e.push();
      await e.pull();
      expect(e.getState().stacks.find((s) => s.stack.id === 'SCAS8')).toMatchObject({
        dirty: true,
        stack: { questionIds: ['Q002'] },
      });
    });
  });
});
