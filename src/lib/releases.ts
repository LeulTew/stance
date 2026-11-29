export interface AppRelease {
  id: string;
  badge: string;
  title: string;
  body: string;
}

export const CURRENT_RELEASE_ID = 'stacks_v2_2026_11';

export const CURRENT_RELEASE: AppRelease = {
  id: CURRENT_RELEASE_ID,
  badge: 'New',
  title: 'Stacks + sticker faces',
  body: '2-15 card stacks & DiceBear stickers.',
};

const STORAGE_PREFIX = 'stance.seenRelease.';

export function releaseStorageKey(ownerKey: string): string {
  return `${STORAGE_PREFIX}${ownerKey || 'anon'}`;
}

export function readDismissedRelease(ownerKey: string): string | null {
  try {
    return window.localStorage.getItem(releaseStorageKey(ownerKey));
  } catch {
    return null;
  }
}

export function writeDismissedRelease(ownerKey: string, releaseId: string): void {
  try {
    window.localStorage.setItem(releaseStorageKey(ownerKey), releaseId);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function isReleaseUnseen(seenRelease: string | null | undefined, dismissedLocally: string | null): boolean {
  if (seenRelease === CURRENT_RELEASE_ID) return false;
  if (dismissedLocally === CURRENT_RELEASE_ID) return false;
  return true;
}
