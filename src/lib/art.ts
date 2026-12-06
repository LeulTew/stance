import { QUESTION_SCENES } from '../components/artwork/questionScenes';
import type { StanceQuestion } from '../types/stance';

/** 3D object renders for questions whose options are ideas, not things. */
const OBJECT_ART: Record<string, string[]> = {
  Q005: ['glowing-star', 'fire'],
  Q010: ['open-book', 'speaker-high-volume'],
  Q011: ['bat', 'wolf'],
  Q020: ['shield', 'dagger'],
  Q022: ['high-voltage', 'drop-of-blood'],
  Q023: ['fire', 'droplet', 'rock', 'wind-face'],
  Q031: ['drum', 'memo'],
  Q032: ['repeat-button', 'sparkles'],
  Q035: ['studio-microphone', 'saxophone', 'microphone', 'long-drum'],
  Q036: ['crescent-moon', 'high-voltage'],
  Q043: ['soccer-ball', 'television'],
  Q049: ['', 'stadium'],
  Q051: ['open-book', 'trophy'],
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
  Q094: ['hourglass-not-done', 'people-hugging', 'speech-balloon', 'wrapped-gift', 'toolbox'],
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
  // Tech, Spidey & Ethio expansions (Q107-Q142)
  Q107: ['keyboard', 'clipboard'],
  Q108: ['robot', 'laptop'],
  Q109: ['keyboard', 'bell-with-slash'],
  Q110: ['laptop', 'desktop-computer'],
  Q111: ['high-voltage', 'eye'],
  Q112: ['desktop-computer', 'television'],
  Q113: ['rocket', 'sparkles'],
  Q115: ['cloud', 'optical-disk'],
  Q116: ['crescent-moon', 'sun'],
  Q117: ['', 'spider'],
  Q118: ['spider-web', 'clapper-board'],
  Q119: ['fire', 'toolbox'],
  Q120: ['spider-web', 'spider'],
  Q121: ['spider', ''],
  Q122: ['anatomical-heart', 'glowing-star'],
  Q123: ['spider', 'crystal-ball'],
  Q124: ['spider-web', ''],
  Q125: ['lollipop', 'hot-beverage'],
  Q126: ['pot-of-food', 'green-salad'],
  Q127: ['egg', 'cross-mark'],
  Q129: ['hot-pepper', 'fire'],
  Q130: ['studio-microphone', 'microphone'],
  Q131: ['sparkles', ''],
  Q132: ['', 'beer-mug'],
  Q134: ['long-drum', 'seat'],
  Q135: ['stadium', 'sunset'],
  Q137: ['sunflower', 'candle'],
  Q138: ['mobile-phone', ''],
  Q139: ['wrapped-gift', 'candle'],
  Q140: ['hot-beverage', 'cross-mark'],
  Q141: ['', 'hot-beverage'],
  Q142: ['alarm-clock', 'stopwatch'],
  // Ethio Food, Diaspora & Pop Culture (Q143-Q166)
  Q144: ['', 'cut-of-meat'],
  Q145: ['cut-of-meat', 'shallow-pan-of-food', ''],
  Q146: ['honey-pot', ''],
  Q147: ['saxophone', 'studio-microphone', ''],
  Q148: ['', '', 'cup-with-straw'],
  Q149: ['taxi', ''],
  Q150: ['butter', 'hot-pepper'],
  Q152: ['chestnut', '', ''],
  Q153: ['open-book', 'robot'],
  Q154: ['gem-stone', 'ribbon', 'high-voltage'],
  Q155: ['', 'spiral-calendar'],
  Q156: ['', 'musical-keyboard', 'bell-with-slash'],
  Q157: ['skull', 'seedling'],
  Q158: ['check-mark-button', ''],
  Q159: ['computer-mouse', ''],
  Q162: ['', 'magnet', ''],
  Q164: ['', '', 'fire'],
  Q165: ['', '', 'dagger'],
  Q166: ['television', ''],
  // Gaming & Anime expansions (Q167-Q192)
  Q167: ['taxi', 'high-voltage', '', ''],
  Q168: ['video-game', 'crossed-swords', 'people-hugging'],
  Q169: ['shield', 'crossed-swords'],
  Q170: ['crown', 'world-map'],
  Q171: ['repeat-button', 'crescent-moon'],
  Q172: ['studio-microphone', 'keyboard'],
  Q173: ['receipt', 'hourglass-done'],
  Q174: ['clapper-board', 'next-track-button'],
  Q175: ['', 'money-bag'],
  Q176: ['', 'couch-and-lamp'],
  Q177: ['see-no-evil-monkey', 'open-book'],
  Q178: ['trophy', 'clipboard'],
  Q179: ['couch-and-lamp', ''],
  Q180: ['optical-disk', 'cloud'],
  // Gaming Expansion Wave 2 (Q193-Q210)
  Q193: ['bell', 'ghost'],
  Q194: ['', 'money-bag'],
  Q195: ['wrapped-gift', 'toolbox'],
  Q198: ['optical-disk', 'sparkles'],
  Q199: ['', '', 'ghost', 'white-flag'],
  Q200: ['toolbox', 'check-mark-button'],
  Q201: ['bell-with-slash', 'megaphone'],
  Q202: ['sparkles', 'shield'],
  Q203: ['shopping-bags', 'laptop'],
  Q204: ['alarm-clock', 'zzz'],
  Q205: ['dagger', 'anatomical-heart'],
  Q207: ['police-car-light', 'white-flag'],
  Q208: ['trophy', 'receipt'],
  Q209: ['', 'cross-mark'],
  Q210: ['', 'skull'],
  Q181: ['', 'next-track-button'],
  Q182: ['next-track-button', 'open-book'],
  Q183: ['open-book', 'television'],
  Q184: ['crystal-ball', '', ''],
  Q187: ['spiral-calendar', 'high-voltage'],
  Q188: ['', 'crossed-swords', 'dagger'],
  Q189: ['', 'open-book', 'hot-beverage'],
  Q190: ['trophy', 'high-voltage'],
  Q192: ['television', 'sparkles'],
};

