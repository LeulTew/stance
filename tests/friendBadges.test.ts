import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FriendRecord } from '../src/types/stance';

const storeState = {
  user: {
    id: 'u_me',
    handle: 'abel',
    displayName: 'Abel',
    monogramColor: '#D6F84A',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  authState: 'signedIn' as const,
  sync: { online: true, syncing: false, pending: 0, lastSyncedAt: Date.now(), error: null, persistent: true },
  friends: [] as FriendRecord[],
  friendSuggestions: [],
  stances: {},
  packs: [{ id: 'quick-15', name: 'Quick 15', bestFor: 'Fast start', questionIds: ['Q001'] }],
  allQuestions: [],
  customQuestions: [],
  refreshCircle: vi.fn(async () => {}),
  refreshSuggestions: vi.fn(async () => {}),
  searchFriends: vi.fn(async () => []),
  addFriendByHandle: vi.fn(async () => ({ ok: true, message: 'Sent' })),
  acceptFriend: vi.fn(async () => {}),
  declineFriend: vi.fn(async () => {}),
  removeFriend: vi.fn(async () => {}),
};

let mockedGuesses: Array<{ seen: boolean }> = [];

vi.mock('../src/store/useAppStore', () => ({
  useAppStore: () => storeState,
}));

vi.mock('../src/lib/guessRemote', () => ({
  useGuessesAboutMe: () => mockedGuesses,
}));

import { DockBar } from '../src/components/Shell';
import { FriendsPage } from '../src/pages/FriendsPage';

function makeFriend(id: string, handle: string, status: FriendRecord['status']): FriendRecord {
  return {
    profile: {
      id,
      handle,
      displayName: handle,
      monogramColor: '#5CA8FF',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    status,
    stances: {},
  };
}

describe('incoming friend request badges', () => {
  beforeEach(() => {
    storeState.friends = [];
    mockedGuesses = [];
    vi.stubGlobal('location', { origin: 'https://where-u-stand.vercel.app', search: '', hash: '' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders incoming request count badge on the bottom nav Friends button only when pending requests or unseen guesses exist', () => {
    const emptyHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/'] }, createElement(DockBar))
    );
    expect(emptyHtml).not.toContain('data-testid="dock-friends-badge"');

    storeState.friends = [
      makeFriend('u_1', 'bethel', 'pending_incoming'),
      makeFriend('u_2', 'caleb', 'pending_incoming'),
      makeFriend('u_3', 'dina', 'pending_outgoing'),
      makeFriend('u_4', 'evan', 'accepted'),
    ];
    const twoReqHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/'] }, createElement(DockBar))
    );
    expect(twoReqHtml).toContain('data-testid="dock-friends-badge"');
    expect(twoReqHtml).toContain('>2<span class="sr-only"> new in friends</span>');

    mockedGuesses = [{ seen: false }, { seen: true }];
    const combinedHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/friends'] }, createElement(DockBar))
    );
    expect(combinedHtml).toContain('>3<span class="sr-only"> new in friends</span>');
  });

  it('renders incoming request count badge inside the Requests page switcher button on FriendsPage', () => {
    const noReqHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/friends'] }, createElement(FriendsPage))
    );
    expect(noReqHtml).not.toContain('data-testid="tab-badge-requests"');

    storeState.friends = [
      makeFriend('u_1', 'bethel', 'pending_incoming'),
      makeFriend('u_2', 'caleb', 'pending_incoming'),
      makeFriend('u_3', 'dina', 'pending_outgoing'),
    ];

    // Badge renders when defaulting to Requests tab AND when viewing Circle tab
    const defaultHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/friends'] }, createElement(FriendsPage))
    );
    expect(defaultHtml).toContain('data-testid="tab-badge-requests"');
    expect(defaultHtml).toContain('>2<span class="sr-only"> new</span>');

    const circleTabHtml = renderToStaticMarkup(
      createElement(MemoryRouter, { initialEntries: ['/friends?tab=circle'] }, createElement(FriendsPage))
    );
    expect(circleTabHtml).toContain('data-testid="tab-badge-requests"');
    expect(circleTabHtml).toContain('>2<span class="sr-only"> new</span>');
  });
});
