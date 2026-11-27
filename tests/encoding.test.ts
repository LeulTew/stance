import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** A file saved in a legacy encoding ships broken characters (for example in share text). */
describe('source files', () => {
  const root = path.join(__dirname, '..');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx|css|json|sql|mjs|html|webmanifest)$/.test(e.name)) files.push(p);
    }
  };
  ['src', 'supabase', 'scripts', 'public', 'tests'].forEach((d) => walk(path.join(root, d)));
  files.push(path.join(root, 'index.html'));

  it('are all valid UTF-8', () => {
    const bad = files.filter((f) => {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(f));
        return false;
      } catch {
        return true;
      }
    });
    expect(bad.map((f) => path.relative(root, f))).toEqual([]);
  });
});
