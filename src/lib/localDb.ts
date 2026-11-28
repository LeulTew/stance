import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { CustomStack, FriendRecord, StanceQuestion, UserProfile } from '../types/stance';

/** One pick on this device. `choice: null` is a removed pick that still has to reach the server. */
export interface LocalStance {
  owner: string;
  questionId: string;
  choice: string | null;
  /** When the player made this pick, in ms of server time. Newest pick wins across devices. */
  at: number;
  /** True until the server has confirmed this exact pick. */
  dirty: boolean;
}

export interface LocalCustom {
  owner: string;
  question: StanceQuestion;
  /** 'mine' rows are uploaded; 'imported' rows came from a challenge link and stay on this device. */
  source: 'mine' | 'imported';
  dirty: boolean;
}

export interface LocalStack {
  owner: string;
  stack: CustomStack;
  dirty: boolean;
}

export interface SocialSnapshot {
  profile: UserProfile | null;
  friends: FriendRecord[];
  customQuestions: StanceQuestion[];
  pulledAt: number;
}

/** A server confirmation of a pick this device sent with time `sentAt`. */
export interface Confirmation {
  sentAt: number;
  row: LocalStance;
}

interface StanceDB extends DBSchema {
  stances: { key: [string, string]; value: LocalStance; indexes: { byOwner: string } };
  customs: { key: [string, string]; value: LocalCustom & { id: string }; indexes: { byOwner: string } };
  stacks: { key: [string, string]; value: LocalStack & { id: string }; indexes: { byOwner: string } };
  kv: { key: string; value: unknown };
}

export const GUEST = 'guest';
const DB_NAME = 'stance';
const DB_VERSION = 2;

/**
 * Device storage. Every stance write is guarded inside one transaction so that a write based on
 * stale data (another tab, a slow request) can never replace a newer pick on disk.
 */
export interface LocalStore {
  /** False when IndexedDB is unavailable and data only lives until the tab closes. */
  persistent(): Promise<boolean>;
  loadStances(owner: string): Promise<LocalStance[]>;
  /** Writes each row unless disk already has a newer pick for that question. */
  putStances(rows: LocalStance[]): Promise<void>;
  /** Applies server confirmations only where disk still holds the pick that was sent (or older). */
  confirmStances(confirms: Confirmation[]): Promise<void>;
  /** Replaces rows with server rows unless disk holds an unsent pick or a newer one. */
  applyServerStances(rows: LocalStance[]): Promise<void>;
  /** Deletes rows that are still exactly as given (same time and same sent state). */
  deleteStances(rows: Array<Pick<LocalStance, 'owner' | 'questionId' | 'at' | 'dirty'>>): Promise<void>;
  loadCustoms(owner: string): Promise<LocalCustom[]>;
  putCustoms(rows: LocalCustom[]): Promise<void>;
  deleteCustoms(owner: string, ids: string[]): Promise<void>;
  loadStacks(owner: string): Promise<LocalStack[]>;
  putStacks(rows: LocalStack[]): Promise<void>;
  deleteStacks(owner: string, ids: string[]): Promise<void>;
  getKv<T>(key: string): Promise<T | undefined>;
  setKv(key: string, value: unknown): Promise<void>;
  /** With keepUnsent, picks and questions not yet on the server stay for the next sign-in. */
  clearOwner(owner: string, opts?: { keepUnsent?: boolean }): Promise<void>;
}

/** The single rule every stance write follows. Returns the row disk should hold. */
export function resolveWrite(existing: LocalStance | undefined, incoming: LocalStance, mode: 'put' | 'server'): LocalStance {
  if (!existing) return incoming;
  if (mode === 'server') {
    if (existing.dirty) return existing;
    return incoming.at > existing.at ? incoming : existing;
  }
  if (incoming.at > existing.at) return incoming;
  // Same pick seen again: a confirmed copy beats an unsent one.
  if (incoming.at === existing.at && !incoming.dirty) return incoming;
  return existing;
}

export function resolveConfirm(existing: LocalStance | undefined, c: Confirmation): LocalStance | undefined {
  if (!existing) return undefined;
  if (existing.at === c.sentAt || existing.at < c.row.at) return c.row;
  return existing;
}

