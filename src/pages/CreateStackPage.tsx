import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  PlayIcon,
  PlusSignIcon,
  TelegramIcon,
} from '@hugeicons/core-free-icons';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { CardBuilderCanvas } from '../components/CardBuilderCanvas';
import { QuestionPickerSheet } from '../components/QuestionPickerSheet';
import { BackButton, Icon, Sticker } from '../components/kit';
import { coverArt } from '../lib/art';
import { buildChallengeShareUrl } from '../lib/challenge';
import { capitalizePrompt } from '../lib/format';
import { shareLink } from '../lib/share';
import { useShortLink } from '../lib/useShortLink';
import { STACK_MAX_CARDS, STACK_MIN_CARDS, STACK_NAME_MAX, STACK_NAME_MIN } from '../lib/validate';
import { useAppStore } from '../store/useAppStore';
import { tone } from '../theme/palette';
import type { CustomStack, StanceQuestion } from '../types/stance';

export function CreateStackPage() {
  const { stackId } = useParams();
  const nav = useNavigate();
  const {
    ready,
    user,
    stances,
    allQuestions,
    myCustomQuestions,
    myStacks,
    saveStack,
  } = useAppStore();

  const existing = useMemo(
    () => (stackId ? myStacks.find((s) => s.id === stackId) ?? null : null),
    [stackId, myStacks]
  );

  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [cardOverlayOpen, setCardOverlayOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<CustomStack | null>(null);

  useEffect(() => {
    if (!ready || !stackId) return;
    if (existing && hydratedId !== existing.id) {
      setName(existing.name);
      setQuestionIds(existing.questionIds);
      setSavedSnapshot(existing);
      setHydratedId(existing.id);
    } else if (!existing && hydratedId === null) {
      toast.error('Stack not found');
      nav('/create', { replace: true });
    }
  }, [ready, stackId, existing, hydratedId, nav]);

  const byId = useMemo(() => new Map(allQuestions.map((q) => [q.id, q])), [allQuestions]);
  const mineSet = useMemo(() => new Set(myCustomQuestions.map((q) => q.id)), [myCustomQuestions]);
  const rows = useMemo(
    () =>
      questionIds
        .map((id) => byId.get(id))
        .filter((q): q is StanceQuestion => Boolean(q)),
    [questionIds, byId]
  );

  const validIds = useMemo(() => rows.map((q) => q.id), [rows]);
  const isDirty =
    !savedSnapshot ||
    name.trim() !== savedSnapshot.name ||
    validIds.join(',') !== savedSnapshot.questionIds.join(',');

  const activeStack = existing ?? savedSnapshot;
  const answeredCount = useMemo(
    () => validIds.filter((id) => Boolean(stances[id])).length,
    [validIds, stances]
  );

  const shareLongUrl = useMemo(() => {
    if (!activeStack || isDirty || !user || validIds.length < STACK_MIN_CARDS) return null;
    const embeddedCustom = rows
      .filter((q) => q.isCustom)
      .map((q) => ({ ...q, customImageUrl: undefined, optionImages: undefined }));
    return buildChallengeShareUrl({
      senderName: user.displayName,
      senderHandle: user.handle,
      senderColor: user.monogramColor,
      deckTitle: activeStack.name,
      deckId: activeStack.id,
      questionIds: validIds,
      myStances: stances,
      customQuestions: embeddedCustom,
      allowEmptyAnswers: true,
    });
  }, [activeStack, isDirty, user, validIds, rows, stances]);
  const shortShareUrl = useShortLink(shareLongUrl);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (trimmed.length < STACK_NAME_MIN) {
      toast.error('Name ur stack');
      document.getElementById('s-name')?.focus();
      return;
    }
    if (validIds.length < STACK_MIN_CARDS) {
      toast.error('Add 2+ cards');
      return;
    }
    setSaving(true);
    try {
      const saved = await saveStack({
        id: activeStack?.id,
        name: trimmed,
        questionIds: validIds,
        createdAt: activeStack?.createdAt,
      });
      setSavedSnapshot(saved);
      setHydratedId(saved.id);
      toast.success('Stack saved');
      if (!stackId) {
        nav(`/create/stack/${saved.id}`, { replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Could not save stack');
    } finally {
      setSaving(false);
    }
  };

  const handleShare = async () => {
    if (!activeStack) return;
    if (!user) {
      nav(`/auth?next=${encodeURIComponent(`/create/stack/${activeStack.id}`)}`);
      return;
    }
    if (!shortShareUrl) return;
    await shareLink({
      url: shortShareUrl,
      text: `I wanna know where u stand? (${activeStack.name})`,
    });
  };

  const moveRow = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= validIds.length) return;
    const copy = [...validIds];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    setQuestionIds(copy);
  };

  if (cardOverlayOpen) {
    return (
      <div className="fixed inset-0 z-40 overflow-y-auto bg-ink px-4">
        <div className="mx-auto w-full max-w-[640px]">
          <CardBuilderCanvas
            mode="stack"
            onCancel={() => setCardOverlayOpen(false)}
            onSaved={(created) => {
              setQuestionIds((prev) =>
                prev.length >= STACK_MAX_CARDS || prev.includes(created.id)
                  ? prev
                  : [...prev, created.id]
              );
              setCardOverlayOpen(false);
              toast.success('Added to stack');
            }}
          />
        </div>
      </div>
    );
  }

  const canSave = name.trim().length >= STACK_NAME_MIN && validIds.length >= STACK_MIN_CARDS && !saving;

  return (
    <div
      className="mx-auto flex min-h-[calc(var(--app-vh)-16px)] w-full max-w-[640px] flex-col justify-between gap-4 px-4"
      style={{
        paddingTop: 'max(12px, var(--safe-top))',
        paddingBottom: 'max(16px, var(--safe-bottom))',
      }}
    >
      <div className="space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BackButton to="/create" />
            <h1 className="poster text-[34px] leading-none">
              {stackId ? 'Edit stack' : 'New stack'}
            </h1>
          </div>
          <span className="tnum shrink-0 rounded-full bg-ink-2 px-3 py-1.5 font-mono text-xs font-semibold text-dust">
            {validIds.length} / {STACK_MAX_CARDS}
          </span>
        </header>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-sm font-semibold text-dust">
            <label htmlFor="s-name">Stack name</label>
            <span className="tnum font-mono text-xs">
              {name.length}/{STACK_NAME_MAX}
            </span>
          </div>
          <input
            id="s-name"
            dir="auto"
            maxLength={STACK_NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            enterKeyHint="done"
            placeholder="Friday 2 AM"
            className="field"
          />
        </div>

        <div className="space-y-2">
          {rows.length === 0 ? (
            <div className="rounded-[20px] border-[1.5px] border-dashed border-line px-4 py-8 text-center">
              <p className="text-sm font-semibold text-dust">
                Add 2 to 15 cards to build ur stack.
              </p>
            </div>
          ) : (
            rows.map((q, i) => {
              const t = tone(q.category);
              const art = coverArt(q);
              const sourceLabel = !q.isCustom
                ? 'Built-in'
                : mineSet.has(q.id)
                  ? 'Ur ask'
                  : 'Friend';
              const myChoice = stances[q.id];
              return (
                <article key={q.id} className="rounded-[18px] bg-ink-2 p-3">
                  <div className="flex items-start gap-2.5">
                    <span className="tnum shrink-0 pt-1 font-mono text-xs text-dust">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    {art &&
                      (art.startsWith('data:') ? (
                        <img src={art} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <Sticker src={art} size={36} className="shrink-0" />
                      ))}
                    <p
                      dir="auto"
                      className="min-w-0 flex-1 line-clamp-2 pt-0.5 text-sm font-semibold text-bone"
                    >
                      {capitalizePrompt(q.question)}
                    </p>
                    <button
                      type="button"
                      aria-label="Remove card"
                      onClick={() => setQuestionIds((prev) => prev.filter((id) => id !== q.id))}
                      className="-mr-1 -mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-[12px] text-dust transition-transform active:scale-95"
                    >
                      <Icon icon={Cancel01Icon} size={18} />
                    </button>
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-2 pl-6">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-ink-3 px-2 py-0.5 text-[11px] font-semibold text-dust">
                        <span
                          className="h-2 w-2 rounded-[3px]"
                          style={{ backgroundColor: t.bg }}
                          aria-hidden="true"
                        />
                        {sourceLabel}
                      </span>
                      {myChoice && (
                        <span className="max-w-[130px] truncate rounded-full bg-volt/15 px-2 py-0.5 text-[11px] font-semibold text-volt">
                          {myChoice}
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Move card ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => moveRow(i, -1)}
                        className="grid h-11 w-11 place-items-center rounded-[12px] bg-ink-3 text-bone transition-transform active:scale-95 disabled:opacity-30"
                      >
                        <Icon icon={ArrowUp01Icon} size={18} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move card ${i + 1} down`}
                        disabled={i === rows.length - 1}
                        onClick={() => moveRow(i, 1)}
                        className="grid h-11 w-11 place-items-center rounded-[12px] bg-ink-3 text-bone transition-transform active:scale-95 disabled:opacity-30"
                      >
                        <Icon icon={ArrowDown01Icon} size={18} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}

          {validIds.length === 1 && (
            <p className="text-center text-xs font-medium text-hot">
              Add 1 more card to save this stack.
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={validIds.length >= STACK_MAX_CARDS}
            onClick={() => setCardOverlayOpen(true)}
            className="btn btn-ghost min-h-12 whitespace-nowrap px-3 text-sm disabled:opacity-45"
          >
            <Icon icon={PlusSignIcon} size={17} /> New card
          </button>
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className="btn btn-ghost min-h-12 whitespace-nowrap px-3 text-sm"
          >
            Pick cards
          </button>
        </div>
      </div>

      <div className="space-y-2 pt-2">
        {!isDirty && activeStack ? (
          <>
            {answeredCount < validIds.length && (
              <p className="text-center text-xs text-dust">
                Picked {answeredCount}/{validIds.length}. Play first or share as open stack.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                to={`/play/${activeStack.id}?then=${encodeURIComponent(`/create/stack/${activeStack.id}`)}`}
                className="btn btn-ghost"
              >
                <Icon icon={PlayIcon} size={18} /> Play stack
              </Link>
              <button
                type="button"
                onClick={() => void handleShare()}
                className="btn btn-volt"
              >
                <Icon icon={TelegramIcon} size={18} /> Share stack
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            disabled={!canSave}
            onClick={() => void handleSave()}
            className="btn btn-volt w-full text-lg"
          >
            {saving ? 'Saving' : 'Save stack'}
          </button>
        )}
      </div>

      <QuestionPickerSheet
        open={pickerOpen}
        selectedIds={validIds}
        onChange={setQuestionIds}
        onClose={() => setPickerOpen(false)}
      />
    </div>
  );
}
