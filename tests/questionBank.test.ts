import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATEGORY_TOTALS, QUESTION_META } from '../convex/questionMeta';
import { QUESTION_ID as CONVEX_QUESTION_ID } from '../convex/rules';
import packsData from '../src/data/packs.json';
import questionsData from '../src/data/questions.json';
import taxonomyData from '../src/data/taxonomy.json';
import { optionArt } from '../src/lib/art';
import { QUESTION_ID as CLIENT_QUESTION_ID } from '../src/lib/validate';
import { CATEGORY_ORDER, resolveCategory, TONES } from '../src/theme/palette';
import type { CuratedPack, StanceQuestion, TaxonomyCategory } from '../src/types/stance';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const questions = questionsData as StanceQuestion[];
const packs = packsData as CuratedPack[];
const taxonomy = taxonomyData as TaxonomyCategory[];

describe('expanded question bank & curated packs', () => {
  it('validates all 460 questions, 56 subcategories, and Convex metadata parity', () => {
    expect(questions).toHaveLength(460);
    expect(taxonomy).toHaveLength(14);

    const subMap = new Map<string, Set<string>>();
    const subCounts = new Map<string, number>();
    for (const cat of taxonomy) {
      expect(cat.subcategories).toHaveLength(4);
      const subs = new Set<string>();
      for (const s of cat.subcategories) {
        subs.add(s.id);
        subCounts.set(s.id, 0);
      }
      subMap.set(cat.category, subs);
    }

    const counts: Record<string, number> = {};
    for (const q of questions) {
      expect(CLIENT_QUESTION_ID.test(q.id)).toBe(true);
      expect(CONVEX_QUESTION_ID.test(q.id)).toBe(true);
      expect(CATEGORY_ORDER).toContain(q.category);
      expect(Object.hasOwn(TONES, q.category)).toBe(true);
      expect(q.subcategory).toBeTruthy();
      expect(subMap.get(q.category)?.has(q.subcategory!)).toBe(true);
      subCounts.set(q.subcategory!, (subCounts.get(q.subcategory!) ?? 0) + 1);
      expect(q.question).not.toContain('—');
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.options.length).toBeLessThanOrEqual(8);
      expect(QUESTION_META[q.id]).toEqual({
        category: q.category,
        question: q.question,
      });
      counts[q.category] = (counts[q.category] ?? 0) + 1;
    }

    expect(CATEGORY_TOTALS).toEqual(counts);
    for (const cat of CATEGORY_ORDER) {
      expect(counts[cat] ?? 0, `Category ${cat} below 18 floor`).toBeGreaterThanOrEqual(18);
    }
    for (const [subId, n] of subCounts.entries()) {
      expect(n, `Subcategory ${subId} is empty`).toBeGreaterThan(0);
    }
    expect(resolveCategory('Trivia')).toBe('Trivia & Mindbenders');
    expect(resolveCategory('AITA')).toBe('Social & Moral Wars');
    expect(resolveCategory('Dating')).toBe('Mindset & Relationships');
    expect(resolveCategory('NSFW')).toBe('After Dark');
  });

  it('includes Ethio & Habesha topics cleanly in Amharic, Diaspora, Trivia, Moral, Movies, and Sports', () => {
    const ethio = questions.filter((q) => q.category === 'Ethio & Habesha');
    const tech = questions.filter((q) => q.category === 'Tech');
    const gaming = questions.filter((q) => q.category === 'Gaming');
    const anime = questions.filter((q) => q.category === 'Anime & Cartoons');
    const trivia = questions.filter((q) => q.category === 'Trivia & Mindbenders');
    const moral = questions.filter((q) => q.category === 'Social & Moral Wars');
    const afterDark = questions.filter((q) => q.category === 'After Dark');
    const spidey = questions.filter((q) => /spidey|spider|peter parker|gwen stacy|symbiote|web shooters/i.test(q.question));
    const amharic = questions.filter((q) => /[\u1200-\u137F]/.test(q.question) || q.options.some((o) => /[\u1200-\u137F]/.test(o)));

    expect(ethio.length).toBeGreaterThanOrEqual(45);
    expect(tech.length).toBeGreaterThanOrEqual(25);
    expect(gaming.length).toBeGreaterThanOrEqual(40);
    expect(anime.length).toBeGreaterThanOrEqual(38);
    expect(trivia.length).toBeGreaterThanOrEqual(35);
    expect(trivia.filter((q) => Boolean(q.triviaReveal)).length).toBeGreaterThanOrEqual(30);
    expect(moral.length).toBeGreaterThanOrEqual(34);
    expect(afterDark.length).toBeGreaterThanOrEqual(50);
    expect(spidey.length).toBeGreaterThanOrEqual(7);
    expect(amharic.length).toBeGreaterThanOrEqual(28);
    for (const q of ethio.filter((x) => Number(x.id.slice(1)) <= 152)) {
      expect(q.question, `${q.id} question should contain Amharic`).toMatch(/[\u1200-\u137F]/);
      for (const opt of q.options) {
        expect(opt, `${q.id} option "${opt}" should contain Amharic`).toMatch(/[\u1200-\u137F]/);
      }
    }

    const byId = new Map(questions.map((q) => [q.id, q]));
    expect(byId.get('Q411')?.category).toBe('After Dark');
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

  it('validates all 22 curated packs resolve to known questions cleanly', () => {
    expect(packs).toHaveLength(22);
    expect(packs.slice(0, 11).map((p) => p.id)).toEqual([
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
    expect(new Set(packs.map((p) => p.name)).size).toBe(packs.length);
    const validIds = new Set(questions.map((q) => q.id));
    for (const pack of packs) {
      expect(pack.questionIds.length).toBeGreaterThanOrEqual(10);
      for (const qid of pack.questionIds) {
        expect(validIds.has(qid)).toBe(true);
      }
    }
  });
});
