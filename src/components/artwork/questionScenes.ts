export type EmblemKind =
  | 'helmet'
  | 'shield'
  | 'lion'
  | 'serpent'
  | 'cowl'
  | 'diamond-crest'
  | 'spidey-trio'
  | 'saber-blue'
  | 'saber-red'
  | 'cat'
  | 'mouse'
  | 'gauntlet'
  | 'shattered-world'
  | 'flask'
  | 'throne'
  | 'mug'
  | 'sofa'
  | 'subtitles'
  | 'mic'
  | 'chalice'
  | 'wolf-moon'
  | 'vhs'
  | 'popcorn'
  | 'burst'
  | 'gargoyle'
  | 'aura'
  | 'scouter'
  | 'orb-spiral'
  | 'katana'
  | 'straw-hat'
  | 'triple-blades'
  | 'notebook-apple'
  | 'sugar-cubes'
  | 'blindfold'
  | 'cursed-finger'
  | 'wings'
  | 'lightning'
  | 'cloud-crow'
  | 'big3-trio'
  | 'speedlines'
  | 'elements-4'
  | 'cart'
  | 'gold-sword'
  | 'dial'
  | 'arrow-wind'
  | 'thorns'
  | 'owl'
  | 'bandana'
  | 'crown'
  | 'umbrella'
  | 'hat-chrome'
  | 'shades'
  | 'car'
  | 'ipod'
  | 'waveform'
  | 'drum-pads'
  | 'notebook-lines'
  | 'vinyl'
  | 'record-sleeve'
  | 'spotlight'
  | 'headphones'
  | 'jacket'
  | 'mask'
  | 'turntable'
  | 'drum'
  | 'rain-glass'
  | 'strobe'
  | 'boot-10'
  | 'leap-7'
  | 'sneaker'
  | 'trophy-crown'
  | 'crest-white'
  | 'crest-stripes'
  | 'club-badges'
  | 'mma-glove'
  | 'boxing-glove'
  | 'f1-wing'
  | 'race-helmet'
  | 'cleats'
  | 'ticket'
  | 'soccer'
  | 'basketball'
  | 'mohawk'
  | 'barbell'
  | 'runner'
  | 'phone-cam'
  | 'phone-slab'
  | 'controller'
  | 'keyboard'
  | 'stick'
  | 'pitch-board'
  | 'palm-chopper'
  | 'cowboy'
  | 'campfire'
  | 'rank-badge'
  | 'dark-card'
  | 'light-card'
  | 'wave-disc'
  | 'lossless'
  | 'wire-jack'
  | 'earbuds'
  | 'laptop'
  | 'tower'
  | 'vertical-frame'
  | 'cinema-frame'
  | 'pickaxe'
  | 'bus'
  | 'notif-bell'
  | 'moon'
  | 'pizza-pineapple'
  | 'espresso'
  | 'teapot'
  | 'pancakes'
  | 'avocado-egg'
  | 'fries-crisp'
  | 'fries-soft'
  | 'wing-flat'
  | 'wing-drum'
  | 'ice-glass'
  | 'carafe'
  | 'bottle'
  | 'can'
  | 'chili'
  | 'bowl'
  | 'skewer'
  | 'cloche'
  | 'forks'
  | 'cacao'
  | 'vanilla'
  | 'burger'
  | 'pizza'
  | 'skillet'
  | 'takeout'
  | 'sunrise'
  | 'clock-3am'
  | 'chat'
  | 'call'
  | 'voice-wave'
  | 'summary'
  | 'double-tick'
  | 'single-tick'
  | 'alarm-1'
  | 'alarm-12'
  | 'plane-window'
  | 'aisle'
  | 'droplets'
  | 'pillow'
  | 'map-route'
  | 'ticket-crumpled'
  | 'hoodie-rain'
  | 'sunglasses'
  | 'dog'
  | 'cat-black'
  | 'watch'
  | 'sneaker-late'
  | 'loop-play'
  | 'clapper'
  | 'prism'
  | 'cushion'
  | 'chalkboard'
  | 'receipt'
  | 'wrench'
  | 'ear-tea'
  | 'olive'
  | 'rook'
  | 'rings-3'
  | 'crowd'
  | 'gears'
  | 'calendar-x'
  | 'lamp'
  | 'compass'
  | 'brain'
  | 'heart'
  | 'vault'
  | 'pass'
  | 'padlock'
  | 'lens'
  | 'hands'
  | 'wax-letter'
  | 'door-closed'
  | 'megaphone'
  | 'door'
  | 'wheel'
  | 'guys-100'
  | 'gorilla'
  | 'cereal'
  | 'milk-pour'
  | 'water-crown'
  | 'hotdog'
  | 'sandwich'
  | 'pocket-watch'
  | 'hourglass'
  | 'wireframe'
  | 'portal'
  | 'ufo'
  | 'earth-dot'
  | 'flip-date'
  | 'envelope'
  | 'mobius'
  | 'leaf'
  | 'giant-duck'
  | 'tiny-horses';

