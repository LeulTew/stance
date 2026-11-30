import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATEGORY_TOTALS, QUESTION_META } from '../convex/questionMeta';
import { QUESTION_ID as CONVEX_QUESTION_ID } from '../convex/rules';
import packsData from '../src/data/packs.json';
import questionsData from '../src/data/questions.json';
import { optionArt } from '../src/lib/art';
import { QUESTION_ID as CLIENT_QUESTION_ID } from '../src/lib/validate';
import { CATEGORY_ORDER, TONES } from '../src/theme/palette';
import type { CuratedPack, StanceQuestion } from '../src/types/stance';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const questions = questionsData as StanceQuestion[];
const packs = packsData as CuratedPack[];

describe('expanded question bank & curated packs', () => {
  it('validates all 192 questions, IDs, categories, and Convex metadata parity', () => {
    expect(questions).toHaveLength(192);

    const counts: Record<string, number> = {};
    for (const q of questions) {
      expect(CLIENT_QUESTION_ID.test(q.id)).toBe(true);
      expect(CONVEX_QUESTION_ID.test(q.id)).toBe(true);
      expect(CATEGORY_ORDER).toContain(q.category);
      expect(Object.hasOwn(TONES, q.category)).toBe(true);
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.options.length).toBeLessThanOrEqual(8);
      expect(QUESTION_META[q.id]).toEqual({
        category: q.category,
        question: q.question,
      });
      counts[q.category] = (counts[q.category] ?? 0) + 1;
    }

    expect(CATEGORY_TOTALS).toEqual(counts);
  });

  it('includes Ethio & Habesha topics cleanly in Amharic, Spidey, Tech, Gaming, and Anime', () => {
    const ethio = questions.filter((q) => q.category === 'Ethio & Habesha');
    const tech = questions.filter((q) => q.category === 'Tech');
    const gaming = questions.filter((q) => q.category === 'Gaming');
    const anime = questions.filter((q) => q.category === 'Anime & Cartoons');
    const spidey = questions.filter((q) => /spidey|spider|peter parker|gwen stacy|symbiote|web shooters/i.test(q.question));
    const amharic = questions.filter((q) => /[\u1200-\u137F]/.test(q.question) || q.options.some((o) => /[\u1200-\u137F]/.test(o)));

    expect(ethio.length).toBeGreaterThanOrEqual(28);
    expect(tech.length).toBeGreaterThanOrEqual(20);
    expect(gaming.length).toBeGreaterThanOrEqual(22);
    expect(anime.length).toBeGreaterThanOrEqual(28);
    expect(spidey.length).toBeGreaterThanOrEqual(7);
    expect(amharic.length).toBe(ethio.length);
    for (const q of ethio) {
      expect(q.question, `${q.id} question should contain Amharic`).toMatch(/[\u1200-\u137F]/);
      for (const opt of q.options) {
        expect(opt, `${q.id} option "${opt}" should contain Amharic`).toMatch(/[\u1200-\u137F]/);
      }
    }

    const byId = new Map(questions.map((q) => [q.id, q]));
    expect(optionArt(byId.get('Q144')!)[0]).toBe('/assets/items/doro-wat.png');
    expect(optionArt(byId.get('Q151')!)).toEqual(['/assets/items/white-teff-injera.png', '/assets/items/pure-teff-injera.png']);
  });

  it('resolves existing sticker artwork files on disk for every new option (Q107-Q142)', () => {
    for (const q of questions.slice(106)) {
      const arts = optionArt(q);
      expect(arts).toHaveLength(q.options.length);
      for (const src of arts) {
        expect(src).not.toBeNull();
        const diskPath = path.join(PUBLIC_DIR, src!.replace(/^\//, ''));
        expect(fs.existsSync(diskPath), `Missing sticker asset ${diskPath} for ${q.id}`).toBe(true);
      }
    }
  });

  it('validates all 11 default curated packs resolve to known questions cleanly', () => {
    expect(packs.map((p) => p.id)).toEqual([
      'quick-15',
      'closest-friends',
      'fandom-anime',
      '2am-chaos',
      'ethio-vibes',
      'ethio-buna-to-bole',
      'spidey-verse',
      'tech-wars',
      'code-webs-shonen',
      'gaming-arena',
      'anime-vault',
    ]);
    const validIds = new Set(questions.map((q) => q.id));
    for (const pack of packs) {
      expect(pack.questionIds.length).toBeGreaterThanOrEqual(10);
      for (const qid of pack.questionIds) {
        expect(validIds.has(qid)).toBe(true);
      }
    }
  });
});
