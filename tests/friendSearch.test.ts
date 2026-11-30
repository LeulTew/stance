import { afterEach, describe, expect, it } from 'vitest';
import { extractHandleOrQuery, resolveInviteShareUrl } from '../src/lib/friendSearch';
import { bootRuntime, resetRuntimeForTests } from '../src/lib/runtime';

describe('friendSearch helpers', () => {
  afterEach(() => {
    resetRuntimeForTests();
  });

  it('extracts handles from /i/ links and Telegram startapp invites while keeping plain name searches intact', () => {
    expect(extractHandleOrQuery('https://where-u-stand.vercel.app/i/leul_dev')).toEqual({
      extractedHandle: 'leul_dev',
      searchQuery: 'leul_dev',
    });
    expect(extractHandleOrQuery('https://t.me/whereustandbot/app?startapp=i_sara_k')).toEqual({
      extractedHandle: 'sara_k',
      searchQuery: 'sara_k',
    });
    expect(extractHandleOrQuery('  @Abel_99  ')).toEqual({
      extractedHandle: null,
      searchQuery: 'Abel_99',
    });
    expect(extractHandleOrQuery('Sara Tesfaye')).toEqual({
      extractedHandle: null,
      searchQuery: 'Sara Tesfaye',
    });
  });

  it('builds web invite URL cleanly and respects TMA runtime when configured', () => {
    bootRuntime({
      location: { pathname: '/', search: '', hash: '', origin: 'https://where-u-stand.vercel.app' },
      navigator: {},
      matchMedia: () => false,
      history: { replaceState() {} },
    });
    expect(resolveInviteShareUrl('@Leul_Dev', 'https://where-u-stand.vercel.app')).toBe(
      'https://where-u-stand.vercel.app/i/leul_dev',
    );
  });
});
