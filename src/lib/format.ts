const graphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

const pluralRules =
  typeof Intl !== 'undefined' ? new Intl.PluralRules('en-US') : null;

const numberFormatter =
  typeof Intl !== 'undefined' ? new Intl.NumberFormat('en-US') : null;

export function firstGrapheme(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '?';
  if (graphemeSegmenter) {
    for (const seg of graphemeSegmenter.segment(trimmed)) {
      return seg.segment;
    }
  }
  return Array.from(trimmed)[0] ?? '?';
}

/**
 * Grapheme-safe initials supporting emojis, stacked diacritics, CJK, RTL, and suffixes.
 */
export function getInitials(rawName: string | null | undefined, handleFallback?: string): string {
  const cleaned = (rawName ?? '').trim().replace(/\s+/g, ' ');
  const source = cleaned || (handleFallback ?? '').replace(/^@/, '').trim();
  if (!source) return '?';

  const parts = source.split(' ').filter(Boolean);
  if (parts.length === 1) {
    const single = firstGrapheme(parts[0]);
    return /\p{L}/u.test(single) ? single.toUpperCase() : single;
  }

  const meaningful = parts.filter(
    (p, idx) => idx === 0 || !/^(I|II|III|IV|V|Jr\.?|Sr\.?)$/i.test(p)
  );
  const first = firstGrapheme(meaningful[0] ?? parts[0]);
  const last = firstGrapheme(meaningful[meaningful.length - 1] ?? parts[parts.length - 1]);

  const fOut = /\p{L}/u.test(first) ? first.toUpperCase() : first;
  const lOut = /\p{L}/u.test(last) ? last.toUpperCase() : last;
  if (meaningful.length <= 1) return fOut;
  return fOut === lOut && parts.length === 1 ? fOut : `${fOut}${lOut}`;
}

export function formatCount(value: number | null | undefined): string {
  const safe = Number.isFinite(value) ? Number(value) : 0;
  return numberFormatter ? numberFormatter.format(safe) : String(safe);
}

export function formatPlural(
  count: number,
  singular: string,
  plural?: string
): string {
  const safe = Number.isFinite(count) ? count : 0;
  const form = pluralRules ? pluralRules.select(safe) : safe === 1 ? 'one' : 'other';
  const word = form === 'one' ? singular : (plural ?? `${singular}s`);
  return `${formatCount(safe)}\u00A0${word}`;
}

export function sanitizeHandle(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 24);
}

