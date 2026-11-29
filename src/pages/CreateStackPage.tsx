import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  PlayIcon,
  PlusSignIcon,
  SparklesIcon,
  TelegramIcon,
} from '@hugeicons/core-free-icons';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BottomSheet } from '../components/BottomSheet';
import { CardBuilderCanvas } from '../components/CardBuilderCanvas';
import { DuelPreview } from '../components/DuelPreview';
import { QuestionPickerSheet } from '../components/QuestionPickerSheet';
import { ArtThumb, BackButton, Icon } from '../components/kit';
import { coverArt } from '../lib/art';
import { buildChallengeShareUrl } from '../lib/challenge';
import { capitalizePrompt } from '../lib/format';
import { getRuntime } from '../lib/runtime';
import { shareLink } from '../lib/share';
import { clearStackDraft, loadStackDraft, saveStackDraft } from '../lib/stackDraft';
import { haptic, registerTelegramBackButton } from '../lib/telegram';
import { useShortLink } from '../lib/useShortLink';
import { STACK_MAX_CARDS, STACK_MIN_CARDS, STACK_NAME_MAX, STACK_NAME_MIN } from '../lib/validate';
import { useAppStore } from '../store/useAppStore';
import { tone } from '../theme/palette';
import type { CustomStack, StanceQuestion } from '../types/stance';

export function CreateStackPage() {
  const { stackId } = useParams();
  return <CreateStackSession key={stackId ?? 'new'} stackId={stackId} />;
}

