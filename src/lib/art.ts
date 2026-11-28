import { QUESTION_SCENES } from '../components/artwork/questionScenes';
import type { StanceQuestion } from '../types/stance';

/** 3D object renders for questions whose options are ideas, not things. */
const OBJECT_ART: Record<string, string[]> = {
  Q005: ['glowing-star', 'fire'],
  Q010: ['open-book', 'speaker-high-volume'],
  Q011: ['bat', 'wolf'],
  Q020: ['shield', 'dagger'],
  Q022: ['high-voltage', 'drop-of-blood'],
  Q023: ['fire', 'droplet', 'wind-face'],
  Q031: ['drum', 'memo'],
  Q032: ['repeat-button', 'sparkles'],
  Q035: ['studio-microphone', 'long-drum'],
  Q036: ['crescent-moon', 'high-voltage'],
  Q043: ['soccer-ball', 'television'],
  Q049: ['trophy', 'joystick'],
  Q051: ['castle', 'crossed-swords'],
  Q052: ['new-moon', 'sun'],
  Q056: ['mobile-phone', 'television'],
  Q058: ['bell', 'bell-with-slash'],
  Q059: ['check-mark-button', 'police-car-light'],
  Q068: ['shallow-pan-of-food', 'bento-box'],
  Q072: ['sunrise', 'owl'],
  Q073: ['speech-balloon', 'telephone-receiver'],
  Q074: ['microphone', 'next-track-button'],
  Q075: ['eye', 'see-no-evil-monkey'],
  Q076: ['alarm-clock', 'zzz'],
  Q077: ['airplane', 'seat'],
  Q078: ['shower', 'bathtub'],
  Q079: ['clipboard', 'world-map'],
  Q080: ['cloud-with-rain', 'sun'],
  Q082: ['stopwatch', 'snail'],
  Q083: ['couch-and-lamp', 'clapper-board'],
  Q084: ['hammer', 'lollipop'],
  Q085: ['dove', 'receipt'],
  Q086: ['toolbox', 'teddy-bear'],
  Q087: ['white-flag', 'rock'],
  Q088: ['hut', 'stadium'],
  Q089: ['hourglass-done', 'clown-face'],
  Q090: ['couch-and-lamp', 'backpack'],
  Q091: ['brain', 'anatomical-heart'],
  Q092: ['money-bag', 'shopping-bags'],
  Q093: ['locked-with-key', 'mirror'],
  Q094: ['hourglass-not-done', 'wrapped-gift'],
  Q095: ['ghost', 'megaphone'],
  Q099: ['check-mark-button', 'cross-mark'],
  Q102: ['dotted-line-face', 'cyclone'],
  Q104: ['spiral-calendar', 'red-question-mark'],
  Q105: ['infinity', 'sunset'],
  // Only the empty side is used where a real cutout already exists.
  Q007: ['', 'skull'],
  Q030: ['', 'satellite'],
  Q033: ['ticket', ''],
  Q066: ['', 'glass-of-milk'],
  Q097: ['people-hugging', ''],
  Q101: ['', 'rocket'],
};

const CUSTOM_BADGE_ART: Record<string, string> = {
  fire: 'fire',
  crown: 'crown',
  bolt: 'high-voltage',
  heart: 'anatomical-heart',
  die: 'game-die',
  trophy: 'trophy',
  ghost: 'ghost',
  brain: 'brain',
};

export const BADGE_CHOICES = Object.keys(CUSTOM_BADGE_ART);

const ART_TOKEN_RE = /^(obj|item):([a-z0-9-]{1,40})$/;

const item = (k: string) => `/assets/items/${k}.png`;
const obj = (k: string) => `/assets/obj/${k}.png`;

export function resolveArtToken(token: string | null | undefined): string | null {
  if (!token) return null;
  if (Object.hasOwn(CUSTOM_BADGE_ART, token)) return obj(CUSTOM_BADGE_ART[token]);
  const m = ART_TOKEN_RE.exec(token);
  if (!m) return null;
  return m[1] === 'obj' ? obj(m[2]) : item(m[2]);
}

export interface CreatorSticker {
  token: string;
  label: string;
  src: string;
}

export interface CreatorStickerGroup {
  id: string;
  label: string;
  items: CreatorSticker[];
}

function sticker(token: string, label: string): CreatorSticker {
  const src = resolveArtToken(token);
  if (!src) throw new Error(`Invalid sticker token: ${token}`);
  return { token, label, src };
}