const EXPANSION_ITEM_ART: Record<string, string[]> = {
  Q049: ['soccer-ball', ''],
  Q114: ['wired-earphones', 'airpods'],
  Q117: ['spidey-tom', ''],
  Q121: ['', 'spidey-tobey'],
  Q124: ['', 'ironman'],
  Q128: ['cooking-skillet', 'kitfo-well-done'],
  Q131: ['', 'headphones'],
  Q132: ['tej-berele', ''],
  Q133: ['chechebsa-bowl', 'enkulal-firfir'],
  Q136: ['coffee', 'tea'],
  Q138: ['', 'addis-blue-minibus'],
  Q141: ['jebena-abol', ''],
  // Ethio Food, Diaspora & Pop Culture (Q143-Q166)
  Q143: ['jebena-abol', 'ethio-macchiato'],
  Q144: ['doro-wat', ''],
  Q145: ['', '', 'kitfo-well-done'],
  Q146: ['', 'chechebsa-bowl'],
  Q147: ['', '', 'headphones'],
  Q148: ['coffee', 'tea', ''],
  Q149: ['', 'addis-blue-minibus'],
  Q151: ['white-teff-injera', 'pure-teff-injera'],
  Q152: ['', 'dabo-kolo-bites', 'enkulal-firfir'],
  Q155: ['red-deploy-button', ''],
  Q156: ['headphones', '', ''],
  Q158: ['', 'overloaded-tabs-stack'],
  Q159: ['', 'playstation'],
  Q160: ['raimi-spider-mask', 'spidey-andrew', 'spidey-tom'],
  Q161: ['spidey-tobey', 'spidey-andrew'],
  Q162: ['golden-jaguar-mask', '', 'infinity-gauntlet'],
  Q163: ['goku', 'luffy', 'ichigo'],
  Q164: ['vegeta', 'sasuke', ''],
  Q165: ['eren', 'sukuna', ''],
  Q166: ['', 'dub-studio-mic'],
  // Gaming & Anime expansions (Q167-Q210)
  Q167: ['', '', 'gta', 'gta-vi'],
  Q175: ['fortnite', ''],
  Q176: ['gaming-pc', ''],
  Q179: ['', 'headphones'],
  Q194: ['gta-vi', ''],
  Q196: ['switch-2', 'steam-deck'],
  Q197: ['valorant-spike', 'cs2-flash'],
  Q199: ['wifi-lag', 'stick-drift', '', ''],
  Q206: ['minecraft', 'door'],
  Q209: ['xbox', ''],
  Q210: ['soccer-ball', ''],
  Q181: ['headphones', ''],
  Q184: ['', 'naruto', 'luffy'],
  Q185: ['sukuna', 'itachi', 'light-yagami'],
  Q186: ['zoro', 'luffy'],
  Q188: ['gojo', '', ''],
  Q189: ['gojo', '', ''],
  Q191: ['colossal-titan', 'l-lawliet'],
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
      sticker('obj:laptop', 'Laptop'),
      sticker('obj:robot', 'Robot'),
      sticker('item:soccer-ball', 'Soccer'),
      sticker('item:headphones', 'Headphones'),
    ],
  },
  {
    id: 'chaos',
    label: 'Chaos & Vibes',
    items: [
      sticker('item:dog', 'Dog'),
      sticker('item:cat', 'Cat'),
      sticker('item:gorilla', 'Gorilla'),
      sticker('item:ufo', 'UFO'),
      sticker('obj:spider', 'Spider'),
      sticker('obj:hot-beverage', 'Buna'),
      sticker('obj:sunflower', 'Adey'),
      sticker('obj:taxi', 'Taxi'),
    ],
  },
];

