import { ArrowDown01Icon, Cancel01Icon, Image01Icon, PlusSignIcon, SparklesIcon } from '@hugeicons/core-free-icons';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { BottomSheet } from './BottomSheet';
import { SideEditSheet } from './SideEditSheet';
import { ArtThumb, BackButton, Icon, Stamp, Sticker } from './kit';
import { centerArt, CREATOR_STICKER_GROUPS, resolveArtToken } from '../lib/art';
import { clearCreateDraft, loadCreateDraft, saveCreateDraft } from '../lib/createDraft';
import { CREATE_SPARKS, type CreateSpark } from '../lib/createSparks';
import { firstGrapheme } from '../lib/format';
import { shrinkImage } from '../lib/image';
import { getRuntime } from '../lib/runtime';
import { haptic } from '../lib/telegram';
import { TOTAL_IMAGE_MAX } from '../lib/validate';
import { useAppStore } from '../store/useAppStore';
import { duelTheme } from '../theme/duels';
import { CATEGORY_ORDER, tone, TONES } from '../theme/palette';
import type { HeatLevel, QuestionCategory, StanceQuestion } from '../types/stance';

const HEATS: HeatLevel[] = ['Chill', 'Debate', 'War Zone'];
const TOPICS: QuestionCategory[] = [...CATEGORY_ORDER, 'Custom'];
const QUESTION_MIN = 4;
const QUESTION_MAX = 100;
const PHOTO_BUDGET_SAFE = Math.min(280_000, TOTAL_IMAGE_MAX);

export interface CardBuilderCanvasProps {
  mode: 'standalone' | 'stack';
  initialQuestion?: StanceQuestion | null;
  onSaved: (created: StanceQuestion) => void;
  onCancel?: () => void;
}

function padList<T>(raw: Array<T | null> | undefined, count: number): Array<T | null> {
  return Array.from({ length: count }, (_, i) => raw?.[i] ?? null);
}

function normalizePick(
  pick: string | null,
  opts: string[],
  allowBoth: boolean,
  allowNeither: boolean
): string | null {
  if (!pick) return null;
  if (pick === 'Both') return allowBoth ? 'Both' : null;
  if (pick === 'Neither') return allowNeither ? 'Neither' : null;
  const trimmed = opts.map((o) => o.trim()).filter(Boolean);
  return trimmed.includes(pick) ? pick : null;
}

function totalPhotoChars(cardImg: string | null, sideImgs: Array<string | null>): number {
  return (cardImg?.length ?? 0) + sideImgs.reduce((sum, s) => sum + (s?.length ?? 0), 0);
}

function tileFontSize(label: string): string {
  const longest = Math.max(4, ...label.split(/\s+/).map((w) => w.length));
  const maxPx = label.length > 14 ? 24 : 32;
  const minPx = longest > 14 ? 15 : 18;
  const vw = longest > 14 ? 4.2 : 6;
  return `clamp(${minPx}px, ${vw}vw, ${maxPx}px)`;
}

