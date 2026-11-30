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
  it('validates all 166 questions, IDs, categories, and Convex metadata parity', () => {
    expect(questions).toHaveLength(166);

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

  it('includes Ethio & Habesha topics, mixed Amharic prompts, Spidey, and expanded Tech', () => {
    const ethio = questions.filter((q) => q.category === 'Ethio & Habesha');
    const tech = questions.filter((q) => q.category === 'Tech & Gaming');
    const spidey = questions.filter((q) => /spidey|spider|peter parker|gwen stacy|symbiote|web shooters/i.test(q.question));
    const amharic = questions.filter((q) => /[\u1200-\u137F]/.test(q.question) || q.options.some((o) => /[\u1200-\u137F]/.test(o)));

    expect(ethio.length).toBeGreaterThanOrEqual(18);
    expect(tech.length).toBeGreaterThanOrEqual(20);
    expect(spidey.length).toBeGreaterThanOrEqual(7);
    expect(amharic.length).toBeGreaterThanOrEqual(10);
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

  it('validates all 9 default curated packs resolve to known questions cleanly', () => {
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
