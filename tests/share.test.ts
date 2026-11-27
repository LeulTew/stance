import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberReturn, takeReturnPath } from '../src/lib/share';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  vi.stubGlobal('location', { pathname: '/verdict/abc', search: '?x=1' });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-28T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('return after sharing', () => {
  it('gives back the page the player shared from, once', () => {
    rememberReturn();
    expect(takeReturnPath()).toBe('/verdict/abc?x=1');
    expect(takeReturnPath()).toBeNull();
  });

  it('forgets it after 30 minutes', () => {
    rememberReturn();
    vi.setSystemTime(new Date('2026-11-28T10:31:00Z'));
    expect(takeReturnPath()).toBeNull();
  });

  it('never sends the app to another site', () => {
    store.set('stance_return', JSON.stringify({ path: '//evil.example/x', at: Date.now() }));
    expect(takeReturnPath()).toBeNull();
    store.set('stance_return', JSON.stringify({ path: 'https://evil.example', at: Date.now() }));
    expect(takeReturnPath()).toBeNull();
    store.set('stance_return', 'not json');
    expect(takeReturnPath()).toBeNull();
  });
});
