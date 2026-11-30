import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BADGE_CHOICES,
  CREATOR_STICKER_GROUPS,
  badgeArt,
  centerArt,
  optionArt,
  resolveArtToken,
} from '../src/lib/art';
import {
  clearCreateDraft,
  draftStorageKey,
  loadCreateDraft,
  saveCreateDraft,
  type CreateDraft,
} from '../src/lib/createDraft';
import { CREATE_SPARKS } from '../src/lib/createSparks';
import { firstGrapheme } from '../src/lib/format';
import { bootRuntime, resetRuntimeForTests } from '../src/lib/runtime';
import type { StanceQuestion } from '../types/stance';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

function createStorageMock(map: Map<string, string>) {
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
  };
}

function makeCustomQuestion(overrides: Partial<StanceQuestion> = {}): StanceQuestion {
  return {
    id: 'C_TEST_1',
    question: 'pizza or burger',
    category: 'Food & Drinks',
    audienceRaw: 'everyone',
    audienceTags: ['everyone'],
    heatLevel: 'Chill',
    options: ['Pizza', 'Burger'],
    allowBoth: false,
    allowNeither: false,
    visualAssetConcept: 'custom',
    isCustom: true,
    ...overrides,
  };
}

describe('resolveArtToken & curated assets', () => {
  it('rejects traversal, URLs, empty, and malformed tokens while accepting legacy badges and valid tokens', () => {
    expect(resolveArtToken('')).toBeNull();
    expect(resolveArtToken(null)).toBeNull();
    expect(resolveArtToken(undefined)).toBeNull();
    expect(resolveArtToken('../secret')).toBeNull();
    expect(resolveArtToken('obj:../secret')).toBeNull();
    expect(resolveArtToken('item:foo/bar')).toBeNull();
    expect(resolveArtToken('https://example.com/a.png')).toBeNull();
    expect(resolveArtToken('http://localhost/a.png')).toBeNull();
    expect(resolveArtToken('data:image/png;base64,AAAA')).toBeNull();
    expect(resolveArtToken('obj:Fire')).toBeNull();
    expect(resolveArtToken('unknown-badge')).toBeNull();

    for (const badge of BADGE_CHOICES) {
      expect(resolveArtToken(badge)).toBe(badgeArt(badge));
    }

    expect(resolveArtToken('obj:fire')).toBe('/assets/obj/fire.png');
    expect(resolveArtToken('item:pizza')).toBe('/assets/items/pizza.png');
  });

  it('verifies every token in CREATOR_STICKER_GROUPS and CREATE_SPARKS maps to an existing asset file', () => {
    const allStickers = CREATOR_STICKER_GROUPS.flatMap((g) => g.items);
    expect(CREATOR_STICKER_GROUPS).toHaveLength(4);
    expect(allStickers.length).toBeGreaterThanOrEqual(32);
    expect(allStickers.length).toBeLessThanOrEqual(36);

    for (const entry of allStickers) {
      const resolved = resolveArtToken(entry.token);
      expect(resolved).toBe(entry.src);
      expect(resolved).not.toBeNull();
      const diskPath = path.join(PUBLIC_DIR, resolved!.replace(/^\//, ''));
      expect(fs.existsSync(diskPath), `Missing asset file for ${entry.token}: ${diskPath}`).toBe(true);
    }

    expect(CREATE_SPARKS).toHaveLength(6);
    for (const spark of CREATE_SPARKS) {
      for (const token of spark.optionArtIds) {
        const resolved = resolveArtToken(token);
        expect(resolved, `Spark ${spark.id} has invalid token ${token}`).not.toBeNull();
        const diskPath = path.join(PUBLIC_DIR, resolved!.replace(/^\//, ''));
        expect(fs.existsSync(diskPath), `Missing spark asset for ${token}: ${diskPath}`).toBe(true);
      }
    }
  });
});

describe('custom question optionArt & centerArt', () => {
  it('never duplicates customImageUrl into optionArt and resolves optionArtIds cleanly', () => {
    const dataUrl = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const withCustomImg = makeCustomQuestion({
      customImageUrl: dataUrl,
      visualBadgeId: 'fire',
    });

    expect(optionArt(withCustomImg)).toEqual([null, null]);
    expect(centerArt(withCustomImg)).toBe(dataUrl);

    const withBoth = makeCustomQuestion({
      customImageUrl: dataUrl,
      optionArtIds: ['item:pizza', 'item:burger'],
    });
    expect(optionArt(withBoth)).toEqual(['/assets/items/pizza.png', '/assets/items/burger.png']);
    expect(centerArt(withBoth)).toBe(dataUrl);
  });

  it('returns null centerArt when optionArtIds has stickers and no customImageUrl', () => {
    const withOptionStickers = makeCustomQuestion({
      visualBadgeId: 'fire',
      optionArtIds: ['item:dog', 'item:cat'],
    });
    expect(optionArt(withOptionStickers)).toEqual(['/assets/items/dog.png', '/assets/items/cat.png']);
    expect(centerArt(withOptionStickers)).toBeNull();

    const withOneSticker = makeCustomQuestion({
      visualBadgeId: 'crown',
      optionArtIds: [null, 'obj:rocket'],
    });
    expect(optionArt(withOneSticker)).toEqual([null, '/assets/obj/rocket.png']);
    expect(centerArt(withOneSticker)).toBeNull();

    const badgeOnly = makeCustomQuestion({
      visualBadgeId: 'crown',
      optionArtIds: [null, null],
    });
    expect(centerArt(badgeOnly)).toBe('/assets/obj/crown.png');
  });

  it('prefers optionImages[i] over optionArtIds[i] and clears centerArt when optionImages has an entry', () => {
    const sidePhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
    const withSideImages = makeCustomQuestion({
      visualBadgeId: 'fire',
      optionArtIds: ['item:pizza', 'item:burger'],
      optionImages: [sidePhoto, null],
    });

    expect(optionArt(withSideImages)).toEqual([sidePhoto, '/assets/items/burger.png']);
    expect(centerArt(withSideImages)).toBeNull();

    const sideImagesOnly = makeCustomQuestion({
      visualBadgeId: 'crown',
      optionImages: [null, sidePhoto],
    });
    expect(optionArt(sideImagesOnly)).toEqual([null, sidePhoto]);
    expect(centerArt(sideImagesOnly)).toBeNull();
  });
});

describe('createDraft persistence & scoping', () => {
  let sessionMap: Map<string, string>;

  beforeEach(() => {
    sessionMap = new Map();
    resetRuntimeForTests();
    vi.stubGlobal('sessionStorage', createStorageMock(sessionMap));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetRuntimeForTests();
  });

  it('saves, loads, and clears drafts in sessionStorage scoped to runtime namespace', () => {
    expect(draftStorageKey()).toBe('stance_create_draft:web');

    const draft: CreateDraft = {
      text: 'late night snack pizza or burger',
      opts: ['Pizza', 'Burger'],
      both: true,
      neither: false,
      cat: 'Food & Drinks',
      heat: 'Chill',
      badge: 'fire',
      optionArtIds: ['item:pizza', 'item:burger'],
      myPick: 'Pizza',
    };

    saveCreateDraft(draft);
    expect(loadCreateDraft()).toEqual(draft);
    expect(sessionMap.has('stance_create_draft:web')).toBe(true);

    // Boot TMA runtime for user 42 -> isolated namespace key
    vi.stubGlobal('location', { hash: '', search: '?tgWebAppData=user%3D%7B%22id%22%3A42%7D' });
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0' });
    vi.stubGlobal('document', { referrer: '', documentElement: { dataset: {} } });
    bootRuntime();

    expect(draftStorageKey()).toBe('stance_create_draft:tma:42');
    expect(loadCreateDraft()).toBeNull();

    saveCreateDraft({ ...draft, text: 'tma draft' });
    expect(loadCreateDraft()?.text).toBe('tma draft');

    clearCreateDraft();
    expect(loadCreateDraft()).toBeNull();
    expect(sessionMap.has('stance_create_draft:web')).toBe(true);
  });

  it('falls back safely on corrupted JSON and strips invalid tokens or base64 blobs', () => {
    sessionMap.set(draftStorageKey(), '{corrupted json');
    expect(loadCreateDraft()).toBeNull();

    sessionMap.set(draftStorageKey(), JSON.stringify({ nope: true }));
    expect(loadCreateDraft()).toBeNull();

    const bogusDraft = {
      text: 'pizza or burger',
      opts: ['Pizza', 'Burger'],
      both: false,
      neither: false,
      cat: 'NotACategory',
      heat: 'Nuclear',
      badge: 'data:image/png;base64,AAAA',
      optionArtIds: ['item:pizza', 'data:image/jpeg;base64,BBBB', '../bad'],
      myPick: 'data:image/png;base64,CCCC',
      customImageUrl: 'data:image/png;base64,DDDD',
    } as unknown as CreateDraft;

    saveCreateDraft(bogusDraft);
    const storedRaw = sessionMap.get(draftStorageKey()) ?? '';
    expect(storedRaw).not.toContain('data:image/');
    expect(storedRaw).not.toContain('customImageUrl');

    expect(loadCreateDraft()).toEqual({
      text: 'pizza or burger',
      opts: ['Pizza', 'Burger'],
      both: false,
      neither: false,
      cat: 'Custom',
      heat: 'Debate',
      badge: 'obj:fire',
      optionArtIds: ['item:pizza', null, null],
      myPick: null,
    });
  });
});

describe('firstGrapheme surrogate safety', () => {
  it('never produces replacement character U+FFFD for multi-codepoint emoji labels', () => {
    const result = firstGrapheme('👩🏽💻 Coding');
    expect(result).not.toContain('\uFFFD');
    expect(result).toBe('👩🏽');

    const zwj = firstGrapheme('👩🏽‍💻 Coding');
    expect(zwj).not.toContain('\uFFFD');
    expect(zwj).toBe('👩🏽‍💻');
  });
});