export interface SceneSlot {
  emblem: EmblemKind;
  cutout?: string;
  label?: string;
}

export interface SceneConfig {
  mode: 'duel' | 'trio' | 'multi' | 'center';
  left: EmblemKind;
  right: EmblemKind;
  center?: EmblemKind;
  leftCutout?: string;
  rightCutout?: string;
  centerCutout?: string;
  slots?: SceneSlot[];
}

export function getSceneCutoutPaths(scene?: SceneConfig): string[] {
  if (!scene) return [];
  const raw = [
    scene.leftCutout,
    scene.rightCutout,
    scene.centerCutout,
    ...(scene.slots?.map((s) => s.cutout) ?? []),
  ].filter((x): x is string => Boolean(x));
  return Array.from(new Set(raw)).map((k) => `/assets/items/${k}.png`);
}

export const QUESTION_SCENES: Record<string, SceneConfig> = {
  Q001: { mode: 'duel', left: 'helmet', right: 'shield', leftCutout: 'ironman', rightCutout: 'captain-america' },
  Q002: {
    mode: 'multi',
    left: 'lion',
    right: 'serpent',
    center: 'crown',
    slots: [
      { emblem: 'lion', cutout: 'gryffindor', label: 'Gryffindor' },
      { emblem: 'serpent', cutout: 'slytherin', label: 'Slytherin' },
      { emblem: 'crown', cutout: 'ravenclaw', label: 'Ravenclaw' },
      { emblem: 'shield', cutout: 'hufflepuff', label: 'Hufflepuff' },
    ],
  },
  Q003: { mode: 'duel', left: 'cowl', right: 'diamond-crest', leftCutout: 'batman', rightCutout: 'superman' },
  Q004: {
    mode: 'trio',
    left: 'spidey-trio',
    center: 'spidey-trio',
    right: 'spidey-trio',
    slots: [
      { emblem: 'spidey-trio', cutout: 'spidey-tobey', label: 'Tobey' },
      { emblem: 'spidey-trio', cutout: 'spidey-andrew', label: 'Andrew' },
      { emblem: 'spidey-trio', cutout: 'spidey-tom', label: 'Tom' },
    ],
  },
  Q005: { mode: 'duel', left: 'saber-blue', right: 'saber-red' },
  Q006: { mode: 'duel', left: 'cat', right: 'mouse', leftCutout: 'tom-cat', rightCutout: 'jerry-mouse' },
  Q007: { mode: 'duel', left: 'gauntlet', right: 'shattered-world', leftCutout: 'infinity-gauntlet' },
  Q008: { mode: 'duel', left: 'flask', right: 'throne', leftCutout: 'walter-white', rightCutout: 'iron-throne' },
  Q009: { mode: 'duel', left: 'mug', right: 'sofa', leftCutout: 'office-mug', rightCutout: 'central-perk' },
  Q010: { mode: 'duel', left: 'subtitles', right: 'mic' },
  Q011: { mode: 'duel', left: 'chalice', right: 'wolf-moon' },
  Q012: { mode: 'duel', left: 'vhs', right: 'popcorn', leftCutout: 'ghostface', rightCutout: 'popcorn' },
  Q013: { mode: 'duel', left: 'burst', right: 'gargoyle', leftCutout: 'marvel', rightCutout: 'dc' },
  Q014: { mode: 'duel', left: 'aura', right: 'scouter', leftCutout: 'goku', rightCutout: 'vegeta' },
  Q015: { mode: 'duel', left: 'orb-spiral', right: 'katana', leftCutout: 'naruto', rightCutout: 'sasuke' },
  Q016: { mode: 'duel', left: 'straw-hat', right: 'triple-blades', leftCutout: 'luffy', rightCutout: 'zoro' },
  Q017: { mode: 'duel', left: 'notebook-apple', right: 'sugar-cubes', leftCutout: 'light-yagami', rightCutout: 'l-lawliet' },
  Q018: { mode: 'duel', left: 'blindfold', right: 'cursed-finger', leftCutout: 'gojo', rightCutout: 'sukuna' },
  Q019: { mode: 'duel', left: 'wings', right: 'lightning', leftCutout: 'eren', rightCutout: 'colossal-titan' },
  Q020: { mode: 'center', left: 'cloud-crow', right: 'cloud-crow', center: 'cloud-crow', centerCutout: 'itachi' },
  Q021: {
    mode: 'trio',
    left: 'straw-hat',
    center: 'orb-spiral',
    right: 'katana',
    slots: [
      { emblem: 'straw-hat', cutout: 'luffy', label: 'One Piece' },
      { emblem: 'orb-spiral', cutout: 'naruto', label: 'Naruto' },
      { emblem: 'katana', cutout: 'ichigo', label: 'Bleach' },
    ],
  },
  Q022: { mode: 'duel', left: 'speedlines', right: 'mask' },
  Q023: { mode: 'center', left: 'elements-4', right: 'elements-4', center: 'elements-4' },
  Q024: { mode: 'duel', left: 'cart', right: 'gold-sword', leftCutout: 'regular-show', rightCutout: 'adventure-time' },
  Q025: { mode: 'duel', left: 'dial', right: 'arrow-wind', leftCutout: 'ben10', rightCutout: 'aang' },
  Q026: { mode: 'duel', left: 'thorns', right: 'owl', leftCutout: 'kendrick', rightCutout: 'drake' },
  Q027: { mode: 'duel', left: 'bandana', right: 'crown', leftCutout: 'tupac', rightCutout: 'biggie' },
  Q028: { mode: 'duel', left: 'umbrella', right: 'hat-chrome', leftCutout: 'rihanna', rightCutout: 'beyonce' },
  Q029: { mode: 'duel', left: 'shades', right: 'car', leftCutout: 'weeknd', rightCutout: 'frank-ocean' },
  Q030: { mode: 'duel', left: 'ipod', right: 'waveform', leftCutout: 'ipod-classic' },
  Q031: { mode: 'duel', left: 'drum-pads', right: 'notebook-lines' },
  Q032: { mode: 'duel', left: 'vinyl', right: 'record-sleeve' },
  Q033: { mode: 'duel', left: 'spotlight', right: 'headphones', rightCutout: 'headphones' },
  Q034: { mode: 'duel', left: 'jacket', right: 'mask', leftCutout: 'old-kanye', rightCutout: 'new-kanye' },
  Q035: { mode: 'duel', left: 'turntable', right: 'drum' },
  Q036: { mode: 'duel', left: 'rain-glass', right: 'strobe' },
  Q037: { mode: 'duel', left: 'boot-10', right: 'leap-7', leftCutout: 'messi', rightCutout: 'ronaldo' },
  Q038: {
    mode: 'trio',
    left: 'sneaker',
    center: 'trophy-crown',
    right: 'basketball',
    slots: [
      { emblem: 'sneaker', cutout: 'jordan', label: 'Jordan' },
      { emblem: 'trophy-crown', cutout: 'lebron', label: 'LeBron' },
      { emblem: 'basketball', cutout: 'kobe', label: 'Kobe' },
    ],
  },
  Q039: { mode: 'duel', left: 'crest-white', right: 'crest-stripes', leftCutout: 'real-madrid', rightCutout: 'barcelona' },
  Q040: {
    mode: 'multi',
    left: 'club-badges',
    right: 'club-badges',
    center: 'club-badges',
    slots: [
      { emblem: 'club-badges', cutout: 'arsenal', label: 'Arsenal' },
      { emblem: 'club-badges', cutout: 'liverpool', label: 'Liverpool' },
      { emblem: 'club-badges', cutout: 'man-utd', label: 'Man Utd' },
      { emblem: 'club-badges', cutout: 'chelsea', label: 'Chelsea' },
      { emblem: 'club-badges', cutout: 'man-city', label: 'Man City' },
      { emblem: 'club-badges', cutout: 'soccer-ball', label: 'Another club' },
    ],
  },
  Q041: { mode: 'duel', left: 'mma-glove', right: 'boxing-glove', leftCutout: 'ufc-glove', rightCutout: 'boxing-glove' },
  Q042: { mode: 'duel', left: 'f1-wing', right: 'race-helmet', leftCutout: 'verstappen', rightCutout: 'hamilton' },
  Q043: { mode: 'duel', left: 'cleats', right: 'ticket' },
  Q044: { mode: 'duel', left: 'soccer', right: 'basketball', leftCutout: 'soccer-ball', rightCutout: 'basketball' },
  Q045: { mode: 'duel', left: 'mohawk', right: 'soccer', leftCutout: 'neymar', rightCutout: 'hazard' },
  Q046: { mode: 'duel', left: 'barbell', right: 'runner', leftCutout: 'barbell', rightCutout: 'running-shoe' },
  Q047: { mode: 'duel', left: 'phone-cam', right: 'phone-slab', leftCutout: 'iphone', rightCutout: 'android' },
  Q048: {
    mode: 'multi',
    left: 'controller',
    center: 'stick',
    right: 'keyboard',
    slots: [
      { emblem: 'controller', cutout: 'playstation', label: 'PlayStation' },
      { emblem: 'stick', cutout: 'xbox', label: 'Xbox' },
      { emblem: 'keyboard', cutout: 'gaming-pc', label: 'PC' },
      { emblem: 'controller', cutout: 'nintendo', label: 'Nintendo' },
    ],
  },
  Q049: { mode: 'duel', left: 'stick', right: 'pitch-board' },
  Q050: { mode: 'duel', left: 'palm-chopper', right: 'cowboy', leftCutout: 'gta', rightCutout: 'red-dead' },
  Q051: { mode: 'duel', left: 'campfire', right: 'rank-badge' },
  Q052: { mode: 'duel', left: 'dark-card', right: 'light-card' },
  Q053: { mode: 'duel', left: 'wave-disc', right: 'lossless', leftCutout: 'spotify', rightCutout: 'apple-music' },
  Q054: { mode: 'duel', left: 'wire-jack', right: 'earbuds', leftCutout: 'wired-earphones', rightCutout: 'airpods' },
  Q055: { mode: 'duel', left: 'laptop', right: 'tower', leftCutout: 'macbook', rightCutout: 'windows-pc' },
  Q056: { mode: 'duel', left: 'vertical-frame', right: 'cinema-frame' },
  Q057: { mode: 'duel', left: 'pickaxe', right: 'bus', leftCutout: 'minecraft', rightCutout: 'fortnite' },
  Q058: { mode: 'duel', left: 'notif-bell', right: 'moon' },
  Q059: { mode: 'center', left: 'pizza-pineapple', right: 'pizza-pineapple', center: 'pizza-pineapple', centerCutout: 'pineapple-pizza' },
  Q060: { mode: 'duel', left: 'espresso', right: 'teapot', leftCutout: 'coffee', rightCutout: 'tea' },
  Q061: { mode: 'duel', left: 'pancakes', right: 'avocado-egg', leftCutout: 'pancakes', rightCutout: 'eggs-avocado' },
  Q062: { mode: 'duel', left: 'fries-crisp', right: 'fries-soft', leftCutout: 'crispy-fries', rightCutout: 'thick-fries' },
  Q063: { mode: 'duel', left: 'wing-flat', right: 'wing-drum', leftCutout: 'wing-flat', rightCutout: 'wing-drumstick' },
  Q064: { mode: 'duel', left: 'ice-glass', right: 'carafe', leftCutout: 'ice-water', rightCutout: 'room-water' },
  Q065: { mode: 'duel', left: 'bottle', right: 'can', leftCutout: 'coke', rightCutout: 'pepsi' },
  Q066: { mode: 'duel', left: 'chili', right: 'bowl', leftCutout: 'chili' },
  Q067: { mode: 'duel', left: 'skewer', right: 'cloche', leftCutout: 'street-food', rightCutout: 'fancy-cloche' },
  Q068: { mode: 'center', left: 'forks', right: 'forks', center: 'forks' },
  Q069: { mode: 'duel', left: 'cacao', right: 'vanilla', leftCutout: 'chocolate', rightCutout: 'vanilla' },
  Q070: { mode: 'duel', left: 'burger', right: 'pizza', leftCutout: 'burger', rightCutout: 'pizza' },
  Q071: { mode: 'duel', left: 'skillet', right: 'takeout', leftCutout: 'cooking-skillet', rightCutout: 'delivery-bag' },
  Q072: { mode: 'duel', left: 'sunrise', right: 'clock-3am' },
  Q073: { mode: 'duel', left: 'chat', right: 'call' },
  Q074: { mode: 'duel', left: 'voice-wave', right: 'summary' },
  Q075: { mode: 'duel', left: 'double-tick', right: 'single-tick' },
  Q076: { mode: 'duel', left: 'alarm-1', right: 'alarm-12' },
  Q077: { mode: 'duel', left: 'plane-window', right: 'aisle' },
  Q078: { mode: 'duel', left: 'droplets', right: 'pillow' },
  Q079: { mode: 'duel', left: 'map-route', right: 'ticket-crumpled' },
  Q080: { mode: 'duel', left: 'hoodie-rain', right: 'sunglasses' },
  Q081: { mode: 'duel', left: 'dog', right: 'cat-black', leftCutout: 'dog', rightCutout: 'cat' },
  Q082: { mode: 'duel', left: 'watch', right: 'sneaker-late' },
  Q083: { mode: 'duel', left: 'loop-play', right: 'clapper' },
  Q084: { mode: 'duel', left: 'prism', right: 'cushion' },
  Q085: { mode: 'duel', left: 'chalkboard', right: 'receipt' },
  Q086: { mode: 'duel', left: 'wrench', right: 'ear-tea' },
  Q087: { mode: 'duel', left: 'olive', right: 'rook' },
  Q088: { mode: 'duel', left: 'rings-3', right: 'crowd' },
  Q089: { mode: 'duel', left: 'gears', right: 'calendar-x' },
  Q090: { mode: 'duel', left: 'lamp', right: 'compass' },
  Q091: { mode: 'duel', left: 'brain', right: 'heart' },
  Q092: { mode: 'duel', left: 'vault', right: 'pass' },
  Q093: { mode: 'duel', left: 'padlock', right: 'lens' },
  Q094: { mode: 'duel', left: 'hands', right: 'wax-letter' },
  Q095: { mode: 'duel', left: 'door-closed', right: 'megaphone' },
  Q096: { mode: 'duel', left: 'door', right: 'wheel', leftCutout: 'door', rightCutout: 'wheel' },
  Q097: { mode: 'duel', left: 'guys-100', right: 'gorilla', rightCutout: 'gorilla' },
  Q098: { mode: 'duel', left: 'cereal', right: 'milk-pour', leftCutout: 'cereal', rightCutout: 'milk' },
  Q099: { mode: 'center', left: 'water-crown', right: 'water-crown', center: 'water-crown', centerCutout: 'water-drop' },
  Q100: { mode: 'duel', left: 'hotdog', right: 'sandwich', leftCutout: 'hotdog', rightCutout: 'sandwich' },
  Q101: { mode: 'duel', left: 'pocket-watch', right: 'hourglass', leftCutout: 'pocket-watch' },
  Q102: { mode: 'duel', left: 'wireframe', right: 'portal' },
  Q103: { mode: 'duel', left: 'ufo', right: 'earth-dot', leftCutout: 'ufo', rightCutout: 'earth' },
  Q104: { mode: 'duel', left: 'flip-date', right: 'envelope' },
  Q105: { mode: 'duel', left: 'mobius', right: 'leaf' },
  Q106: { mode: 'duel', left: 'giant-duck', right: 'tiny-horses', leftCutout: 'duck', rightCutout: 'horse' },
};

export const CUSTOM_BADGES = [
  { id: 'stamp-lightning', label: 'Spark Duel' },
  { id: 'stamp-flame', label: 'Heat Check' },
  { id: 'stamp-crown', label: 'Crown Pick' },
  { id: 'stamp-heart', label: 'Closest Friends' },
  { id: 'stamp-blade', label: 'Rivalry' },
  { id: 'stamp-orbit', label: '2 AM Thought' },
  { id: 'stamp-plate', label: 'Food Take' },
  { id: 'stamp-vinyl', label: 'Sound Check' },
] as const;