/** Same contract as the IndexedDB store, kept in memory. Used when IndexedDB will not open, and in tests. */
export function openMemoryStore(): LocalStore {
  const stances = new Map<string, LocalStance>();
  const customs = new Map<string, LocalCustom>();
  const stacks = new Map<string, LocalStack>();
  const kv = new Map<string, unknown>();
  const k = (owner: string, id: string) => `${owner}\u0000${id}`;
  const clone = <T,>(v: T): T => (v === undefined ? v : structuredClone(v));
  return {
    async persistent() {
      return false;
    },
    async loadStances(owner) {
      return [...stances.values()].filter((r) => r.owner === owner).map(clone);
    },
    async putStances(rows) {
      for (const r of rows) stances.set(k(r.owner, r.questionId), resolveWrite(stances.get(k(r.owner, r.questionId)), clone(r), 'put'));
    },
    async confirmStances(confirms) {
      for (const c of confirms) {
        const key = k(c.row.owner, c.row.questionId);
        const next = resolveConfirm(stances.get(key), c);
        if (next) stances.set(key, clone(next));
      }
    },
    async applyServerStances(rows) {
      for (const r of rows) stances.set(k(r.owner, r.questionId), resolveWrite(stances.get(k(r.owner, r.questionId)), clone(r), 'server'));
    },
    async deleteStances(rows) {
      for (const r of rows) {
        const key = k(r.owner, r.questionId);
        const cur = stances.get(key);
        if (cur && cur.dirty === r.dirty && cur.at === r.at) stances.delete(key);
      }
    },
    async loadCustoms(owner) {
      return [...customs.values()].filter((c) => c.owner === owner).map(clone);
    },
    async putCustoms(rows) {
      for (const r of rows) customs.set(k(r.owner, r.question.id), clone(r));
    },
    async deleteCustoms(owner, ids) {
      for (const id of ids) customs.delete(k(owner, id));
    },
    async loadStacks(owner) {
      return [...stacks.values()].filter((s) => s.owner === owner).map(clone);
    },
    async putStacks(rows) {
      for (const r of rows) stacks.set(k(r.owner, r.stack.id), clone(r));
    },
    async deleteStacks(owner, ids) {
      for (const id of ids) stacks.delete(k(owner, id));
    },
    async getKv<T>(key: string) {
      return clone(kv.get(key)) as T | undefined;
    },
    async setKv(key, value) {
      kv.set(key, clone(value));
    },
    async clearOwner(owner, opts) {
      for (const [key, r] of stances) if (r.owner === owner && !(opts?.keepUnsent && r.dirty)) stances.delete(key);
      for (const [key, c] of customs) if (c.owner === owner && !(opts?.keepUnsent && c.dirty)) customs.delete(key);
      for (const [key, s] of stacks) if (s.owner === owner && !(opts?.keepUnsent && s.dirty)) stacks.delete(key);
      kv.delete(`snapshot:${owner}`);
    },
  };
}

