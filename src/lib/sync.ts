import type { CustomStack, StanceQuestion } from '../types/stance';
import { GUEST, type Confirmation, type LocalCustom, type LocalStack, type LocalStance, type LocalStore, type SocialSnapshot } from './localDb';
import { debug } from './debug';
import { isValidChoice, isValidCustomQuestion, isValidCustomStack, STACK_MIN_CARDS } from './validate';

/** A pick as the server stores it. `at` is when it was made, in server-aligned ms. */
export interface ServerStance {
  questionId: string;
  choice: string | null;
  deleted: boolean;
  at: number;
}

/** A failure the server will repeat forever for this data (bad row, broken rule), as opposed to a network blip. */
export class PermanentError extends Error {}

/** The online half. Implemented by Convex in production (convexRemote.ts) and by a fake in tests. */
export interface Remote {
  /** Server clock in ms, used to stamp picks so device clocks never decide conflicts. */
  serverNow(): Promise<number>;
  /** Returns the stored row for every sent row the server accepted. Rejected rows are left out. */
  pushStances(rows: ServerStance[]): Promise<ServerStance[]>;
  pullOwnStances(): Promise<ServerStance[]>;
  pushCustomQuestion(q: StanceQuestion): Promise<void>;
  pullSocial(): Promise<Omit<SocialSnapshot, 'pulledAt'>>;
  pushStack?(s: CustomStack): Promise<void>;
  pullOwnStacks?(): Promise<CustomStack[]>;
}

export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  /** Picks and questions on this device the server has not confirmed yet. */
  pending: number;
  lastSyncedAt: number | null;
  error: string | null;
  /** False when this device cannot keep data after the tab closes. */
  persistent: boolean;
}

export interface EngineState {
  owner: string;
  stances: Record<string, string>;
  customs: LocalCustom[];
  stacks: LocalStack[];
  snapshot: SocialSnapshot | null;
  status: SyncStatus;
}

const BATCH = 200;

export function serverToLocal(owner: string, r: ServerStance): LocalStance {
  return { owner, questionId: r.questionId, choice: r.deleted ? null : r.choice, at: r.at, dirty: false };
}

/** Which of two copies of the same pick this tab should show. Newer wins; a confirmed copy wins a tie. */
function newer(a: LocalStance | undefined, b: LocalStance): LocalStance {
  if (!a) return b;
  if (b.at > a.at) return b;
  if (b.at === a.at && a.dirty && !b.dirty) return b;
  return a;
}

/**
 * Keeps one player's picks in memory, on disk and on the server, in that order.
 * Every pick is saved on the device first, so nothing is lost offline. Picks are stamped with
 * server time, and the server keeps the newest pick per question, so every device converges.
 * Disk writes are guarded (see localDb), so stale work from another tab or a slow request
 * can never replace a newer pick.
 */
export class SyncEngine {
  private rows = new Map<string, LocalStance>();
  private customs = new Map<string, LocalCustom>();
  private stacks = new Map<string, LocalStack>();
  private snapshot: SocialSnapshot | null = null;
  private listeners = new Set<() => void>();
  private disk: Promise<unknown> = Promise.resolve();
  private pushing: Promise<void> | null = null;
  private pulling: Promise<void> | null = null;
  private pushAgain = false;
  private pullAgain = false;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private pullTimer: ReturnType<typeof setTimeout> | null = null;
  private retryMs = 1000;
  private pullRetryMs = 1000;
  private state: EngineState;
  /** Server time minus device time, in ms. */
  private offset = 0;
  private loadSeq = 0;
  /** Taps made while the player is being switched; replayed once the switch is done. */
  private queued: Array<() => void> | null = null;

  owner: string;
  remote: Remote | null = null;
  online = typeof navigator === 'undefined' || navigator.onLine !== false;
  status: SyncStatus = { online: this.online, syncing: false, pending: 0, lastSyncedAt: null, error: null, persistent: true };