export function badgeArt(id: string): string {
  return obj(Object.hasOwn(CUSTOM_BADGE_ART, id) ? CUSTOM_BADGE_ART[id] : 'game-die');
}

const KEYWORD_OBJ_RULES: Array<[RegExp, string]> = [
  [/50\/50|split|bill|receipt|tip|price|ticket|subscribe|subscription|\$|cash|money|salary|income|rent|lottery|lotto|bailout|bag/i, 'money-bag'],
  [/pay|paid|card|check|receipt|audit|owe|request|refund/i, 'receipt'],
  [/coffee|latte|buna|macchiato|jebena|tea|espresso/i, 'hot-beverage'],
  [/drink|bottle|bar|club|rooftop|tej|cocktail|beer|wine/i, 'bottle-with-popping-cork'],
  [/cake|chocolate|sugar|sweet|ice cream|honey|dessert/i, 'honey-pot'],
  [/salad|healthy|green|vegan|veg|berry|banana|fruit/i, 'green-salad'],
  [/steak|meat|wing|chicken|burger|food|eat|dinner|leftover|plate|gursha|injera/i, 'shallow-pan-of-food'],
  [/phone|text|dm|dms|notif|chat|scroll|tiktok|app|screen|voice note/i, 'mobile-phone'],
  [/ai|robot|bot|chatgpt|algorithm|code|script|tech|vr|hologram/i, 'robot'],
  [/movie|cinema|oscar|film|tarantino|nolan|villeneuve|scorsese|avatar|shrek|interstellar/i, 'clapper-board'],
  [/tv|show|series|soprano|wire|breaking|succession|severance|bear|squid|stranger|netflix|streaming|cable|episode/i, 'television'],
  [/horror|ghost|slasher|skull|dead|die|scary|villain|evil|demon|monster/i, 'skull'],
  [/sci-fi|space|galaxy|star|venus|moon|pluto|astronaut|planet|cosmic|rocket|orbit/i, 'rocket'],
  [/airplane|flight|airport|boarding|seat|window seat|aisle/i, 'airplane'],
  [/car|drive|driver|taxi|gas|f1|racing|ride/i, 'automobile'],
  [/football|soccer|premier|ucl|world cup|haaland|salah|henry|fergie|pep|var|goal/i, 'soccer-ball'],
  [/nba|jordan|lebron|curry|jokic|ufc|mma|jones|khabib|islam|boxing|champion|goat|ring|trophy|award|grammy|win/i, 'trophy'],
  [/king|queen|crown|royal|throne|boss|peaked/i, 'crown'],
  [/love|heart|romance|kiss|date|crush|ex|partner|spouse|marry|marriage|wedding|wife|husband/i, 'anatomical-heart'],
  [/privacy|lock|secret|hidden|password|safe|boundary|prenup|shield|protect/i, 'locked-with-key'],
  [/lie|truth|expose|leak|snitch|honest|betray|toxic|flag|ick|cheat|crime|felony|jail|red/i, 'police-car-light'],
  [/mute|silent|quiet|ignore|skip|ghost|peace|sleep|bed/i, 'bell-with-slash'],
  [/time|clock|hour|year|century|early|late|pyramid|cleopatra|oxford|age|old|ancient|history|rewind|pause/i, 'hourglass-done'],
  [/earth|africa|map|desert|russia|egypt|sudan|australia|maine|florida|reno|everest|world|addis|diaspora/i, 'world-map'],
  [/math|odds|%|percent|million|billion|chess|cards|probability|weight|scale|cloud|straw/i, 'brain'],
  [/music|song|album|afrobeats|amapiano|concert|hip-hop|beyonce|rihanna|frank|lady gaga|taylor|rophnan|kassmasse|aux/i, 'microphone'],
  [/camera|photo|selfie|tripod|film|record/i, 'camera'],
  [/game|gamer|sbmm|puzzle|guide|dlc|matchmaking|pokemon/i, 'video-game'],
  [/war|fight|battle|lions|clash|sword|duel|brawl/i, 'crossed-swords'],
  [/shower|clean|hygiene|teeth|brush|soap|bath/i, 'shower'],
  [/mirror|looks|outfit|fit|confidence|self/i, 'mirror'],
  [/gift|present|regift/i, 'wrapped-gift'],
  [/book|manga|read|study|resum/i, 'open-book'],
  [/sun|hot|morning|summer/i, 'sun'],
  [/magic|crystal|fortune|mind|read minds|superpower/i, 'crystal-ball'],
  [/shark|fish|goldfish|octopus|bull|animal|tree|forest/i, 'seedling'],
  [/fire|hot|spicy|burn|flame|lit/i, 'fire'],
  [/agree|yes|smart|valid|good|fair|green flag|check/i, 'check-mark-button'],
  [/no|bad|pass|wrong|myth|cap|crime|trap|disrespect/i, 'cross-mark'],
];

