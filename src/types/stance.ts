export type HeatLevel = 'Chill' | 'Debate' | 'War Zone';
export type SpiceLevel = 1 | 2 | 3;

export type QuestionCategory =
  | 'Movies & Fandoms'
  | 'Anime & Cartoons'
  | 'Music & Culture'
  | 'Sports'
  | 'Tech'
  | 'Gaming'
  | 'Food & Drinks'
  | 'Daily Habits'
  | 'Mindset & Relationships'
  | 'Social & Moral Wars'
  | 'Trivia & Mindbenders'
  | '2 AM Debates'
  | 'Ethio & Habesha'
  | 'After Dark'
  | 'Custom';

export interface TaxonomySubcategory {
  id: string;
  label: string;
  description: string;
}

export interface TaxonomyCategory {
  category: QuestionCategory;
  legacyAliases?: string[];
  colorHint: string;
  subcategories: TaxonomySubcategory[];
}

export interface StanceQuestion {
  id: string;
  question: string;
  category: QuestionCategory;
  subcategory?: string;
  spice?: SpiceLevel;
  triviaReveal?: string | null;
  audienceRaw: string;
  audienceTags: string[];
  heatLevel: HeatLevel;
  options: string[];
  allowBoth: boolean;
  allowNeither: boolean;
  visualAssetConcept: string;
  isCustom?: boolean;
  creatorHandle?: string;
  visualBadgeId?: string;
  optionArtIds?: Array<string | null>;
  optionImages?: Array<string | null>;
  customImageUrl?: string;
  createdAt?: number;
}

export interface CustomStack {
  id: string;
  name: string;
  questionIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface CuratedPack {
  id: string;
  name: string;
  sourceName: string;
  bestFor: string;
  questionIds: string[];
  telegramTemplate: string;
}

export interface UserProfile {
  id: string;
  handle: string;
  displayName: string;
  monogramColor: string;
  avatar?: string;
  seenRelease?: string;
  createdAt: string;
}

export interface FriendRecord {
  profile: UserProfile;
  status: 'accepted' | 'pending_incoming' | 'pending_outgoing';
  stances: Record<string, string>;
}

export interface FriendSuggestion {
  profile: UserProfile;
  mutualCount: number;
  mutualNames: string[];
  sharedQuestionsCount: number;
}

export interface FriendSearchResult {
  profile: UserProfile;
  relationship: 'none' | 'accepted' | 'pending_outgoing' | 'pending_incoming';
  mutualCount: number;
  mutualNames: string[];
  sharedQuestionsCount: number;
}

export type StanceChoice = string;

export interface DiscoveryInsight {
  id: string;
  kind: 'consensus' | 'rejection' | 'twins' | 'lone_wolf';
  questionId: string;
  questionText: string;
  category: QuestionCategory;
  headline: string;
  detail: string;
  choiceLabel: string;
  participantHandles: string[];
  highlightWords: string[];
}

export interface VerdictComparison {
  targetName: string;
  targetHandle: string;
  targetColor: string;
  targetAvatar?: string;
  matchPercent: number;
  verdictStamp: string;
  verdictNote: string;
  overlapCount: number;
  sameWavelength: Array<{
    question: StanceQuestion;
    myChoice: string;
    theirChoice: string;
  }>;
  instantWarZone: Array<{
    question: StanceQuestion;
    myChoice: string;
    theirChoice: string;
  }>;
  unansweredByMe: StanceQuestion[];
}

export interface ChallengePayloadV1 {
  v: 1;
  senderName: string;
  senderHandle: string;
  senderColor: string;
  senderAvatar?: string;
  deckTitle: string;
  deckId: string;
  questionIds?: string[];
  answers: Array<[string, string]>;
  customQuestions?: StanceQuestion[];
}