  constructor(private store: LocalStore, private broadcast?: () => void, private guestOwner = GUEST) {
    this.owner = guestOwner;
    this.state = this.buildState();
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getState(): EngineState {
    return this.state;
  }

  now() {
    return Date.now() + this.offset;
  }

  private buildState(): EngineState {
    const stances: Record<string, string> = {};
    for (const r of this.rows.values()) if (r.choice !== null) stances[r.questionId] = r.choice;
    return {
      owner: this.owner,
      stances,
      customs: [...this.customs.values()],
      stacks: [...this.stacks.values()],
      snapshot: this.snapshot,
      status: { ...this.status },
    };
  }

  private emit() {
    this.status.pending =
      [...this.rows.values()].filter((r) => r.dirty).length +
      [...this.customs.values()].filter((c) => c.dirty).length +
      [...this.stacks.values()].filter((s) => s.dirty).length;
    this.status.online = this.online;
    this.state = this.buildState();
    this.listeners.forEach((fn) => fn());
  }

  /** Disk writes run one after another so a later write never lands before an earlier one. */
  private save(job: () => Promise<unknown>, notify = true) {
    const next = this.disk.then(job, job);
    this.disk = next.then(
      () => notify && this.broadcast?.(),
      (e) => {
        this.status.error = 'Could not save on this device';
        console.error(e);
        this.emit();
      }
    );
    return this.disk;
  }

  flushDisk() {
    return this.disk;
  }

  /** Waits for any active push (plus queued follow-up) to finish cleanly. */
  async flushPush(): Promise<void> {
    while (this.pushing) {
      await this.pushing;
    }
  }

  /**
   * Loads a player's data from disk. When reloading the same player, picks made in this tab
   * while the read was running are kept if they are newer.
   */
  async load(owner: string, remote: Remote | null) {
    const seq = ++this.loadSeq;
    if (this.pullTimer) {
      clearTimeout(this.pullTimer);
      this.pullTimer = null;
    }
    this.pullRetryMs = 1000;
    await this.flushDisk();
    const same = owner === this.owner;
    const knownCustomsBeforeLoad = new Set(
      [...this.customs.values()].filter((c) => c.owner === owner).map((c) => c.question.id)
    );
    const knownStacksBeforeLoad = new Set(
      [...this.stacks.values()].filter((s) => s.owner === owner).map((s) => s.stack.id)
    );
    this.owner = owner;
    this.remote = remote;
    const [stances, customs, stacks, snap, offset, persistent] = await Promise.all([
      this.store.loadStances(owner),
      this.store.loadCustoms(owner),
      this.store.loadStacks(owner),
      this.store.getKv<SocialSnapshot>(`snapshot:${owner}`),
      this.store.getKv<number>('clockOffset'),
      this.store.persistent(),
    ]);
    if (seq !== this.loadSeq || owner !== this.owner) return;
    // Keep anything added in this tab while reading disk, without resurrecting items deleted on disk.
    const merged = new Map<string, LocalStance>();
    for (const r of stances) merged.set(r.questionId, r);
    for (const r of this.rows.values()) if (r.owner === owner) merged.set(r.questionId, newer(merged.get(r.questionId), r));
    this.rows = merged;
    const mergedCustoms = new Map(customs.map((c) => [c.question.id, c]));
    for (const c of this.customs.values()) {
      if (c.owner === owner && !mergedCustoms.has(c.question.id) && !knownCustomsBeforeLoad.has(c.question.id)) {
        mergedCustoms.set(c.question.id, c);
      }
    }
    this.customs = mergedCustoms;
    const mergedStacks = new Map(stacks.map((s) => [s.stack.id, s]));
    for (const s of this.stacks.values()) {
      if (s.owner !== owner) continue;
      const disk = mergedStacks.get(s.stack.id);
      if (!disk && !knownStacksBeforeLoad.has(s.stack.id)) {
        mergedStacks.set(s.stack.id, s);
      } else if (disk && s.stack.updatedAt > disk.stack.updatedAt) {
        mergedStacks.set(s.stack.id, s);
      }
    }
    this.stacks = mergedStacks;
    this.snapshot = snap ?? (same ? this.snapshot : null);
    if (typeof offset === 'number') this.offset = offset;
    this.status.persistent = persistent;
    if (!same) {
      this.status.error = null;
      this.status.lastSyncedAt = snap?.pulledAt ?? null;
    }
    this.emit();
  }

  /** Re-reads disk after another tab changed it. */
  async reloadFromDisk() {
    await this.load(this.owner, this.remote);
  }

  /** Returns false (and stores nothing) for a pick the server would refuse. */
  setStance(questionId: string, choice: string | null): boolean {
    if (choice !== null && !isValidChoice(choice)) return false;
    if (this.queued) {
      this.queued.push(() => this.setStance(questionId, choice));
      return true;
    }
    const prev = this.rows.get(questionId);
    if (!prev && choice === null) return true;
    if (prev && prev.choice === choice) return true;
    const row: LocalStance = {
      owner: this.owner,
      questionId,
      choice,
      // Strictly increasing per question, so two quick taps never tie.
      at: Math.max(this.now(), (prev?.at ?? 0) + 1),
      // Account picks always wait for the server, even before the connection is attached.
      dirty: this.owner !== this.guestOwner,
    };
    this.rows.set(questionId, row);
    this.emit();
    void this.save(() => this.store.putStances([row]));
    this.schedulePush();
    return true;
  }

  /** Returns false for a malformed question (for example from a tampered link). */
  addCustom(question: StanceQuestion, source: LocalCustom['source']): boolean {
    if (!isValidCustomQuestion(question)) return false;
    if (this.queued) {
      this.queued.push(() => this.addCustom(question, source));
      return true;
    }
    if (this.customs.has(question.id)) return true;
    const row: LocalCustom = { owner: this.owner, question, source, dirty: source === 'mine' && this.owner !== this.guestOwner };
    this.customs.set(question.id, row);
    this.emit();
    void this.save(() => this.store.putCustoms([row]));
    if (row.dirty) this.schedulePush();
    return true;
  }

  isCustomDirty(qid: string): boolean {
    return Boolean(this.customs.get(qid)?.dirty);
  }

  removeLocalCustom(qid: string, opts?: { serverCascaded?: boolean }): boolean {
    if (this.queued) {
      this.queued.push(() => this.removeLocalCustom(qid, opts));
      return true;
    }
    const hadCustom = this.customs.delete(qid);
    let snapshotModified = false;
    if (this.snapshot?.customQuestions.some((q) => q.id === qid)) {
      this.snapshot = {
        ...this.snapshot,
        customQuestions: this.snapshot.customQuestions.filter((q) => q.id !== qid),
      };
      snapshotModified = true;
    }
    const updatedStacks: LocalStack[] = [];
    const deletedStackIds: string[] = [];
    for (const [sid, entry] of this.stacks) {
      if (!entry.stack.questionIds.includes(qid)) continue;
      const nextIds = entry.stack.questionIds.filter((id) => id !== qid);
      if (nextIds.length === 0) {
        this.stacks.delete(sid);
        deletedStackIds.push(sid);
      } else {
        const markDirty = opts?.serverCascaded ? entry.dirty : this.owner !== this.guestOwner;
        const updated: LocalStack = {
          owner: entry.owner,
          stack: { ...entry.stack, questionIds: nextIds, updatedAt: Date.now() },
          dirty: markDirty,
        };
        this.stacks.set(sid, updated);
        updatedStacks.push(updated);
      }
    }
    if (!hadCustom && !snapshotModified && !updatedStacks.length && !deletedStackIds.length) return false;
    const owner = this.owner;
    const snap = snapshotModified ? this.snapshot : null;
    this.emit();
    void this.save(async () => {
      await this.store.deleteCustoms(owner, [qid]);
      if (snap) await this.store.setKv(`snapshot:${owner}`, snap);
      if (updatedStacks.length) await this.store.putStacks(updatedStacks);
      if (deletedStackIds.length) await this.store.deleteStacks(owner, deletedStackIds);
    });
    return true;
  }

  upsertStack(stack: CustomStack): boolean {
    if (!isValidCustomStack(stack) || stack.questionIds.length < STACK_MIN_CARDS) return false;
    if (this.queued) {
      this.queued.push(() => this.upsertStack(stack));
      return true;
    }
    const clean: CustomStack = { ...stack, name: stack.name.trim() };
    const row: LocalStack = { owner: this.owner, stack: clean, dirty: this.owner !== this.guestOwner };
    this.stacks.set(clean.id, row);
    this.emit();
    void this.save(() => this.store.putStacks([row]));
    if (row.dirty) this.schedulePush();
    return true;
  }

  isStackDirty(sid: string): boolean {
    return Boolean(this.stacks.get(sid)?.dirty);
  }

  removeLocalStack(sid: string): boolean {
    if (this.queued) {
      this.queued.push(() => this.removeLocalStack(sid));
      return true;
    }
    if (!this.stacks.delete(sid)) return false;
    const owner = this.owner;
    this.emit();
    void this.save(() => this.store.deleteStacks(owner, [sid]));
    return true;
  }

  setOnline(online: boolean) {
    this.online = online;
    this.emit();
    if (online) void this.syncNow();
  }

  schedulePush(delay = 250) {
    if (!this.remote) return;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      void this.push();
    }, delay);
  }

  /** Sends every unconfirmed pick and question. Safe to call any time; runs never overlap. */
  async push(): Promise<void> {
    if (this.pushing) {
      this.pushAgain = true;
      return this.pushing;
    }
    this.pushing = this.runPush().finally(() => {
      this.pushing = null;
      if (this.pushAgain) {
        this.pushAgain = false;
        void this.push();
      }
    });
    return this.pushing;
  }

  private async runPush() {
    const remote = this.remote;
    const owner = this.owner;
    if (!remote || !this.online) return;
    const dirty = [...this.rows.values()].filter((r) => r.dirty);
    const dirtyCustoms = [...this.customs.values()].filter((c) => c.dirty);
    const dirtyStacks = [...this.stacks.values()].filter((s) => s.dirty);
    if (!dirty.length && !dirtyCustoms.length && !dirtyStacks.length) return;

    this.status.syncing = true;
    this.emit();
    let failed: unknown = null;
    try {
      // Picks first: a stuck question must never hold picks back.
      for (let i = 0; i < dirty.length; i += BATCH) {
        const batch = dirty.slice(i, i + BATCH);
        const confirmed = await remote.pushStances(
          batch.map((r) => ({ questionId: r.questionId, choice: r.choice, deleted: r.choice === null, at: r.at }))
        );
        if (this.owner !== owner) return;
        const byId = new Map(confirmed.map((s) => [s.questionId, s]));
        const confirms: Confirmation[] = [];
        const rejected: LocalStance[] = [];
        for (const sent of batch) {
          const server = byId.get(sent.questionId);
          if (!server) {
            rejected.push(sent);
            continue;
          }
          const c = { sentAt: sent.at, row: serverToLocal(owner, server) };
          confirms.push(c);
          const current = this.rows.get(sent.questionId);
          // The player changed this pick again while it was being sent: keep the newer one queued.
          if (current && (current.at === c.sentAt || current.at < c.row.at)) this.rows.set(sent.questionId, c.row);
        }
        // The server refused these rows outright; sending them again would fail forever.
        for (const r of rejected) if (this.rows.get(r.questionId)?.at === r.at) this.rows.delete(r.questionId);
        void this.save(async () => {
          await this.store.confirmStances(confirms);
          await this.store.deleteStances(rejected);
        });
        this.emit();
      }

      for (const c of dirtyCustoms) {
        try {
          await remote.pushCustomQuestion(c.question);
        } catch (e) {
          if (!(e instanceof PermanentError)) throw e;
          // The server will never take this question; keep it on this device only.
          console.error('Question refused by server', c.question.id, e);
          if (this.owner === owner && this.customs.has(c.question.id)) {
            const local = { ...c, source: 'imported' as const, dirty: false };
            this.customs.set(c.question.id, local);
            void this.save(() => this.store.putCustoms([local]));
          }
          continue;
        }
        if (this.owner !== owner) return;
        const now = this.customs.get(c.question.id);
        if (now) {
          const done = { ...now, dirty: false };
          this.customs.set(c.question.id, done);
          void this.save(() => this.store.putCustoms([done]));
        }
      }

      // Custom questions are always uploaded strictly before stacks that reference them.
      if (remote.pushStack) {
        for (const s of dirtyStacks) {
          if (s.stack.questionIds.length < STACK_MIN_CARDS) {
            continue;
          }
          try {
            await remote.pushStack(s.stack);
          } catch (e) {
            if (!(e instanceof PermanentError)) throw e;
            console.error('Stack refused by server', s.stack.id, e);
            if (this.owner === owner && this.stacks.has(s.stack.id)) {
              const local = { ...this.stacks.get(s.stack.id)!, dirty: false };
              this.stacks.set(s.stack.id, local);
              void this.save(() => this.store.putStacks([local]));
            }
            continue;
          }
          if (this.owner !== owner) return;
          const now = this.stacks.get(s.stack.id);
          if (now && now.stack.updatedAt === s.stack.updatedAt) {
            const done = { ...now, dirty: false };
            this.stacks.set(s.stack.id, done);
            void this.save(() => this.store.putStacks([done]));
          }
        }
      }
    } catch (e) {
      failed = e;
    }
    if (this.owner === owner) {
      if (failed) {
        this.status.error = failed instanceof Error ? failed.message : 'Sync failed';
        const wait = this.retryMs;
        this.retryMs = Math.min(this.retryMs * 2, 60_000);
        this.schedulePush(wait);
      } else {
        this.status.error = null;
        this.status.lastSyncedAt = Date.now();
        this.retryMs = 1000;
      }
    }
    this.status.syncing = false;
    this.emit();
  }

  schedulePull(delay = 250) {
    if (!this.remote || !this.online) return;
    if (this.pullTimer) clearTimeout(this.pullTimer);
    this.pullTimer = setTimeout(() => {
      this.pullTimer = null;
      void this.pull();
    }, delay);
  }

  /** Fetches the server copy of this player's picks, friends and questions. */
  async pull(): Promise<void> {
    if (this.pullTimer) {
      clearTimeout(this.pullTimer);
      this.pullTimer = null;
    }
    if (this.pulling) {
      this.pullAgain = true;
      return this.pulling;
    }
    this.pulling = this.runPull().finally(() => {
      this.pulling = null;
      if (this.pullAgain) {
        this.pullAgain = false;
        void this.pull();
      }
    });
    return this.pulling;
  }

  private async runPull() {
    const remote = this.remote;
    const owner = this.owner;
    if (!remote || !this.online) return;
    // What this tab held when the request went out, so rows that change meanwhile are left alone.
    const before = new Map([...this.rows.values()].map((r) => [r.questionId, { at: r.at, dirty: r.dirty }]));
    const beforeCustoms = new Set(
      [...this.customs.values()].filter((c) => c.source === 'mine' && !c.dirty).map((c) => c.question.id)
    );
    const beforeStacks = new Set(
      [...this.stacks.values()].filter((s) => !s.dirty).map((s) => s.stack.id)
    );
    this.status.syncing = true;
    this.emit();
    try {
      const [own, social, serverStacks] = await Promise.all([
        remote.pullOwnStances(),
        remote.pullSocial(),
        remote.pullOwnStacks ? remote.pullOwnStacks() : Promise.resolve(null),
      ]);
      debug('pulled', own.length, 'picks,', social.friends.map((f) => `${f.profile.handle}:${f.status}`).join(' '));
      if (this.owner !== owner) return;

      const seen = new Set<string>();
      const fromServer: LocalStance[] = [];
      for (const s of own) {
        seen.add(s.questionId);
        const server = serverToLocal(owner, s);
        fromServer.push(server);
        const local = this.rows.get(s.questionId);
        if (!local || (!local.dirty && server.at > local.at)) this.rows.set(s.questionId, server);
      }
      // Confirmed picks the server no longer has were removed there (account reset). Only rows
      // unchanged since the request went out are dropped.
      const gone: LocalStance[] = [];
      for (const r of this.rows.values()) {
        const b = before.get(r.questionId);
        if (!seen.has(r.questionId) && b && !b.dirty && !r.dirty && b.at === r.at) gone.push(r);
      }
      gone.forEach((r) => this.rows.delete(r.questionId));

      // Questions the server has are confirmed.
      const seenCustoms = new Set(social.customQuestions.map((q) => q.id));
      for (const q of social.customQuestions) {
        const c = this.customs.get(q.id);
        if (c?.dirty) {
          const done = { ...c, dirty: false };
          this.customs.set(q.id, done);
          void this.save(() => this.store.putCustoms([done]), false);
        }
      }
      const goneCustomIds: string[] = [];
      for (const id of beforeCustoms) {
        if (seenCustoms.has(id)) continue;
        const cur = this.customs.get(id);
        if (cur && !cur.dirty) {
          goneCustomIds.push(id);
          this.customs.delete(id);
        }
      }

      const putStackRows: LocalStack[] = [];
      const goneStackIds: string[] = [];
      if (serverStacks) {
        const seenStacks = new Set<string>();
        for (const s of serverStacks) {
          seenStacks.add(s.id);
          const local = this.stacks.get(s.id);
          const sameStampChanged =
            s.updatedAt === local?.stack.updatedAt &&
            (s.name !== local.stack.name ||
              s.questionIds.length !== local.stack.questionIds.length ||
              s.questionIds.some((id, idx) => id !== local.stack.questionIds[idx]));
          if (!local || (!local.dirty && (s.updatedAt > local.stack.updatedAt || sameStampChanged))) {
            const row: LocalStack = { owner, stack: s, dirty: false };
            this.stacks.set(s.id, row);
            putStackRows.push(row);
          }
        }
        for (const id of beforeStacks) {
          if (seenStacks.has(id)) continue;
          const cur = this.stacks.get(id);
          if (cur && !cur.dirty) {
            goneStackIds.push(id);
            this.stacks.delete(id);
          }
        }
      }

      this.snapshot = { ...social, pulledAt: Date.now() };
      const snap = this.snapshot;
      void this.save(async () => {
        await this.store.applyServerStances(fromServer);
        await this.store.deleteStances(gone);
        if (goneCustomIds.length) await this.store.deleteCustoms(owner, goneCustomIds);
        if (putStackRows.length) await this.store.putStacks(putStackRows);
        if (goneStackIds.length) await this.store.deleteStacks(owner, goneStackIds);
        await this.store.setKv(`snapshot:${owner}`, snap);
      });
      this.status.error = null;
      this.status.lastSyncedAt = Date.now();
      this.pullRetryMs = 1000;
    } catch (e) {
      debug('pull failed', (e as Error).message);
      this.status.error = e instanceof Error ? e.message : 'Sync failed';
      if (this.owner === owner && this.online && this.remote === remote) {
        const wait = this.pullRetryMs;
        this.pullRetryMs = Math.min(this.pullRetryMs * 2, 60_000);
        this.schedulePull(wait);
      }
    } finally {
      this.status.syncing = false;
      this.emit();
    }
  }

  /** Measures how far this device's clock is from the server's. */
  async syncClock() {
    const remote = this.remote;
    if (!remote || !this.online) return;
    try {
      const t0 = Date.now();
      const server = await remote.serverNow();
      const t1 = Date.now();
      this.offset = Math.round(server - (t0 + t1) / 2);
      void this.save(() => this.store.setKv('clockOffset', this.offset), false);
    } catch {
      // Keep the last known offset.
    }
  }

  /** Clock, then push, then pull, so the pull sees this device's latest picks. */
  async syncNow() {
    await this.syncClock();
    await this.push();
    await this.pull();
  }

  /**
   * Switches to another player (or the guest). Taps made during the switch are held and
   * applied to the new player afterwards, so none land on the wrong player or get wiped.
   */
  async switchOwner(owner: string, remote: Remote | null, opts: { adoptGuest?: boolean } = {}) {
    this.queued ??= [];
    try {
      await this.flushDisk();
      if (opts.adoptGuest) await this.adoptGuestData(owner);
      await this.load(owner, remote);
    } finally {
      const run = this.queued ?? [];
      this.queued = null;
      run.forEach((fn) => fn());
    }
  }

  /** Unsent picks, questions, and stacks for the current player, read from disk (covers other tabs). */
  async pendingOnDisk() {
    await this.flushDisk();
    const [rows, customs, stacks] = await Promise.all([
      this.store.loadStances(this.owner),
      this.store.loadCustoms(this.owner),
      this.store.loadStacks(this.owner),
    ]);
    return rows.filter((r) => r.dirty).length + customs.filter((c) => c.dirty).length + stacks.filter((s) => s.dirty).length;
  }

  /**
   * Moves picks made before signing in onto the account. Each one is queued as unconfirmed,
   * so the server keeps whichever pick is newer if the account already answered that question.
   */
  async adoptGuestData(owner: string) {
    await this.flushDisk();
    const [guestRows, guestCustoms, guestStacks] = await Promise.all([
      this.store.loadStances(this.guestOwner),
      this.store.loadCustoms(this.guestOwner),
      this.store.loadStacks(this.guestOwner),
    ]);
    const moved = guestRows.filter((g) => g.choice !== null).map((g) => ({ ...g, owner, dirty: true }));
    const movedCustoms = guestCustoms.map((c) => ({ ...c, owner, dirty: c.source === 'mine' }));
    const movedStacks = guestStacks.map((s) => ({ ...s, owner, dirty: true }));
    // putStances never replaces a newer account pick already on this device.
    await this.store.putStances(moved);
    await this.store.putCustoms(movedCustoms);
    await this.store.putStacks(movedStacks);
    // Remove exactly what was moved; a guest pick made meanwhile in another tab stays put.
    await this.store.deleteStances(guestRows);
    await this.store.deleteCustoms(this.guestOwner, guestCustoms.map((c) => c.question.id));
    await this.store.deleteStacks(this.guestOwner, guestStacks.map((s) => s.stack.id));
    return moved.length;
  }

  pendingCount() {
    return this.status.pending;
  }
}