export const CREATOR_STICKER_GROUPS: CreatorStickerGroup[] = [
  {
    id: 'vibes',
    label: 'Vibes',
    items: [
      sticker('obj:fire', 'Fire'),
      sticker('obj:crown', 'Crown'),
      sticker('obj:high-voltage', 'Bolt'),
      sticker('obj:anatomical-heart', 'Heart'),
      sticker('obj:game-die', 'Die'),
      sticker('obj:trophy', 'Trophy'),
      sticker('obj:ghost', 'Ghost'),
      sticker('obj:brain', 'Brain'),
      sticker('obj:crossed-swords', 'Swords'),
      sticker('obj:clown-face', 'Clown'),
      sticker('obj:skull', 'Skull'),
      sticker('obj:rocket', 'Rocket'),
    ],
  },
  {
    id: 'food',
    label: 'Food',
    items: [
      sticker('item:coffee', 'Coffee'),
      sticker('item:tea', 'Tea'),
      sticker('item:burger', 'Burger'),
      sticker('item:pizza', 'Pizza'),
      sticker('item:chocolate', 'Chocolate'),
      sticker('item:vanilla', 'Vanilla'),
      sticker('item:coke', 'Coke'),
      sticker('item:pepsi', 'Pepsi'),
    ],
  },
  {
    id: 'tech-sports',
    label: 'Tech & Sports',
    items: [
      sticker('item:iphone', 'iPhone'),
      sticker('item:android', 'Android'),
      sticker('item:playstation', 'PlayStation'),
      sticker('item:xbox', 'Xbox'),
      sticker('item:gaming-pc', 'Gaming PC'),
      sticker('item:soccer-ball', 'Soccer'),
      sticker('item:basketball', 'Basketball'),
      sticker('item:headphones', 'Headphones'),
    ],
  },
  {
    id: 'chaos',
    label: 'Chaos',
    items: [
      sticker('item:dog', 'Dog'),
      sticker('item:cat', 'Cat'),
      sticker('item:gorilla', 'Gorilla'),
      sticker('item:duck', 'Duck'),
      sticker('item:horse', 'Horse'),
      sticker('item:ufo', 'UFO'),
      sticker('obj:sun', 'Sun'),
      sticker('obj:crescent-moon', 'Moon'),
    ],
  },
];

export function badgeArt(id: string): string {
  return obj(Object.hasOwn(CUSTOM_BADGE_ART, id) ? CUSTOM_BADGE_ART[id] : 'game-die');
}

/** One image per option, in option order. Missing art is null. */
export function optionArt(q: StanceQuestion): Array<string | null> {
  const out: Array<string | null> = q.options.map(() => null);
  if (q.isCustom) {
    return out.map((_, i) => (q.optionImages?.[i] || null) ?? resolveArtToken(q.optionArtIds?.[i]) ?? null);
  }
  const scene = QUESTION_SCENES[q.id];
  if (scene) {
    if (scene.slots?.length) {
      scene.slots.slice(0, out.length).forEach((s, i) => {
        if (s.cutout) out[i] = item(s.cutout);
      });
    } else {
      if (scene.leftCutout) out[0] = item(scene.leftCutout);
      if (scene.rightCutout && out.length > 1) out[out.length - 1] = item(scene.rightCutout);
    }
  }
  const objs = OBJECT_ART[q.id];
  if (objs) objs.forEach((k, i) => k && i < out.length && !out[i] && (out[i] = obj(k)));
  return out;
}

/** Centerpiece shown above the duel when the question is about one thing. */
export function centerArt(q: StanceQuestion): string | null {
  if (q.isCustom) {
    if (q.customImageUrl) return q.customImageUrl;
    const hasSideArt =
      Boolean(q.optionImages?.some(Boolean)) ||
      Boolean(q.optionArtIds?.some((id) => Boolean(resolveArtToken(id))));
    if (hasSideArt) return null;
    return q.visualBadgeId ? resolveArtToken(q.visualBadgeId) : null;
  }
  const scene = QUESTION_SCENES[q.id];
  return scene?.mode === 'center' && scene.centerCutout ? item(scene.centerCutout) : null;
}

/** First available picture for a question, used on thumbnails. */
export function coverArt(q: StanceQuestion): string | null {
  return centerArt(q) ?? optionArt(q).find(Boolean) ?? null;
}