const CATEGORY_FALLBACK_POOL: Record<string, string[]> = {
  'Mindset & Relationships': ['anatomical-heart', 'locked-with-key', 'fire', 'mirror', 'speech-balloon', 'crystal-ball'],
  'Social & Moral Wars': ['police-car-light', 'money-bag', 'receipt', 'megaphone', 'locked-with-key', 'crossed-swords'],
  'Trivia & Mindbenders': ['brain', 'world-map', 'hourglass-done', 'rocket', 'crystal-ball', 'sparkles'],
  'Ethio & Habesha': ['hot-beverage', 'sunflower', 'crown', 'taxi', 'bottle-with-popping-cork', 'wrapped-gift'],
  'Movies & Fandoms': ['clapper-board', 'television', 'ticket', 'skull', 'sparkles', 'rocket'],
  Sports: ['trophy', 'soccer-ball', 'crown', 'stopwatch', 'high-voltage', 'collision'],
  'Music & Culture': ['microphone', 'studio-microphone', 'sparkles', 'saxophone', 'crown', 'megaphone'],
  'Food & Drinks': ['shallow-pan-of-food', 'hot-beverage', 'bottle-with-popping-cork', 'green-salad', 'honey-pot', 'hot-pepper'],
  'Daily Habits': ['alarm-clock', 'shower', 'mobile-phone', 'couch-and-lamp', 'airplane', 'bell-with-slash'],
  '2 AM Debates': ['crystal-ball', 'money-bag', 'brain', 'high-voltage', 'hourglass-done', 'ghost'],
  Tech: ['robot', 'laptop', 'mobile-phone', 'high-voltage', 'locked-with-key', 'cloud'],
  'Anime & Cartoons': ['crossed-swords', 'dagger', 'fire', 'crown', 'sparkles', 'crystal-ball'],
  Gaming: ['video-game', 'joystick', 'trophy', 'shield', 'high-voltage', 'skull'],
  'After Dark': ['fire', 'anatomical-heart', 'locked-with-key', 'mobile-phone', 'bottle-with-popping-cork', 'police-car-light'],
  Custom: ['game-die', 'sparkles', 'fire', 'crown'],
};

function inferOptionObjects(q: StanceQuestion): string[] {
  const parts = q.visualAssetConcept.split(/\s*(?:\||vs)\s*/i);
  const pool = CATEGORY_FALLBACK_POOL[q.category] ?? CATEGORY_FALLBACK_POOL.Custom;
  const used = new Set<string>();
  return q.options.map((opt, idx) => {
    const haystack = `${parts[idx] ?? ''} ${opt} ${idx === 0 ? q.question : ''}`;
    let picked: string | null = null;
    for (const [re, slug] of KEYWORD_OBJ_RULES) {
      if (re.test(haystack) && !used.has(slug)) {
        picked = slug;
        break;
      }
    }
    if (!picked) {
      picked = pool.find((slug) => !used.has(slug)) ?? pool[idx % pool.length];
    }
    used.add(picked);
    return picked;
  });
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
  const items = EXPANSION_ITEM_ART[q.id];
  if (items) items.forEach((k, i) => k && i < out.length && !out[i] && (out[i] = item(k)));
  const objs = OBJECT_ART[q.id];
  if (objs) objs.forEach((k, i) => k && i < out.length && !out[i] && (out[i] = obj(k)));
  if (out.some((v) => v === null) && Number(q.id.slice(1)) > 210) {
    const inferred = inferOptionObjects(q);
    inferred.forEach((slug, i) => {
      if (!out[i] && slug) out[i] = obj(slug);
    });
  }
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
