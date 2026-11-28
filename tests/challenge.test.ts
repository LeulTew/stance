import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildChallengeShareUrl, decodeChallengePayload } from '../src/lib/challenge';
import type { StanceQuestion } from '../src/types/stance';

function makeCustomQuestion(overrides: Partial<StanceQuestion> = {}): StanceQuestion {
  return {
    id: 'C_SHARE_1',
    question: 'coffee or tea',
    category: 'Food & Drinks',
    audienceRaw: 'everyone',
    audienceTags: ['everyone'],
    heatLevel: 'Chill',
    options: ['Coffee', 'Tea'],
    allowBoth: false,
    allowNeither: false,
    visualAssetConcept: 'custom',
    isCustom: true,
    ...overrides,
  };
}

function decodeFromShareUrl(url: string) {
  const encoded = url.split('/verdict/')[1] ?? '';
  return decodeChallengePayload(encoded);
}

describe('buildChallengeShareUrl & decodeChallengePayload', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { location: { origin: 'https://stance.test' } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('strips base64 customImageUrl and optionImages while keeping visualBadgeId and optionArtIds', () => {
    const base64Photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
    const customQuestion = makeCustomQuestion({
      visualBadgeId: 'fire',
      optionArtIds: ['item:coffee', 'item:tea'],
      customImageUrl: base64Photo,
      optionImages: [base64Photo, base64Photo],
    });

    const url = buildChallengeShareUrl({
      senderName: 'Sam',
      senderHandle: 'sam',
      senderColor: '#D6F84A',
      deckTitle: 'Late night',
      deckId: 'custom',
      questionIds: [customQuestion.id],
      myStances: { [customQuestion.id]: 'Coffee' },
      customQuestions: [customQuestion],
    });

    expect(url.startsWith('https://stance.test/verdict/')).toBe(true);
    const decoded = decodeFromShareUrl(url);
    expect(decoded).not.toBeNull();
    expect(decoded?.answers).toEqual([[customQuestion.id, 'Coffee']]);
    expect(decoded?.questionIds).toEqual([customQuestion.id]);
    expect(decoded?.customQuestions).toHaveLength(1);

    const embedded = decoded!.customQuestions![0];
    expect(embedded.customImageUrl).toBeUndefined();
    expect(embedded.optionImages).toBeUndefined();
    expect(embedded.visualBadgeId).toBe('fire');
    expect(embedded.optionArtIds).toEqual(['item:coffee', 'item:tea']);
  });

  it('preserves answers: [] and questionIds when allowEmptyAnswers is true', () => {
    const stackIds = ['Q001', 'Q002', 'Q003'];
    const url = buildChallengeShareUrl({
      senderName: 'Sam',
      senderHandle: 'sam',
      senderColor: '#D6F84A',
      deckTitle: 'My stack',
      deckId: 'stack-1',
      questionIds: stackIds,
      myStances: { Q099: 'Cats' },
      allowEmptyAnswers: true,
    });

    const decoded = decodeFromShareUrl(url);
    expect(decoded).not.toBeNull();
    expect(decoded?.answers).toEqual([]);
    expect(decoded?.questionIds).toEqual(stackIds);

    const fallbackUrl = buildChallengeShareUrl({
      senderName: 'Sam',
      senderHandle: 'sam',
      senderColor: '#D6F84A',
      deckTitle: 'My stack',
      deckId: 'stack-1',
      questionIds: stackIds,
      myStances: { Q099: 'Cats' },
    });

    const fallbackDecoded = decodeFromShareUrl(fallbackUrl);
    expect(fallbackDecoded?.answers).toEqual([['Q099', 'Cats']]);
    expect(fallbackDecoded?.questionIds).toEqual(stackIds);
  });
});