export function CardBuilderCanvas({
  mode,
  initialQuestion = null,
  onSaved,
  onCancel,
}: CardBuilderCanvasProps) {
  const { user, publishCustomQuestion } = useAppStore();
  const reduce = useReducedMotion();
  const useDraft = mode === 'standalone' && !initialQuestion;
  const initialDraft = useMemo(() => (useDraft ? loadCreateDraft() : null), [useDraft]);

  const [text, setText] = useState(() => initialQuestion?.question ?? initialDraft?.text ?? '');
  const [opts, setOpts] = useState<string[]>(() => {
    if (initialQuestion?.options.length) return initialQuestion.options.slice(0, 3);
    return initialDraft?.opts.length ? initialDraft.opts.slice(0, 3) : ['', ''];
  });
  const [both, setBoth] = useState(() => initialQuestion?.allowBoth ?? initialDraft?.both ?? false);
  const [neither, setNeither] = useState(
    () => initialQuestion?.allowNeither ?? initialDraft?.neither ?? false
  );
  const [cat, setCat] = useState<QuestionCategory>(
    () => initialQuestion?.category ?? initialDraft?.cat ?? 'Custom'
  );
  const [heat, setHeat] = useState<HeatLevel>(
    () => initialQuestion?.heatLevel ?? initialDraft?.heat ?? 'Debate'
  );
  const [badge, setBadge] = useState(
    () => initialQuestion?.visualBadgeId ?? initialDraft?.badge ?? 'obj:fire'
  );
  const [optionArtIds, setOptionArtIds] = useState<Array<string | null>>(() =>
    padList(
      initialQuestion?.optionArtIds ?? initialDraft?.optionArtIds,
      initialQuestion?.options.length || initialDraft?.opts.length || 2
    )
  );
  const [optionImages, setOptionImages] = useState<Array<string | null>>(() =>
    padList(
      initialQuestion?.optionImages,
      initialQuestion?.options.length || initialDraft?.opts.length || 2
    )
  );
  const [image, setImage] = useState<string | null>(() => initialQuestion?.customImageUrl ?? null);
  const [myPick, setMyPick] = useState<string | null>(() => initialDraft?.myPick ?? null);

  const [qFocused, setQFocused] = useState(false);
  const [editingSide, setEditingSide] = useState<number | null>(null);
  const [lastSide, setLastSide] = useState(0);
  const [topicOpen, setTopicOpen] = useState(false);
  const [sparkOpen, setSparkOpen] = useState(false);
  const [cardArtOpen, setCardArtOpen] = useState(false);
  const [cardGroupId, setCardGroupId] = useState(CREATOR_STICKER_GROUPS[0].id);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const questionRef = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = questionRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  const effectivePick = useMemo(
    () => normalizePick(myPick, opts, both, neither),
    [myPick, opts, both, neither]
  );

  const isBlank =
    !text.trim() &&
    opts.every((o) => !o.trim()) &&
    !image &&
    optionImages.every((x) => !x) &&
    optionArtIds.every((x) => !x) &&
    resolveArtToken(badge) === resolveArtToken('obj:fire') &&
    cat === 'Custom' &&
    heat === 'Debate' &&
    !both &&
    !neither;

  useEffect(() => {
    if (!useDraft) return;
    if (isBlank) {
      clearCreateDraft();
      return;
    }
    saveCreateDraft({
      text,
      opts,
      both,
      neither,
      cat,
      heat,
      badge,
      optionArtIds: padList(optionArtIds, opts.length),
      myPick: effectivePick,
    });
  }, [useDraft, isBlank, text, opts, both, neither, cat, heat, badge, optionArtIds, effectivePick]);

  const normalizedArtIds = useMemo(() => {
    const padded = padList(optionArtIds, opts.length);
    return padded.some(Boolean) ? padded : undefined;
  }, [optionArtIds, opts.length]);

  const normalizedOptionImages = useMemo(() => {
    const padded = padList(optionImages, opts.length);
    return padded.some(Boolean) ? padded : undefined;
  }, [optionImages, opts.length]);

  const previewQuestion = useMemo<StanceQuestion>(
    () => ({
      id: 'preview',
      question: text,
      category: cat,
      audienceRaw: 'Friends',
      audienceTags: ['Friends'],
      heatLevel: heat,
      options: opts,
      allowBoth: both,
      allowNeither: neither,
      visualAssetConcept: '',
      visualBadgeId: badge,
      optionArtIds: normalizedArtIds,
      optionImages: normalizedOptionImages,
      customImageUrl: image ?? undefined,
      isCustom: true,
      creatorHandle: user?.handle ?? 'u',
    }),
    [text, cat, heat, opts, both, neither, badge, normalizedArtIds, normalizedOptionImages, image, user]
  );

  const theme = duelTheme(previewQuestion);
  const catTone = tone(cat);
  const heroArt = centerArt(previewQuestion);
  const hasSideArt = Boolean(normalizedOptionImages || normalizedArtIds);
  const filledSides = opts.map((o) => o.trim()).filter(Boolean);
  const canPickRow = opts.length >= 2 && filledSides.length === opts.length;

  const openSideEditor = (index: number) => {
    setLastSide(index);
    setEditingSide(index);
  };

  const applySpark = (spark: CreateSpark) => {
    setText(spark.question);
    setOpts([...spark.options]);
    setBoth(false);
    setNeither(false);
    setCat(spark.category);
    setHeat(spark.heatLevel);
    setBadge('obj:fire');
    setOptionArtIds([...spark.optionArtIds]);
    setOptionImages([null, null]);
    setImage(null);
    setMyPick(null);
    setErrorMsg(null);
    setSparkOpen(false);
  };

  const cycleHeat = () => {
    const next = HEATS[(HEATS.indexOf(heat) + 1) % HEATS.length];
    setHeat(next);
  };

  const updateSideText = (index: number, raw: string) => {
    const clean = raw.replace(/[\r\n]+/g, ' ');
    const prevTrimmed = opts[index]?.trim() ?? '';
    const nextTrimmed = clean.trim();
    setOpts((xs) => xs.map((x, j) => (j === index ? clean : x)));
    if (myPick && prevTrimmed && myPick === prevTrimmed) {
      setMyPick(nextTrimmed || null);
    }
    setErrorMsg(null);
  };

  const submit = async () => {
    if (submitting) return;
    const trimmedQ = text.trim();
    if (trimmedQ.length < QUESTION_MIN) {
      setErrorMsg('Write at least 4 characters for ur question.');
      questionRef.current?.focus();
      return;
    }

    const trimmedOpts = opts.map((o) => o.trim());
    const emptyIndex = trimmedOpts.findIndex((o) => !o);
    if (emptyIndex !== -1) {
      setErrorMsg(`Tap Side ${'ABC'[emptyIndex]} to fill it in.`);
      openSideEditor(emptyIndex);
      return;
    }

    if (new Set(trimmedOpts.map((o) => o.toLowerCase())).size !== trimmedOpts.length) {
      setErrorMsg('Sides need different labels.');
      return;
    }

    const paddedImgs = padList(optionImages, trimmedOpts.length);
    if (totalPhotoChars(image, paddedImgs) > PHOTO_BUDGET_SAFE) {
      toast.error('Photos are too big. Swap one for a sticker.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await publishCustomQuestion(
        {
          question: trimmedQ,
          category: cat,
          audienceRaw: 'Friends',
          audienceTags: ['Friends'],
          heatLevel: heat,
          options: trimmedOpts,
          allowBoth: both,
          allowNeither: neither,
          visualAssetConcept: '',
          visualBadgeId: badge,
          optionArtIds: normalizedArtIds,
          optionImages: normalizedOptionImages,
          customImageUrl: image ?? undefined,
        },
        effectivePick ?? undefined
      );
      if (useDraft) clearCreateDraft();
      onSaved(created);
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Could not post that question');
    } finally {
      setSubmitting(false);
    }
  };

  const isDuel = opts.length === 2;
  const activeCardGroup =
    CREATOR_STICKER_GROUPS.find((g) => g.id === cardGroupId) ?? CREATOR_STICKER_GROUPS[0];
  const cardBadgeSrc = resolveArtToken(badge);

  return (
    <div
      className="flex min-h-[calc(var(--app-vh)-24px)] flex-col justify-between gap-3"
      style={{
        paddingTop: 'max(8px, var(--safe-top))',
        paddingBottom: 'max(14px, var(--safe-bottom))',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink-2 px-4 text-sm font-semibold text-bone transition-transform active:scale-95"
          >
            <Icon icon={Cancel01Icon} size={16} />
            Cancel
          </button>
        ) : (
          <BackButton to="/create" />
        )}

        <button
          type="button"
          onClick={() => setSparkOpen(true)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink-2 px-4 text-sm font-semibold text-bone transition-transform active:scale-95"
        >
          <Icon icon={SparklesIcon} size={16} />
          Spark
        </button>
      </div>

      <section
        aria-label="Card builder"
        className="w-full overflow-hidden rounded-[28px] p-3.5 transition-colors duration-300"
        style={{
          backgroundColor: theme.bg,
          color: theme.fg,
          ['--bg' as string]: theme.bg,
          ['--fg' as string]: theme.fg,
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setTopicOpen(true)}
            className="inline-flex min-h-11 min-w-0 items-center gap-1.5 rounded-full bg-current/12 px-3 text-xs font-semibold transition-transform active:scale-95"
          >
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-current/35"
              style={{ backgroundColor: catTone.bg }}
            />
            <span className="truncate">{catTone.short}</span>
            <Icon icon={ArrowDown01Icon} size={14} />
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCardArtOpen(true)}
              aria-label="Edit card art"
              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-current/12 px-2.5 text-xs font-semibold transition-transform active:scale-95"
            >
              <Icon icon={Image01Icon} size={14} />
              <span>Art</span>
            </button>

            <button
              type="button"
              onClick={cycleHeat}
              aria-live="polite"
              aria-label={`Heat level ${heat}. Tap to switch`}
              className="min-h-11 shrink-0 rounded-full bg-current/12 px-3 font-mono text-[11px] font-semibold uppercase tracking-wide transition-transform active:scale-95"
            >
              {heat}
            </button>
          </div>
        </div>

        <div className="flex flex-col items-center pb-2.5 pt-2 text-center">
          {(heroArt || !hasSideArt) && (
            <button
              type="button"
              onClick={() => setCardArtOpen(true)}
              aria-label="Edit card art"
              className="mb-1.5 grid min-h-11 min-w-11 place-items-center rounded-2xl p-1 transition-transform active:scale-95"
            >
              {image ? (
                <ArtThumb src={image} size={56} photoClassName="h-14 w-14" />
              ) : heroArt ? (
                <Sticker src={heroArt} size={56} tilt={-5} eager />
              ) : (
                <span className="rounded-full bg-current/12 px-3 py-1 text-xs font-semibold">
                  + Art
                </span>
              )}
            </button>
          )}

          <label htmlFor="cb-question" className="sr-only">
            Question
          </label>
          <textarea
            id="cb-question"
            ref={questionRef}
            rows={1}
            maxLength={QUESTION_MAX}
            dir="auto"
            enterKeyHint="done"
            value={text}
            onFocus={() => setQFocused(true)}
            onBlur={() => setQFocused(false)}
            onChange={(e) => {
              setText(e.target.value.replace(/[\r\n]+/g, ' '));
              setErrorMsg(null);
            }}
            placeholder="Tap to write ur question"
            className="poster max-h-[140px] w-full resize-none overflow-y-auto bg-transparent py-0.5 text-center text-[clamp(26px,7vw,38px)] leading-[0.95] text-current placeholder:text-current/45 focus:outline-none"
          />

          {(qFocused || text.length >= 75) && (
            <span className="tnum mt-0.5 font-mono text-[11px] opacity-65">
              {text.length}/{QUESTION_MAX}
            </span>
          )}
        </div>

        {isDuel ? (
          <div className="relative grid grid-cols-2 gap-2.5">
            {opts.map((opt, i) => {
              const trimmed = opt.trim();
              const side = theme.sides[i] ?? { bg: '#f4eee4', fg: '#15120f' };
              const art = optionImages[i] ?? resolveArtToken(optionArtIds[i]);
              const isPicked = Boolean(trimmed) && effectivePick === trimmed;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => openSideEditor(i)}
                  style={{ backgroundColor: side.bg, color: side.fg }}
                  className={`relative flex min-h-[128px] w-full min-w-0 flex-col items-center justify-between overflow-hidden rounded-[22px] px-2.5 pb-3 pt-2.5 text-center transition-transform active:scale-[0.97] ${
                    !trimmed ? 'border-[1.5px] border-dashed border-current/30' : ''
                  } ${isPicked ? 'outline outline-[3px] outline-offset-[-3px] outline-current' : ''}`}
                >
                  <span className="grid min-h-[56px] w-full flex-1 place-items-center py-0.5">
                    {art ? (
                      <ArtThumb
                        src={art}
                        size={54}
                        photoClassName="h-[52px] w-[52px]"
                        tilt={i ? 5 : -5}
                        eager
                      />
                    ) : (
                      <span aria-hidden="true" className="poster text-[38px] leading-none opacity-20">
                        {trimmed ? firstGrapheme(trimmed) : 'ABC'[i]}
                      </span>
                    )}
                  </span>
                  <span
                    dir="auto"
                    className={`poster w-full min-w-0 py-0.5 [overflow-wrap:anywhere] ${
                      trimmed ? '' : 'text-lg opacity-50'
                    }`}
                    style={trimmed ? { fontSize: tileFontSize(trimmed) } : undefined}
                  >
                    {trimmed || 'Tap to edit'}
                  </span>
                  <AnimatePresence>
                    {isPicked && (
                      <motion.span
                        initial={reduce ? false : { scale: 1.45, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.9, opacity: 0 }}
                        transition={reduce ? { duration: 0 } : { type: 'spring', duration: 0.32, bounce: 0.25 }}
                        className="pointer-events-none absolute right-2 top-2 inline-block"
                      >
                        <Stamp
                          className="border-2 px-2 pb-0.5 pt-0.5 text-xs"
                          color={side.fg}
                        >
                          Ur pick
                        </Stamp>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              );
            })}
            <span
              aria-hidden="true"
              className="poster pointer-events-none absolute left-1/2 top-[44%] grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 -rotate-8 place-items-center rounded-full bg-ink pt-0.5 text-base text-volt ring-4 ring-[var(--bg)]"
            >
              vs
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {opts.map((opt, i) => {
              const trimmed = opt.trim();
              const side = theme.sides[i] ?? { bg: '#f4eee4', fg: '#15120f' };
              const art = optionImages[i] ?? resolveArtToken(optionArtIds[i]);
              const isPicked = Boolean(trimmed) && effectivePick === trimmed;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => openSideEditor(i)}
                  style={{ backgroundColor: side.bg, color: side.fg }}
                  className={`relative flex min-h-[58px] w-full min-w-0 items-center gap-3 overflow-hidden rounded-[18px] px-3 py-2 text-left transition-transform active:scale-[0.98] ${
                    !trimmed ? 'border-[1.5px] border-dashed border-current/30' : ''
                  } ${isPicked ? 'outline outline-[3px] outline-offset-[-3px] outline-current' : ''}`}
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center">
                    {art ? (
                      <ArtThumb src={art} size={38} photoClassName="h-10 w-10" tilt={-4} eager />
                    ) : (
                      <span aria-hidden="true" className="poster text-2xl leading-none opacity-25">
                        {trimmed ? firstGrapheme(trimmed) : 'ABC'[i]}
                      </span>
                    )}
                  </span>
                  <span
                    dir="auto"
                    className={`poster min-w-0 flex-1 [overflow-wrap:anywhere] ${
                      trimmed ? 'text-[clamp(20px,5.2vw,26px)]' : 'text-base opacity-55'
                    }`}
                  >
                    {trimmed || `Tap to edit Side ${'ABC'[i]}`}
                  </span>
                  <AnimatePresence>
                    {isPicked && (
                      <motion.span
                        initial={reduce ? false : { scale: 1.45, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.9, opacity: 0 }}
                        transition={reduce ? { duration: 0 } : { type: 'spring', duration: 0.32, bounce: 0.25 }}
                        className="pointer-events-none inline-block shrink-0"
                      >
                        <Stamp className="border-2 px-2 pb-0.5 pt-0.5 text-xs" color={side.fg}>
                          Ur pick
                        </Stamp>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            aria-pressed={both}
            onClick={() => setBoth((v) => !v)}
            className={`min-h-11 rounded-full px-3.5 text-xs font-semibold transition-colors ${
              both ? 'bg-[var(--fg)] text-[var(--bg)]' : 'bg-current/12 text-current'
            }`}
          >
            Both
          </button>
          <button
            type="button"
            aria-pressed={neither}
            onClick={() => setNeither((v) => !v)}
            className={`min-h-11 rounded-full px-3.5 text-xs font-semibold transition-colors ${
              neither ? 'bg-[var(--fg)] text-[var(--bg)]' : 'bg-current/12 text-current'
            }`}
          >
            Neither
          </button>
          {opts.length < 3 ? (
            <button
              type="button"
              onClick={() => {
                setOpts((xs) => [...xs, '']);
                setOptionArtIds((prev) => padList(prev, 3));
                setOptionImages((prev) => padList(prev, 3));
                openSideEditor(2);
              }}
              className="inline-flex min-h-11 items-center gap-1 rounded-full bg-current/12 px-3.5 text-xs font-semibold transition-transform active:scale-95"
            >
              <Icon icon={PlusSignIcon} size={14} /> 3rd side
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                const removed = opts[2]?.trim();
                setOpts((xs) => xs.slice(0, 2));
                setOptionArtIds((prev) => prev.slice(0, 2));
                setOptionImages((prev) => prev.slice(0, 2));
                if (removed && myPick === removed) setMyPick(null);
              }}
              className="min-h-11 rounded-full bg-current/12 px-3.5 text-xs font-semibold transition-transform active:scale-95"
            >
              Remove C
            </button>
          )}
        </div>
      </section>

      {canPickRow && (
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-xs font-semibold text-dust">Ur pick</span>
          <div className="flex min-w-0 flex-1 snap-x gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {[...filledSides, ...(both ? ['Both'] : []), ...(neither ? ['Neither'] : [])].map((choice) => {
              const active = effectivePick === choice;
              return (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (getRuntime().isTma) haptic('pick');
                    setMyPick((prev) => (prev === choice ? null : choice));
                  }}
                  className={`min-h-11 shrink-0 snap-start rounded-full px-3.5 text-xs font-semibold transition-colors ${
                    active ? 'bg-volt text-ink' : 'bg-ink-2 text-bone'
                  }`}
                >
                  {choice}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {errorMsg && (
        <p role="alert" className="text-center text-sm font-medium text-hot">
          {errorMsg}
        </p>
      )}

      <button
        type="button"
        disabled={submitting}
        onClick={() => void submit()}
        className="btn btn-volt w-full text-lg"
      >
        {submitting ? 'Saving' : mode === 'stack' ? 'Add to stack' : 'Post it'}
      </button>

      <SideEditSheet
        open={editingSide !== null}
        sideIndex={editingSide ?? lastSide}
        value={opts[editingSide ?? lastSide] ?? ''}
        artToken={optionArtIds[editingSide ?? lastSide] ?? null}
        imageUrl={optionImages[editingSide ?? lastSide] ?? null}
        category={cat}
        onChangeValue={(next) => updateSideText(editingSide ?? lastSide, next)}
        onSelectToken={(token) => {
          const idx = editingSide ?? lastSide;
          setOptionArtIds((prev) =>
            padList(prev, opts.length).map((v, j) => (j === idx ? token : v))
          );
        }}
        onChangeImage={(dataUrl) => {
          const idx = editingSide ?? lastSide;
          const nextImgs = padList(optionImages, opts.length).map((v, j) =>
            j === idx ? dataUrl : v
          );
          if (dataUrl && totalPhotoChars(image, nextImgs) > PHOTO_BUDGET_SAFE) {
            toast.error('Photos are too big. Swap one for a sticker.');
            return;
          }
          setOptionImages(nextImgs);
        }}
        onClose={() => setEditingSide(null)}
      />

      <BottomSheet open={topicOpen} onClose={() => setTopicOpen(false)} title="Topic">
        <div className="grid grid-cols-2 gap-2 pb-2">
          {TOPICS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={cat === c}
              onClick={() => {
                setCat(c);
                setTopicOpen(false);
              }}
              className={`flex min-h-12 items-center gap-2.5 rounded-[16px] px-3.5 text-left text-sm font-semibold transition-transform active:scale-95 ${
                cat === c ? 'bg-bone text-ink' : 'bg-ink-3 text-bone'
              }`}
            >
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-[4px]"
                style={{ background: TONES[c].bg }}
                aria-hidden="true"
              />
              <span className="truncate">{TONES[c].short}</span>
            </button>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet open={sparkOpen} onClose={() => setSparkOpen(false)} title="Starter ideas">
        <div className="space-y-2 pb-2">
          {CREATE_SPARKS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => applySpark(s)}
              className="flex min-h-14 w-full items-center justify-between gap-3 rounded-[16px] bg-ink-3 px-4 py-2.5 text-left transition-transform active:scale-[0.98]"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-bone">{s.chip}</span>
                <span className="block truncate text-xs text-dust">
                  {s.options.join(' vs ')}
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-ink-2 px-2.5 py-1 text-xs font-semibold text-dust">
                {tone(s.category).short}
              </span>
            </button>
          ))}
        </div>
      </BottomSheet>

      <BottomSheet
        open={cardArtOpen}
        onClose={() => setCardArtOpen(false)}
        title="Card art"
        right={
          image && (
            <button
              type="button"
              onClick={() => setImage(null)}
              className="min-h-11 px-3 text-sm font-semibold text-hot"
            >
              Clear
            </button>
          )
        }
      >
        <div className="space-y-3 pb-2">
          <label
            htmlFor="card-gallery-file"
            className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] bg-ink-3 px-4 text-sm font-semibold text-bone transition-transform active:scale-95"
          >
            <Icon icon={Image01Icon} size={18} /> From gallery
            <input
              id="card-gallery-file"
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={async (e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                if (!file) return;
                try {
                  const remaining = PHOTO_BUDGET_SAFE - totalPhotoChars(null, optionImages);
                  if (remaining < 50_000) {
                    toast.error('Photos are too big. Swap one for a sticker.');
                    return;
                  }
                  const dataUrl = await shrinkImage(file, {
                    softMax: Math.min(250_000, Math.max(40_000, remaining - 10_000)),
                    hardMax: Math.min(260_000, remaining),
                  });
                  setImage(dataUrl);
                  setCardArtOpen(false);
                } catch (err) {
                  toast.error(err instanceof Error && err.message ? err.message : 'That image did not load');
                } finally {
                  input.value = '';
                }
              }}
            />
          </label>

          {image && (
            <p className="text-center text-xs text-dust">
              Friends see ur photo. Public links use ur sticker.
            </p>
          )}

          <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {CREATOR_STICKER_GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={activeCardGroup.id === g.id}
                onClick={() => setCardGroupId(g.id)}
                className={`min-h-11 shrink-0 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  activeCardGroup.id === g.id ? 'bg-bone text-ink' : 'bg-ink-3 text-dust'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="grid max-h-[210px] grid-cols-4 gap-2 overflow-y-auto overscroll-contain">
            {activeCardGroup.items.map((item) => {
              const selected = !image && cardBadgeSrc === item.src;
              return (
                <button
                  key={item.token}
                  type="button"
                  aria-label={item.label}
                  aria-pressed={selected}
                  onClick={() => {
                    setBadge(item.token);
                    setImage(null);
                    setCardArtOpen(false);
                  }}
                  className={`grid aspect-square min-h-11 place-items-center rounded-[16px] transition-transform active:scale-95 ${
                    selected ? 'bg-bone text-ink' : 'bg-ink-3'
                  }`}
                >
                  <img
                    src={item.src}
                    alt=""
                    width={40}
                    height={40}
                    loading="lazy"
                    className="h-10 w-10 object-contain"
                  />
                </button>
              );
            })}
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