const PROPER_NOUN_PHRASES: Array<[RegExp, string]> = [
  [/\biron man\b/gi, 'Iron Man'],
  [/\bteam iron man\b/gi, 'Team Iron Man'],
  [/\bteam cap\b/gi, 'Team Cap'],
  [/\bspiderman\b/gi, 'Spider-Man'],
  [/\bbreaking bad\b/gi, 'Breaking Bad'],
  [/\bgame of thrones\b/gi, 'Game of Thrones'],
  [/\bthe office\b/gi, 'The Office'],
  [/\beverything\b/gi, 'everything'],
  [/\bgoku\b/gi, 'Goku'],
  [/\bvegeta\b/gi, 'Vegeta'],
  [/\bnaruto\b/gi, 'Naruto'],
  [/\bsasuke\b/gi, 'Sasuke'],
  [/\bluffy\b/gi, 'Luffy'],
  [/\bzoro\b/gi, 'Zoro'],
  [/\bone piece\b/gi, 'One Piece'],
  [/\bbleach\b/gi, 'Bleach'],
  [/\bgojo\b/gi, 'Gojo'],
  [/\bsukuna\b/gi, 'Sukuna'],
  [/\beren\b/gi, 'Eren'],
  [/\bitachi\b/gi, 'Itachi'],
  [/\bregular show\b/gi, 'Regular Show'],
  [/\badventure time\b/gi, 'Adventure Time'],
  [/\bben 10\b/gi, 'Ben 10'],
  [/\bavatar the last airbender\b/gi, 'Avatar: The Last Airbender'],
  [/\bkendrick\b/gi, 'Kendrick'],
  [/\bdrake\b/gi, 'Drake'],
  [/\btupac\b/gi, 'Tupac'],
  [/\bbiggie\b/gi, 'Biggie'],
  [/\brihanna\b/gi, 'Rihanna'],
  [/\bbeyonce\b/gi, 'Beyonce'],
  [/\bthe weeknd\b/gi, 'The Weeknd'],
  [/\bfrank ocean\b/gi, 'Frank Ocean'],
  [/\bkanye\b/gi, 'Kanye'],
  [/\brnb\b/gi, 'R&B'],
  [/\bafrobeats\b/gi, 'Afrobeats'],
  [/\bmessi\b/gi, 'Messi'],
  [/\bronaldo\b/gi, 'Ronaldo'],
  [/\bjordan\b/gi, 'Jordan'],
  [/\blebron\b/gi, 'LeBron'],
  [/\bkobe\b/gi, 'Kobe'],
  [/\breal madrid\b/gi, 'Real Madrid'],
  [/\bbarca\b/gi, 'Barca'],
  [/\barsenal\b/gi, 'Arsenal'],
  [/\bman utd\b/gi, 'Man Utd'],
  [/\bchelsea\b/gi, 'Chelsea'],
  [/\bliverpool\b/gi, 'Liverpool'],
  [/\bverstappen\b/gi, 'Verstappen'],
  [/\bhamilton\b/gi, 'Hamilton'],
  [/\bneymar\b/gi, 'Neymar'],
  [/\bhazard\b/gi, 'Hazard'],
  [/\bufc\b/gi, 'UFC'],
  [/\bmma\b/gi, 'MMA'],
  [/\biphone\b/gi, 'iPhone'],
  [/\bandroid\b/gi, 'Android'],
  [/\bplaystation\b/gi, 'PlayStation'],
  [/\bxbox\b/gi, 'Xbox'],
  [/\bpc\b/gi, 'PC'],
  [/\bfifa\b/gi, 'FIFA'],
  [/\bea fc\b/gi, 'EA FC'],
  [/\bpes\b/gi, 'PES'],
  [/\befootball\b/gi, 'eFootball'],
  [/\bgta\b/gi, 'GTA'],
  [/\bred dead redemption\b/gi, 'Red Dead Redemption'],
  [/\bspotify\b/gi, 'Spotify'],
  [/\bapple music\b/gi, 'Apple Music'],
  [/\bmac\b/gi, 'Mac'],
  [/\bwindows\b/gi, 'Windows'],
  [/\btiktok\b/gi, 'TikTok'],
  [/\byoutube\b/gi, 'YouTube'],
  [/\bminecraft\b/gi, 'Minecraft'],
  [/\bfortnite\b/gi, 'Fortnite'],
  [/\bcoke\b/gi, 'Coke'],
  [/\bpepsi\b/gi, 'Pepsi'],
  [/\bgryffindor\b/gi, 'Gryffindor'],
  [/\bslytherin\b/gi, 'Slytherin'],
  [/\bravenclaw\b/gi, 'Ravenclaw'],
  [/\bhufflepuff\b/gi, 'Hufflepuff'],
  [/\bbatman\b/gi, 'Batman'],
  [/\bsuperman\b/gi, 'Superman'],
  [/\btobey\b/gi, 'Tobey'],
  [/\bandrew\b/gi, 'Andrew'],
  [/\btom\b/gi, 'Tom'],
  [/\bjedi\b/gi, 'Jedi'],
  [/\bsith\b/gi, 'Sith'],
  [/\bjerry\b/gi, 'Jerry'],
  [/\bthanos\b/gi, 'Thanos'],
  [/\bmarvel\b/gi, 'Marvel'],
  [/\bdc\b/gi, 'DC'],
  [/\blight\b/gi, 'Light'],
  [/\bkira\b/gi, 'Kira'],
  [/\bshonen\b/gi, 'Shonen'],
  [/\bseinen\b/gi, 'Seinen'],
  [/\bavatar\b/gi, 'Avatar'],
  [/\bim\b/gi, "I'm"],
];

export function capitalizePrompt(raw: string): string {
  let out = raw.trim();
  if (!out) return '';
  for (const [pattern, replacement] of PROPER_NOUN_PHRASES) {
    out = out.replace(pattern, replacement);
  }
  // Keep case of "The Office or Friends" & "Prem team check ... City" & iPhone intact
  out = out.replace(/\bor friends\b/g, 'or Friends');
  out = out.replace(/\bor city\b/g, 'or City');
  return out.startsWith('iPhone')
    ? out
    : out.charAt(0).toUpperCase() + out.slice(1);
}

/**
 * Shared WCAG-verified semantic compatibility % color scale across Friends, Profile, and Verdict.
 */
export function getCompatibilityColorClass(percent: number, overlapCount: number): string {
  if (overlapCount === 0) return 'text-[var(--ink-muted)]';
  if (percent >= 68) return 'text-[#0E6B47] dark:text-[#7AD7AF]';
  if (percent >= 48) return 'text-[var(--ink-primary)]';
  return 'text-[var(--accent-text)]';
}
