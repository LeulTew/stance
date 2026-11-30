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
  '2 AM Debates': { bg: '#D6F84A', deep: '#93B10C', short: '2 AM', slug: 'cat-2am' },
  'Ethio & Habesha': { bg: '#C6A7FF', deep: '#865DD9', short: 'Ethio', slug: 'cat-ethio' },
  Custom: { bg: '#EDE6DA', deep: '#B5AA97', short: 'Custom', slug: 'friends-custom' },
};

export const CATEGORY_ORDER = Object.keys(TONES).filter((c) => c !== 'Custom') as QuestionCategory[];

export function tone(category: string): Tone {
  if (category === 'Tech & Gaming') return TONES.Tech;
  return TONES[category as QuestionCategory] ?? TONES.Custom;
}

export const AVATAR_SWATCHES = ['#FF5A47', '#FF9A2E', '#FFCB33', '#2FD982', '#44E3D2', '#5CA8FF', '#FF6FB0', '#D6F84A'];
