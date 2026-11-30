import type { StanceQuestion } from '../types/stance';
import { tone } from './palette';

export interface Side {
  bg: string;
  fg: string;
}
export interface DuelTheme {
  /** Page background behind the question. */
  bg: string;
  /** Text color on that background. */
  fg: string;
  sides: Side[];
  /** Optional short line under the question, e.g. a rivalry nickname. */
  tag?: string;
}

const INK = '#15120f';
const BONE = '#f4eee4';
const s = (bg: string, fg: string): Side => ({ bg, fg });

/** Hand-made kits for the rivalries everyone knows. Colors follow the real teams, brands and characters. */
const SPECIAL: Record<string, DuelTheme> = {
  Q001: { bg: '#1b1d2b', fg: BONE, sides: [s('#b3121b', '#f2c14e'), s('#1f4aa8', BONE)], tag: 'Civil War' },
  Q002: { bg: '#1a1612', fg: BONE, sides: [s('#740001', '#e8b931'), s('#1a472a', '#c9cfc9'), s('#0e1a40', '#c9a15a'), s('#ecb939', INK)] },
  Q003: { bg: '#0f1a2e', fg: BONE, sides: [s('#24262b', '#f5c518'), s('#0b3d91', '#ffd23a')] },
  Q005: { bg: '#0d0f1c', fg: BONE, sides: [s('#2e7bff', BONE), s('#d7141a', BONE)] },
  Q006: { bg: '#f2d6a2', fg: INK, sides: [s('#7f8fa6', INK), s('#c68b4e', INK)] },
  Q013: { bg: '#15120f', fg: BONE, sides: [s('#ec1d24', BONE), s('#0476f2', BONE)] },
  Q014: { bg: '#1d2340', fg: BONE, sides: [s('#ff7a00', INK), s('#2f6fd6', BONE)], tag: 'Kakarot vs the Prince' },
  Q015: { bg: '#24203a', fg: BONE, sides: [s('#ff7b00', INK), s('#3b3f8f', BONE)] },
  Q016: { bg: '#0f3b4a', fg: BONE, sides: [s('#e63a2e', '#ffd84a'), s('#2c8a3c', BONE)] },
  Q017: { bg: '#121212', fg: BONE, sides: [s('#8c1c13', BONE), s('#e9e6df', INK)] },
  Q018: { bg: '#10131f', fg: BONE, sides: [s('#7ec8ff', INK), s('#a3151b', BONE)] },
  Q026: { bg: '#141210', fg: BONE, sides: [s('#c9a227', INK), s('#2b211b', '#d9b45a')] },
  Q027: { bg: '#141210', fg: BONE, sides: [s('#b7222a', BONE), s('#1d3f8f', BONE)], tag: 'West vs East' },
  Q028: { bg: '#1a1416', fg: BONE, sides: [s('#c41e3a', BONE), s('#e6b54a', INK)] },
  Q037: { bg: '#0e1a2b', fg: BONE, sides: [s('#75aadb', INK), s('#c8102e', BONE)], tag: 'The GOAT debate' },
  Q038: { bg: '#1a1410', fg: BONE, sides: [s('#ce1141', BONE), s('#fdb927', INK), s('#552583', '#fdb927')] },
  Q039: { bg: '#141414', fg: BONE, sides: [s('#f4f2ec', '#1b2a6b'), s('#a50044', '#edbb00')], tag: 'El Clasico' },
  Q040: { bg: '#38003c', fg: BONE, sides: [s('#db0007', BONE), s('#c8102e', '#f6eb61'), s('#1a1a1a', '#da291c'), s('#034694', BONE), s('#6cabdd', INK), s('#e90052', BONE)] },
  Q041: { bg: '#141210', fg: BONE, sides: [s('#d20a0a', BONE), s('#e8b931', INK)] },
  Q042: { bg: '#121217', fg: BONE, sides: [s('#1e3c78', '#ffcc00'), s('#00a19c', INK)] },
  Q047: { bg: '#1c1c1f', fg: BONE, sides: [s('#e8e8ed', INK), s('#3ddc84', INK)] },
  Q048: { bg: '#121212', fg: BONE, sides: [s('#0070d1', BONE), s('#107c10', BONE), s('#e8e6e1', INK), s('#e60012', BONE)] },
  Q050: { bg: '#1a120c', fg: BONE, sides: [s('#71b84b', INK), s('#a3191d', BONE)] },
  Q052: { bg: '#7a7268', fg: BONE, sides: [s('#15120f', BONE), s('#faf7f0', INK)] },
  Q053: { bg: '#141210', fg: BONE, sides: [s('#1ed760', INK), s('#fa243c', BONE)] },
  Q055: { bg: '#18181b', fg: BONE, sides: [s('#e3e3e8', INK), s('#0078d4', BONE)] },
  Q057: { bg: '#1c2a17', fg: BONE, sides: [s('#5d9b3a', INK), s('#8a3cf0', BONE)] },
  Q059: { bg: '#141210', fg: BONE, sides: [s('#ffd23f', INK), s('#1c2b5a', BONE)] },
  Q060: { bg: '#2a1a10', fg: BONE, sides: [s('#6f4428', BONE), s('#9cc56b', INK)] },
  Q065: { bg: '#141210', fg: BONE, sides: [s('#e41e2b', BONE), s('#004b93', BONE)] },
  Q072: { bg: '#2a2350', fg: BONE, sides: [s('#ffc94a', INK), s('#141a3c', '#d6dcff')] },
  Q081: { bg: '#f3e3c8', fg: INK, sides: [s('#c98a3e', INK), s('#3a3a3a', BONE)] },
  Q116: { bg: '#141720', fg: BONE, sides: [s('#1b1f2b', '#7ec8ff'), s('#faf7f0', INK)] },
  Q117: { bg: '#151218', fg: BONE, sides: [s('#c91b24', BONE), s('#17171d', '#ff4757')], tag: 'Passing the Mask' },
  Q121: { bg: '#141418', fg: BONE, sides: [s('#1d1d22', BONE), s('#d92027', '#ffd23f')] },
  Q125: { bg: '#27170e', fg: BONE, sides: [s('#efe2cc', INK), s('#4c2d19', BONE)], tag: 'Buna Rules' },
  Q135: { bg: '#181426', fg: BONE, sides: [s('#d6f84a', INK), s('#44e3d2', INK)] },
  Q137: { bg: '#221810', fg: BONE, sides: [s('#ffcb33', INK), s('#ff5a47', INK)] },
  Q143: { bg: '#24160e', fg: BONE, sides: [s('#3a2417', BONE), s('#f3e3c8', INK)], tag: 'Morning Abol' },
  Q149: { bg: '#131d2b', fg: BONE, sides: [s('#4da6ff', INK), s('#e8f4ff', INK)], tag: 'Addis Streets' },
  Q155: { bg: '#1d1215', fg: BONE, sides: [s('#d72638', BONE), s('#efe8dc', INK)], tag: 'Friday 4:45 PM' },
  Q160: { bg: '#16131c', fg: BONE, sides: [s('#b3121b', BONE), s('#d93829', '#fff4d4'), s('#1f4aa8', BONE)] },
  Q161: { bg: '#141218', fg: BONE, sides: [s('#b3121b', BONE), s('#1f4aa8', BONE)], tag: 'Spider-Man Saves' },
};

export function duelTheme(q: StanceQuestion): DuelTheme {
  const special = SPECIAL[q.id];
  if (special) return { ...special, sides: q.options.map((_, i) => special.sides[i] ?? s(BONE, INK)) };
  const t = tone(q.category);
  // Default: the category color is the stage, one side light and one side dark so they read as opponents.
  const sides = q.options.length === 2 ? [s(BONE, INK), s(INK, BONE)] : q.options.map(() => s(BONE, INK));
  return { bg: t.bg, fg: INK, sides };
}