function openIdbStore(name: string): LocalStore {
  let dbp: Promise<IDBPDatabase<StanceDB>> | null = null;
  let openedDb: IDBPDatabase<StanceDB> | null = null;
  const db = () =>
    (dbp ??= openDB<StanceDB>(name, DB_VERSION, {
      upgrade(d, oldVersion) {
        if (oldVersion < 1) {
          d.createObjectStore('stances', { keyPath: ['owner', 'questionId'] }).createIndex('byOwner', 'owner');
          d.createObjectStore('customs', { keyPath: ['owner', 'id'] }).createIndex('byOwner', 'owner');
          d.createObjectStore('kv');
        }
        if (oldVersion < 2 && !d.objectStoreNames.contains('stacks')) {
          d.createObjectStore('stacks', { keyPath: ['owner', 'id'] }).createIndex('byOwner', 'owner');
        }
      },
      blocking() {
        openedDb?.close();
        openedDb = null;
        dbp = null;
      },
      terminated() {
        openedDb = null;
        dbp = null;
      },
    }).then((d) => {
      openedDb = d;
      return d;
    }));

  /** Reads and rewrites rows in one transaction so no other tab can write in between. */
  async function guarded<T extends { owner: string; questionId: string }>(items: T[], decide: (existing: LocalStance | undefined, item: T) => LocalStance | undefined | null) {
    if (!items.length) return;
    const tx = (await db()).transaction('stances', 'readwrite');
    await Promise.all([
      ...items.map(async (item) => {
        const existing = await tx.store.get([item.owner, item.questionId]);
        const next = decide(existing, item);
        if (next === null) await tx.store.delete([item.owner, item.questionId]);
        else if (next && next !== existing) await tx.store.put(next);
      }),
      tx.done,
    ]);
  }

  return {
    async persistent() {
      await db();
      return true;
    },
    async loadStances(owner) {
      return (await db()).getAllFromIndex('stances', 'byOwner', owner);
    },
    putStances: (rows) => guarded(rows, (e, r) => resolveWrite(e, r, 'put')),
    applyServerStances: (rows) => guarded(rows, (e, r) => resolveWrite(e, r, 'server')),
    confirmStances: (confirms) =>
      guarded(
        confirms.map((c) => ({ ...c, owner: c.row.owner, questionId: c.row.questionId })),
        (e, c) => resolveConfirm(e, c)
      ),
    deleteStances: (rows) => guarded(rows, (e, r) => (e && e.dirty === r.dirty && e.at === r.at ? null : e)),
    async loadCustoms(owner) {
      const rows = await (await db()).getAllFromIndex('customs', 'byOwner', owner);
      return rows.map(({ id: _id, ...rest }) => rest);
    },
    async putCustoms(rows) {
      if (!rows.length) return;
      const tx = (await db()).transaction('customs', 'readwrite');
      await Promise.all([...rows.map((r) => tx.store.put({ ...r, id: r.question.id })), tx.done]);
    },
    async deleteCustoms(owner, ids) {
      if (!ids.length) return;
      const tx = (await db()).transaction('customs', 'readwrite');
      await Promise.all([...ids.map((id) => tx.store.delete([owner, id])), tx.done]);
    },
    async loadStacks(owner) {
      const rows = await (await db()).getAllFromIndex('stacks', 'byOwner', owner);
      return rows.map(({ id: _id, ...rest }) => rest);
    },
    async putStacks(rows) {
      if (!rows.length) return;
      const tx = (await db()).transaction('stacks', 'readwrite');
      await Promise.all([...rows.map((r) => tx.store.put({ ...r, id: r.stack.id })), tx.done]);
    },
    async deleteStacks(owner, ids) {
      if (!ids.length) return;
      const tx = (await db()).transaction('stacks', 'readwrite');
      await Promise.all([...ids.map((id) => tx.store.delete([owner, id])), tx.done]);
    },
    async getKv<T>(key: string) {
      return (await (await db()).get('kv', key)) as T | undefined;
    },
    async setKv(key, value) {
      await (await db()).put('kv', value, key);
    },
    async clearOwner(owner, opts) {
      const d = await db();
      const tx = d.transaction(['stances', 'customs', 'stacks', 'kv'], 'readwrite');
      const s = tx.objectStore('stances');
      const c = tx.objectStore('customs');
      const st = tx.objectStore('stacks');
      const keep = Boolean(opts?.keepUnsent);
      const sr = await s.index('byOwner').getAll(owner);
      const cr = await c.index('byOwner').getAll(owner);
      const str = await st.index('byOwner').getAll(owner);
      await Promise.all([
        ...sr.filter((r) => !(keep && r.dirty)).map((r) => s.delete([r.owner, r.questionId])),
        ...cr.filter((r) => !(keep && r.dirty)).map((r) => c.delete([r.owner, r.id])),
        ...str.filter((r) => !(keep && r.dirty)).map((r) => st.delete([r.owner, r.id])),
        tx.objectStore('kv').delete(`snapshot:${owner}`),
        tx.done,
      ]);
    },
  };
}

/**
 * IndexedDB when it works. If it will not open (blocked storage, some private modes, a broken
 * database) the app keeps running on memory and `persistent()` reports false.
 */
export function openLocalStore(name = DB_NAME): LocalStore {
  const idb = openIdbStore(name);
  const mem = openMemoryStore();
  let pick: Promise<LocalStore> | null = null;
  const use = () =>
    (pick ??= (async () => {
      if (typeof indexedDB === 'undefined') return mem;
      try {
        await idb.persistent();
        return idb;
      } catch (e) {
        console.error('IndexedDB unavailable, keeping data in memory', e);
        return mem;
      }
    })());
  return {
    persistent: async () => (await use()) === idb,
    loadStances: async (o) => (await use()).loadStances(o),
    putStances: async (r) => (await use()).putStances(r),
    confirmStances: async (c) => (await use()).confirmStances(c),
    applyServerStances: async (r) => (await use()).applyServerStances(r),
    deleteStances: async (r) => (await use()).deleteStances(r),
    loadCustoms: async (o) => (await use()).loadCustoms(o),
    putCustoms: async (r) => (await use()).putCustoms(r),
    deleteCustoms: async (o, ids) => (await use()).deleteCustoms(o, ids),
    loadStacks: async (o) => (await use()).loadStacks(o),
    putStacks: async (r) => (await use()).putStacks(r),
    deleteStacks: async (o, ids) => (await use()).deleteStacks(o, ids),
    getKv: async <T,>(k: string) => (await use()).getKv<T>(k),
    setKv: async (k, v) => (await use()).setKv(k, v),
    clearOwner: async (o, opts) => (await use()).clearOwner(o, opts),
  };
}
