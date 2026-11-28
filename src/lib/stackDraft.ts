import { getRuntime } from './runtime';
import { QUESTION_ID, STACK_MAX_CARDS, STACK_NAME_MAX } from './validate';

export interface StackDraft {
  name: string;
  questionIds: string[];
}

function sanitizeStackDraft(raw: unknown): StackDraft | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.name !== 'string' || !Array.isArray(obj.questionIds)) return null;
  const cleanIds: string[] = [];
  const seen = new Set<string>();
  for (const id of obj.questionIds) {
    if (typeof id === 'string' && QUESTION_ID.test(id) && !seen.has(id)) {
      seen.add(id);
      cleanIds.push(id);
      if (cleanIds.length >= STACK_MAX_CARDS) break;
    }
  }
  return {
    name: obj.name.slice(0, STACK_NAME_MAX),
    questionIds: cleanIds,
  };
}

export function stackDraftKey(): string {
  return `stance_stack_draft:${getRuntime().authNamespace ?? 'web'}`;
}

export function loadStackDraft(): StackDraft | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(stackDraftKey());
    if (!raw) return null;
    return sanitizeStackDraft(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveStackDraft(draft: StackDraft): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const clean = sanitizeStackDraft(draft);
    if (!clean) return;
    sessionStorage.setItem(stackDraftKey(), JSON.stringify(clean));
  } catch {
    // ignore private webview storage blocks
  }
}

export function clearStackDraft(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(stackDraftKey());
  } catch {
    // ignore
  }
}
