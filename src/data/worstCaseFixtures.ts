import type { FriendRecord } from '../types/stance';
import { SEED_FRIENDS } from './mockGraph';

/**
 * Isolated worst-case chaos fixture dynamically imported only when ?qa=worst is active.
 */
export const WORST_CASE_FRIENDS: FriendRecord[] = [
  {
    profile: {
      id: 'wc-1',
      handle: 'aleksandra_wisniewska',
      displayName: 'Aleksandra Wiśniewska-Kowalczyk',
      monogramColor: '#1849C6',
      createdAt: '2026-10-01T00:00:00Z',
    },
    status: 'accepted',
    stances: SEED_FRIENDS[0].stances,
  },
  {
    profile: {
      id: 'wc-2',
      handle: 'dangthingochan_longhandle',
      displayName: 'Đặng Thị Ngọc Hân',
      monogramColor: '#C84B0F',
      createdAt: '2026-10-02T00:00:00Z',
    },
    status: 'accepted',
    stances: SEED_FRIENDS[1].stances,
  },
  {
    profile: {
      id: 'wc-3',
      handle: 'noor_alhuda',
      displayName: 'نور الهدى عبد الرحمن',
      monogramColor: '#0E6B47',
      createdAt: '2026-10-03T00:00:00Z',
    },
    status: 'accepted',
    stances: SEED_FRIENDS[2].stances,
  },
  {
    profile: {
      id: 'wc-4',
      handle: 'j',
      displayName: 'Jo',
      monogramColor: '#B42B4F',
      createdAt: '2026-10-04T00:00:00Z',
    },
    status: 'accepted',
    stances: { Q001: 'Team Iron Man' },
  },
  {
    profile: {
      id: 'wc-5',
      handle: 'chris_montgomery_iii',
      displayName: 'Christopher Alexander Montgomery III',
      monogramColor: '#0B6170',
      createdAt: '2026-10-05T00:00:00Z',
    },
    status: 'accepted',
    stances: SEED_FRIENDS[3].stances,
  },
  {
    profile: {
      id: 'wc-6',
      handle: 'bart_northwind',
      displayName: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
      monogramColor: '#273768',
      createdAt: '2026-10-06T00:00:00Z',
    },
    status: 'pending_incoming',
    stances: {},
  },
];