function CreateStackSession({ stackId }: { stackId?: string }) {
  const nav = useNavigate();
  const reduce = useReducedMotion();
  const {
    ready,
    user,
    stances,
    setStance,
    allQuestions,
    myCustomQuestions,
    myStacks,
    saveStack,
  } = useAppStore();

  const existing = useMemo(
    () => (stackId ? myStacks.find((s) => s.id === stackId) ?? null : null),
    [stackId, myStacks]
  );

  const initialDraft = useMemo(() => (!stackId ? loadStackDraft() : null), [stackId]);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [name, setName] = useState(() => initialDraft?.name ?? '');
  const [questionIds, setQuestionIds] = useState<string[]>(() => initialDraft?.questionIds ?? []);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [cardOverlayOpen, setCardOverlayOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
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

  useEffect(() => {
    if (stackId || savedSnapshot) return;
    if (!name.trim() && questionIds.length === 0) {
      clearStackDraft();
      return;
    }
    saveStackDraft({ name, questionIds });
  }, [stackId, savedSnapshot, name, questionIds]);

  useEffect(() => {
    if (!cardOverlayOpen) return;
    return registerTelegramBackButton(() => setCardOverlayOpen(false));
  }, [cardOverlayOpen]);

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
      senderAvatar: user.avatar,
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
      clearStackDraft();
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
    if (!activeStack || validIds.length < STACK_MIN_CARDS) return;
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
    if (getRuntime().isTma) haptic('tap');
  };

  const shuffleFive = () => {
    const spicy = allQuestions.filter((q) => q.heatLevel !== 'Chill');
    const pool = spicy.length >= 5 ? spicy : allQuestions;
    const picked = [...pool]
      .sort(() => Math.random() - 0.5)
      .slice(0, 5)
      .map((q) => q.id);
    setQuestionIds(picked);
    if (getRuntime().isTma) haptic('tap');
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
  const canShareSaved = !isDirty && activeStack && validIds.length >= STACK_MIN_CARDS;
  const previewQ = previewId ? byId.get(previewId) ?? null : null;

  return (
    <div
      className="mx-auto flex min-h-[calc(var(--app-vh)-16px)] w-full max-w-[640px] flex-col justify-between gap-3 px-4"
      style={{ paddingTop: 'max(12px, var(--safe-top))' }}
    >
      <div className="space-y-3.5 pb-4">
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
          <div className="mb-1 flex items-center justify-between text-sm font-semibold text-dust">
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

        <div className="space-y-1.5">
          {rows.length === 0 ? (
            <div className="rounded-[20px] border-[1.5px] border-dashed border-line px-4 py-6 text-center">
              <p className="text-sm font-semibold text-dust">
                Add 2 to 15 cards to build ur stack.
              </p>
              <button type="button" onClick={shuffleFive} className="chip mt-3">
                <Icon icon={SparklesIcon} size={15} /> Shuffle 5
              </button>
            </div>
          ) : (
            <AnimatePresence mode="popLayout" initial={false}>
              {rows.map((q, i) => {
                const t = tone(q.category);
                const art = coverArt(q);
                const sourceLabel = !q.isCustom
                  ? 'Built-in'
                  : mineSet.has(q.id)
                    ? 'Ur ask'
                    : 'Friend';
                const myChoice = stances[q.id];
                return (
                  <motion.article
                    key={q.id}
                    layout="position"
                    initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                    className="flex min-h-[68px] items-center justify-between gap-2 rounded-[16px] bg-ink-2 p-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewId(q.id)}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left transition-opacity active:opacity-80"
                    >
                      <span className="tnum shrink-0 font-mono text-xs text-dust">
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      {art ? <ArtThumb src={art} size={34} photoClassName="h-9 w-9" className="shrink-0" /> : null}
                      <span className="min-w-0 flex-1">
                        <span dir="auto" className="block line-clamp-2 text-sm font-semibold leading-snug text-bone">
                          {capitalizePrompt(q.question)}
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-dust">
                          <span
                            className="h-2 w-2 shrink-0 rounded-[3px] border border-current/30"
                            style={{ backgroundColor: t.bg }}
                            aria-hidden="true"
                          />
                          <span>{sourceLabel}</span>
                          {myChoice && (
                            <span className="truncate font-semibold text-volt">· {myChoice}</span>
                          )}
                        </span>
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        aria-label={`Move card ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => moveRow(i, -1)}
                        className="grid h-11 w-11 place-items-center rounded-[11px] text-bone transition-transform active:scale-95 disabled:opacity-25"
                      >
                        <Icon icon={ArrowUp01Icon} size={17} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move card ${i + 1} down`}
                        disabled={i === rows.length - 1}
                        onClick={() => moveRow(i, 1)}
                        className="grid h-11 w-11 place-items-center rounded-[11px] text-bone transition-transform active:scale-95 disabled:opacity-25"
                      >
                        <Icon icon={ArrowDown01Icon} size={17} />
                      </button>
                      <button
                        type="button"
                        aria-label="Remove card"
                        onClick={() => {
                          if (getRuntime().isTma) haptic('tap');
                          setQuestionIds((prev) => prev.filter((id) => id !== q.id));
                        }}
                        className="grid h-11 w-11 place-items-center rounded-[11px] text-dust transition-transform active:scale-95"
                      >
                        <Icon icon={Cancel01Icon} size={17} />
                      </button>
                    </div>
                  </motion.article>
                );
              })}
            </AnimatePresence>
          )}

          {validIds.length === 1 && (
            <p className="text-center text-xs font-medium text-hot">
              Add 1 more card to save or share this stack.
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

      <div
        className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-line bg-ink/95 px-4 pt-2.5 backdrop-blur-sm"
        style={{ paddingBottom: 'max(14px, var(--safe-bottom))' }}
      >
        {canShareSaved ? (
          <>
            {answeredCount < validIds.length && (
              <p className="text-center text-xs text-dust">
                Picked {answeredCount}/{validIds.length}. Play first or share as open stack.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                to={`/play/${activeStack.id}?then=${encodeURIComponent(`/create/stack/${activeStack.id}`)}`}
                className="btn btn-ghost whitespace-nowrap px-3 text-[15px]"
              >
                <Icon icon={PlayIcon} size={17} /> Play stack
              </Link>
              <button
                type="button"
                onClick={() => void handleShare()}
                className="btn btn-volt whitespace-nowrap px-3 text-[15px]"
              >
                <Icon icon={TelegramIcon} size={17} /> Share stack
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

      <BottomSheet
        open={Boolean(previewQ)}
        onClose={() => setPreviewId(null)}
        title="Card preview"
      >
        {previewQ && (
          <div className="space-y-3 pb-2">
            <DuelPreview
              question={previewQ}
              compact
              myPick={stances[previewQ.id] ?? null}
              onPick={(choice) => void setStance(previewQ.id, choice)}
              hint="Tap a side to lock ur pick"
            />
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
