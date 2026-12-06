import type { QuestionCategory } from '../types/stance';

export interface Tone {
  /** Full-bleed block color. Ink text sits on it at 7:1 or better. */
  bg: string;
  /** Darker partner used for the halftone and pressed states. */
  deep: string;
  short: string;
  slug: string;
}

export const TONES: Record<QuestionCategory, Tone> = {
  'Movies & Fandoms': { bg: '#FF5A47', deep: '#C7321F', short: 'Movies', slug: 'cat-movies' },
  'Anime & Cartoons': { bg: '#FF9A2E', deep: '#C96A07', short: 'Anime', slug: 'cat-anime' },
  'Music & Culture': { bg: '#FF6FB0', deep: '#C93E7E', short: 'Music', slug: 'cat-music' },
  Sports: { bg: '#2FD982', deep: '#169A55', short: 'Sports', slug: 'cat-sports' },
  Tech: { bg: '#5CA8FF', deep: '#2A6FC2', short: 'Tech', slug: 'cat-tech' },
  Gaming: { bg: '#F58CFF', deep: '#B241BD', short: 'Gaming', slug: 'cat-gaming' },
  'Food & Drinks': { bg: '#FFCB33', deep: '#C79300', short: 'Food', slug: 'cat-food' },
  'Daily Habits': { bg: '#44E3D2', deep: '#159E90', short: 'Habits', slug: 'cat-habits' },
  'Mindset & Relationships': { bg: '#FFB494', deep: '#D07650', short: 'Heart', slug: 'cat-mindset' },
  'Social & Moral Wars': { bg: '#FF8F66', deep: '#C94426', short: 'Moral', slug: 'cat-moral' },
  'Trivia & Mindbenders': { bg: '#73E8FF', deep: '#24A8C7', short: 'Trivia', slug: 'cat-trivia' },
  '2 AM Debates': { bg: '#D6F84A', deep: '#93B10C', short: '2 AM', slug: 'cat-2am' },
  'Ethio & Habesha': { bg: '#C6A7FF', deep: '#865DD9', short: 'Ethio', slug: 'cat-ethio' },
  'After Dark': { bg: '#FF7597', deep: '#C7365A', short: 'After Dark', slug: 'cat-after-dark' },
  Custom: { bg: '#EDE6DA', deep: '#B5AA97', short: 'Custom', slug: 'friends-custom' },
};

export const CATEGORY_ORDER = Object.keys(TONES).filter((c) => c !== 'Custom') as QuestionCategory[];

const CATEGORY_ALIAS_MAP: Record<string, QuestionCategory> = {
  'tech & gaming': 'Tech',
  technology: 'Tech',
  ai: 'Tech',
  dev: 'Tech',
  dating: 'Mindset & Relationships',
  relationships: 'Mindset & Relationships',
  love: 'Mindset & Relationships',
  aita: 'Social & Moral Wars',
  etiquette: 'Social & Moral Wars',
  'moral dilemmas': 'Social & Moral Wars',
  'group chat wars': 'Social & Moral Wars',
  trivia: 'Trivia & Mindbenders',
  paradoxes: 'Trivia & Mindbenders',
  mindbenders: 'Trivia & Mindbenders',
  facts: 'Trivia & Mindbenders',
  ethiopia: 'Ethio & Habesha',
  habesha: 'Ethio & Habesha',
  addis: 'Ethio & Habesha',
  movies: 'Movies & Fandoms',
  cinema: 'Movies & Fandoms',
  tv: 'Movies & Fandoms',
  fandoms: 'Movies & Fandoms',
  football: 'Sports',
  basketball: 'Sports',
  ufc: 'Sports',
  mma: 'Sports',
  music: 'Music & Culture',
  'pop culture': 'Music & Culture',
  'hip-hop': 'Music & Culture',
  food: 'Food & Drinks',
  drinks: 'Food & Drinks',
  dining: 'Food & Drinks',
  habits: 'Daily Habits',
  lifestyle: 'Daily Habits',
  routines: 'Daily Habits',
  hypotheticals: '2 AM Debates',
  'late night': '2 AM Debates',
  'shower thoughts': '2 AM Debates',
  anime: 'Anime & Cartoons',
  cartoons: 'Anime & Cartoons',
  manga: 'Anime & Cartoons',
  'video games': 'Gaming',
  esports: 'Gaming',
  nsfw: 'After Dark',
  spicy: 'After Dark',
  confessions: 'After Dark',
  'unhinged after dark': 'After Dark',
};

/** Resolves any canonical category name or legacy alias to a known QuestionCategory. */
export function resolveCategory(raw: string): QuestionCategory {
  if (Object.hasOwn(TONES, raw)) return raw as QuestionCategory;
  return CATEGORY_ALIAS_MAP[raw.trim().toLowerCase()] ?? 'Custom';
}

export function tone(category: string): Tone {
  return TONES[resolveCategory(category)];
}

export const AVATAR_SWATCHES = ['#FF5A47', '#FF9A2E', '#FFCB33', '#2FD982', '#44E3D2', '#5CA8FF', '#FF6FB0', '#D6F84A'];
