import { describe, expect, it } from 'vitest';
import { CURRENT_RELEASE_ID, isReleaseUnseen, releaseStorageKey } from '../src/lib/releases';

describe('in-app releases', () => {
  it('shows current release only until dismissed on server or local storage', () => {
    expect(isReleaseUnseen(undefined, null)).toBe(true);
    expect(isReleaseUnseen('older_release', 'older_release')).toBe(true);
    expect(isReleaseUnseen(CURRENT_RELEASE_ID, null)).toBe(false);
    expect(isReleaseUnseen(undefined, CURRENT_RELEASE_ID)).toBe(false);
  });

  it('namespaces release keys per owner', () => {
    expect(releaseStorageKey('u1')).toBe('stance.seenRelease.u1');
    expect(releaseStorageKey('')).toBe('stance.seenRelease.anon');
  });
});
