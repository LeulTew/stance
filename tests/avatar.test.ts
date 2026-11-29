import { describe, expect, it } from 'vitest';
import {
  AVATAR_SPEC,
  AVATAR_STYLES,
  type AvatarStyleId,
  formatAvatarSpec,
  parseAvatarSpec,
  pickRandomSwatch,
  randomAvatarSeed,
  randomAvatarSpec,
  renderAvatarDataUri,
} from '../src/lib/avatar';
import { AVATAR_SWATCHES } from '../src/theme/palette';

describe('avatar core helpers', () => {
  it('exposes all 4 DiceBear styles with expected metadata', () => {
    expect(AVATAR_STYLES.map((s) => s.id)).toEqual(['thumbs', 'bottts', 'lorelei', 'pixel']);
    expect(AVATAR_STYLES).toEqual([
      { id: 'thumbs', label: 'Thumbs', tagline: 'Wild shapes' },
      { id: 'bottts', label: 'Bots', tagline: 'Arcade bots' },
      { id: 'lorelei', label: 'Sketch', tagline: 'Ink portraits' },
      { id: 'pixel', label: '8-Bit', tagline: 'Retro grid' },
    ]);
  });

  it('parses valid specs and rejects invalid specs cleanly', () => {
    expect(parseAvatarSpec('thumbs:abc_12-x')).toEqual({ style: 'thumbs', seed: 'abc_12-x' });
    expect(parseAvatarSpec('bottts:z')).toEqual({ style: 'bottts', seed: 'z' });
    expect(parseAvatarSpec('lorelei:123456789012345678901234')).toEqual({
      style: 'lorelei',
      seed: '123456789012345678901234',
    });
    expect(parseAvatarSpec('pixel:a0')).toEqual({ style: 'pixel', seed: 'a0' });

    expect(parseAvatarSpec(null)).toBeNull();
    expect(parseAvatarSpec(undefined)).toBeNull();
    expect(parseAvatarSpec('')).toBeNull();
    expect(parseAvatarSpec('thumbs:')).toBeNull();
    expect(parseAvatarSpec('unknown:abc123')).toBeNull();
    expect(parseAvatarSpec('thumbs:ABC123')).toBeNull();
    expect(parseAvatarSpec('thumbs:abc!@#')).toBeNull();
    expect(parseAvatarSpec('thumbs:1234567890123456789012345')).toBeNull();
    expect(parseAvatarSpec('thumbs:abc 123')).toBeNull();
  });

  it('formats and sanitizes seeds with fallback random seed when empty', () => {
    expect(formatAvatarSpec('bottts', '  My_Handle-01!!  ')).toBe('bottts:my_handle-01');
    expect(formatAvatarSpec('pixel', 'a'.repeat(40))).toBe(`pixel:${'a'.repeat(24)}`);

    const fallback = formatAvatarSpec('lorelei', '!!!   @@@');
    expect(fallback).toMatch(AVATAR_SPEC);
    expect(parseAvatarSpec(fallback)?.style).toBe('lorelei');
    expect(parseAvatarSpec(fallback)?.seed).toMatch(/^[a-z0-9]{6}$/);
  });

  it('generates valid random seeds, specs, and palette swatches', () => {
    for (let i = 0; i < 20; i++) {
      expect(randomAvatarSeed()).toMatch(/^[a-z0-9]{6}$/);
      const anySpec = randomAvatarSpec();
      expect(anySpec).toMatch(AVATAR_SPEC);
      const swatch = pickRandomSwatch(AVATAR_SWATCHES);
      expect(AVATAR_SWATCHES).toContain(swatch);
    }

    const styles: AvatarStyleId[] = ['thumbs', 'bottts', 'lorelei', 'pixel'];
    for (const style of styles) {
      const spec = randomAvatarSpec(style);
      expect(parseAvatarSpec(spec)).toEqual({
        style,
        seed: expect.stringMatching(/^[a-z0-9]{6}$/),
      });
    }

    expect(pickRandomSwatch([])).toBe('#d6f84a');
  });

  it('renders SVG data URIs across all 4 styles and handles invalid specs', () => {
    const styles: AvatarStyleId[] = ['thumbs', 'bottts', 'lorelei', 'pixel'];
    for (const style of styles) {
      const uri = renderAvatarDataUri(`${style}:test_seed-1`, '#FF5A47', 128);
      expect(uri).not.toBeNull();
      expect(uri!.startsWith('data:image/svg+xml;utf8,')).toBe(true);
      const decoded = decodeURIComponent(uri!);
      expect(decoded).toContain('<svg');
      expect(decoded).toContain('#ff5a47');
    }

    expect(renderAvatarDataUri('invalid:seed', '#FF5A47')).toBeNull();
    expect(renderAvatarDataUri('', '#FF5A47')).toBeNull();
    expect(renderAvatarDataUri('thumbs:bad!', '#FF5A47')).toBeNull();
  });

  it('normalizes background hex colors and hits the memoized cache consistently', () => {
    const withHash = renderAvatarDataUri('thumbs:cache01', '#FF9A2E', 96);
    const withoutHash = renderAvatarDataUri('thumbs:cache01', 'ff9a2e', 96);
    expect(withHash).toBe(withoutHash);

    const invalidColor = renderAvatarDataUri('thumbs:cache02', 'not-a-color', 64);
    const defaultColor = renderAvatarDataUri('thumbs:cache02', '#d6f84a', 64);
    expect(invalidColor).toBe(defaultColor);

    const differentSize = renderAvatarDataUri('thumbs:cache01', '#FF9A2E', 160);
    expect(differentSize).not.toBe(withHash);

    // Bounded LRU cache eviction safety beyond MAX_CACHE (250)
    for (let i = 0; i < 270; i++) {
      const uri = renderAvatarDataUri(`pixel:seed_${i}`, '#5CA8FF', 64);
      expect(uri).toBeTypeOf('string');
    }
    const recomputed = renderAvatarDataUri('thumbs:cache01', '#FF9A2E', 96);
    expect(recomputed).toBe(withHash);
  });
});
