import LZString from 'lz-string';
import type { ChallengePayloadV1, StanceQuestion } from '../types/stance';

export function encodeChallengePayload(payload: ChallengePayloadV1): string {
  const json = JSON.stringify(payload);
  return LZString.compressToEncodedURIComponent(json);
}

export function decodeChallengePayload(encoded: string): ChallengePayloadV1 | null {
  try {
    const raw = LZString.decompressFromEncodedURIComponent(encoded);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ChallengePayloadV1;
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.answers)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function buildChallengeShareUrl(params: {
  senderName: string;
  senderHandle: string;
  senderColor: string;
  senderAvatar?: string;
  deckTitle: string;
  deckId: string;
  questionIds: string[];
  myStances: Record<string, string>;
  customQuestions?: StanceQuestion[];
  allowEmptyAnswers?: boolean;
}): string {
  const pairs: Array<[string, string]> = [];
  for (const qId of params.questionIds) {
    const pick = params.myStances[qId];
    if (pick) pairs.push([qId, pick]);
  }
  if (pairs.length === 0 && !params.allowEmptyAnswers) {
    for (const [qId, pick] of Object.entries(params.myStances).slice(0, 15)) {
      pairs.push([qId, pick]);
    }
  }

  // Strip base64 data URIs before URL encoding so Telegram links stay compact
  const embeddedCustom = (params.customQuestions ?? [])
    .filter((cq) => params.questionIds.includes(cq.id))
    .map((cq) => {
      const cleanedImages = cq.optionImages?.map((u) => (u && !u.startsWith('data:') ? u : null));
      const hasOptionImages = Boolean(cleanedImages?.some(Boolean));
      return {
        ...cq,
        customImageUrl: cq.customImageUrl?.startsWith('data:') ? undefined : cq.customImageUrl,
        optionImages: hasOptionImages ? cleanedImages : undefined,
      };
    });

  const payload: ChallengePayloadV1 = {
    v: 1,
    senderName: params.senderName,
    senderHandle: params.senderHandle,
    senderColor: params.senderColor,
    ...(params.senderAvatar ? { senderAvatar: params.senderAvatar } : {}),
    deckTitle: params.deckTitle,
    deckId: params.deckId,
    questionIds: params.questionIds.length > 0 ? params.questionIds : undefined,
    answers: pairs,
    customQuestions: embeddedCustom.length > 0 ? embeddedCustom : undefined,
  };

  const encoded = encodeChallengePayload(payload);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://whereustand.app';
  return `${origin}/verdict/${encoded}`;
}

export function buildTelegramCopyText(url: string, deckTitle?: string): string {
  return deckTitle
    ? `I wanna know where u stand? (${deckTitle})\n${url}`
    : `I wanna know where u stand?\n${url}`;
}

export function buildTelegramShareLink(url: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}
