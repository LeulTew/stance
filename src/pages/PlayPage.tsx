import { ArrowDown01Icon, Cancel01Icon, TelegramIcon, Tick02Icon, UndoIcon } from '@hugeicons/core-free-icons';
import NumberFlow from '@number-flow/react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ArtThumb, Avatar, AvatarStack, Icon, Stamp, Sticker } from '../components/kit';
import {
  PLAY100_SIGNUP_URL,
  Play100InlineAd,
  Play100MidDeckCard,
  Play100PromoModal,
  playSoftUiChime,
} from '../components/Play100Promo';
import { centerArt, optionArt } from '../lib/art';
import { buildChallengeShareUrl } from '../lib/challenge';
import { getRuntime } from '../lib/runtime';
import { shareLink } from '../lib/share';
import { haptic, registerTelegramBackButton, resetChromeColor, setChromeColor, setVerticalSwipesEnabled } from '../lib/telegram';
import { useShortLink } from '../lib/useShortLink';
import { capitalizePrompt, firstGrapheme } from '../lib/format';
import {
  advancePlayNavigation,
  canRewindPlay,
  createPlayNavigation,
  currentPlayIndex,
  deckComparePath,
  jumpToPlayIndex,
  rewindPlayNavigation,
  selectDeckDoneMatches,
} from '../lib/playDeck';
import { useAppStore } from '../store/useAppStore';
import { tone } from '../theme/palette';
import { duelTheme, type Side } from '../theme/duels';
import type { StanceQuestion } from '../types/stance';

const SPRING = { type: 'spring', duration: 0.42, bounce: 0 } as const;
const POPOVER_EASE = [0.23, 1, 0.32, 1] as const;
const STICKER_DELAYS = [0.04, 0.075, 0.105, 0.13, 0.145] as const;

export function PlayPage() {
  const { deckId = 'quick-15' } = useParams();
  const [params] = useSearchParams();
  const store = useAppStore();
  const { ready, getDeckQuestions, allQuestions } = store;
  const idsParam = params.get('ids');
  const titleParam = params.get('title');

  const deck = useMemo(() => {
    if (idsParam) {
      const byId = new Map(allQuestions.map((q) => [q.id, q]));
      const qs = idsParam.split(',').map((id) => byId.get(id)).filter((q): q is StanceQuestion => Boolean(q));
      return { title: titleParam?.trim() || 'Their deck', subtitle: '', questions: qs };
    }
    return getDeckQuestions(deckId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId, idsParam, titleParam, allQuestions.length]);

  if (!ready) {
    return <div className="h-[var(--app-vh)] bg-ink" aria-busy="true" />;
  }

  return <PlayDeckSession key={`${deckId}:${idsParam ?? ''}`} deckId={deckId} deck={deck} thenUrl={params.get('then')} />;
}

function PlayDeckSession({
  deckId,
  deck,
  thenUrl,
}: {
  deckId: string;
  deck: { title: string; subtitle: string; questions: StanceQuestion[] };
  thenUrl: string | null;
}) {
  const { stances, setStance, clearStance, skippedIds, skipQuestion, friends } = useAppStore();
  const nav = useNavigate();
  const reduce = useReducedMotion();
  const [dir, setDir] = useState<1 | -1>(1);
  const questions = deck.questions;
  const handledIds = useMemo(() => ({ ...stances, ...skippedIds }), [stances, skippedIds]);
  const handledRef = useRef(handledIds);
  handledRef.current = handledIds;
  const [navState, setNavState] = useState(() => createPlayNavigation(questions, handledIds));
  const index = currentPlayIndex(navState);
  const canBack = canRewindPlay(navState);
  const [locked, setLocked] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [gamingPicks, setGamingPicks] = useState(0);
  const [midBreakOpen, setMidBreakOpen] = useState(false);
  const [midBreakShown, setMidBreakShown] = useState(false);
  const [promoModalOpen, setPromoModalOpen] = useState(false);
  const [adDismissed, setAdDismissed] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const q = questions[index];
  const done = index >= questions.length;
  const pickedCount = useMemo(() => questions.filter((item) => Boolean(stances[item.id])).length, [questions, stances]);
  const deckComplete = questions.length > 0 && pickedCount >= questions.length;
  const t = tone(done ? '2 AM Debates' : q.category);
  const theme = done ? { bg: t.bg, fg: '#15120f', sides: [] } : duelTheme(q);
  const pill = theme.fg === '#15120f' ? '#15120f' : 'rgb(244 238 228 / 0.14)';

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.bg);
    setChromeColor(theme.bg);
  }, [theme.bg]);

  useEffect(() => {
    setVerticalSwipesEnabled(false);
    return () => {
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#15120f');
      resetChromeColor();
      setVerticalSwipesEnabled(true);
    };
  }, []);

  const advanceAfterPick = useCallback(
    (shouldShowMidBreak: boolean) => {
      window.clearTimeout(timer.current);
      setLocked(null);
      const nextNav = advancePlayNavigation(navState, questions, handledRef.current);
      setNavState(nextNav);
      if (shouldShowMidBreak && currentPlayIndex(nextNav) < questions.length) {
        setMidBreakShown(true);
        setMidBreakOpen(true);
      }
    },
    [navState, questions]
  );

  const pick = useCallback(
    (choice: string) => {
      if (!q || locked || midBreakOpen) return;
      if (!setStance(q.id, choice)) {
        toast.error('That answer is too long to save. Ask the creator to shorten it.');
        return;
      }
      const nextGamingPicks = q.category === 'Gaming' ? gamingPicks + 1 : gamingPicks;
      if (q.category === 'Gaming') setGamingPicks(nextGamingPicks);
      const shouldShowMidBreak =
        q.category === 'Gaming' && !midBreakShown && !adDismissed && nextGamingPicks === 3 && questions.length >= 5;
      setDir(1);
      setLocked(choice);
      if (getRuntime().isTma) haptic('pick');
      else navigator.vibrate?.(12);
      if (q.triviaReveal) return;
      timer.current = window.setTimeout(() => advanceAfterPick(shouldShowMidBreak), 780);
    },
    [q, locked, midBreakOpen, setStance, questions.length, gamingPicks, midBreakShown, adDismissed, advanceAfterPick]
  );

  const back = useCallback(() => {
    if (midBreakOpen) {
      setMidBreakOpen(false);
      return;
    }
    if (!canBack || locked) return;
    setDir(-1);
    if (getRuntime().isTma) haptic('tap');
    setNavState((s) => rewindPlayNavigation(s));
  }, [canBack, locked, midBreakOpen]);

  useEffect(() => {
    return registerTelegramBackButton(() => {
      if (promoModalOpen) setPromoModalOpen(false);
      else if (pickerOpen) setPickerOpen(false);
      else if (midBreakOpen) setMidBreakOpen(false);
      else if (!done && canBack && !locked) back();
      else nav('/');
    });
  }, [promoModalOpen, pickerOpen, midBreakOpen, done, canBack, locked, back, nav]);

  const jumpTo = useCallback(
    (targetIdx: number) => {
      window.clearTimeout(timer.current);
      setDir(targetIdx < index ? -1 : 1);
      if (getRuntime().isTma) haptic('tap');
      setLocked(null);
      setPickerOpen(false);
      setNavState((s) => jumpToPlayIndex(s, targetIdx, questions));
    },
    [index, questions]
  );

  const choices = useMemo(() => {
    if (!q) return [];
    return [...q.options, ...(q.allowBoth ? ['Both'] : []), ...(q.allowNeither ? ['Neither'] : [])];
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pickerOpen) {
        setPickerOpen(false);
        return;
      }
      if (pickerOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey || !q) return;
      const k = e.key.toLowerCase();
      const idx = k.length === 1 ? 'abcdefgh'.indexOf(k) : -1;
      if (idx > -1 && q.options[idx]) pick(q.options[idx]);
      else if (k >= '1' && k <= '9' && choices[+k - 1]) pick(choices[+k - 1]);
      else if (k === 'arrowleft' && q.options.length === 2) pick(q.options[0]);
      else if (k === 'arrowright' && q.options.length === 2) pick(q.options[1]);
      else if (k === 'backspace') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [q, choices, pick, back, pickerOpen]);

  const friendsOn = (choice: string) =>
    friends
      .filter((f) => f.status === 'accepted' && q && f.stances[q.id] === choice)
      .map((f) => ({
        name: f.profile.displayName,
        handle: f.profile.handle,
        color: f.profile.monogramColor,
        avatar: f.profile.avatar,
      }));

  const cardVariants = {
    enter: (d: 1 | -1) => ({ opacity: 0, x: reduce ? 0 : d * 44 }),
    center: { opacity: 1, x: 0 },
    exit: (d: 1 | -1) => ({ opacity: 0, x: reduce ? 0 : d * -44 }),
  };

  return (
    <div
      className="relative flex h-[var(--app-vh)] flex-col overflow-hidden transition-[background-color,color] duration-500"
      style={{ backgroundColor: theme.bg, color: theme.fg, ['--fg' as string]: theme.fg, ['--bg' as string]: theme.bg }}
    >
      <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[3px] bg-current/12">
        <div
          className="h-full w-full origin-left bg-current transition-transform duration-200 [transition-timing-function:var(--ease-out)]"
          style={{ transform: `scaleX(${questions.length ? Math.min(1, (index + 1) / questions.length) : 1})` }}
        />
      </div>

      <AnimatePresence>
        {pickerOpen && (
          <motion.div
            key="picker-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: POPOVER_EASE }}
            className="fixed inset-0 z-20 bg-black/50"
            aria-hidden="true"
            onClick={() => setPickerOpen(false)}
          />
        )}
      </AnimatePresence>

      <header
        className="relative z-30 mx-auto flex w-full max-w-[640px] items-center justify-between gap-2 px-4"
        style={{ paddingTop: 'max(12px, var(--safe-top))' }}
      >
        <Link to="/" aria-label="Quit deck" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-bone active:scale-95" style={{ background: pill }}>
          <Icon icon={Cancel01Icon} />
        </Link>
        {!done && (
          <span className="min-w-0 truncate text-center">
            <span className="poster text-lg tracking-wide">{t.short}</span>
            {deckComplete && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-current/15 px-2 py-0.5 align-middle font-sans text-[11px] font-bold uppercase tracking-wider">
                <Icon icon={Tick02Icon} size={11} /> Done
              </span>
            )}
          </span>
        )}
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={pickerOpen}
          aria-label={`Question ${Math.min(index + 1, questions.length)} of ${questions.length}. Jump to any question`}
          onClick={() => {
            if (getRuntime().isTma) haptic('tap');
            setPickerOpen((o) => !o);
          }}
          className="tnum flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 font-mono text-[13px] font-medium text-bone transition-transform active:scale-95"
          style={{ background: pill }}
        >
          <span>
            {String(Math.min(index + 1, questions.length)).padStart(2, '0')}
            <span className="opacity-60"> / {String(questions.length).padStart(2, '0')}</span>
          </span>
          <Icon icon={ArrowDown01Icon} size={14} />
        </button>

        <AnimatePresence>
          {pickerOpen && (
            <motion.div
              key="picker-menu"
              role="dialog"
              aria-label="Jump to question"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
              transition={{ duration: 0.18, ease: POPOVER_EASE }}
              className="absolute left-4 right-4 top-full z-30 mt-2 origin-top-right overflow-clip rounded-[22px] border-2 border-line bg-ink-2 text-bone"
            >
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <span className="poster text-xl tracking-wide">{deck.title}</span>
                <span className="tnum font-mono text-xs text-dust">
                  {pickedCount}/{questions.length} picked
                </span>
              </div>
              <ul role="listbox" aria-label="Questions in deck" className="max-h-[60dvh] divide-y divide-line/60 overflow-y-auto p-1.5">
                {questions.map((item, i) => {
                  const chosen = stances[item.id];
                  const active = i === index;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => jumpTo(i)}
                        className={`flex min-h-12 w-full items-center gap-3 rounded-[14px] px-3 py-2 text-left transition-colors ${
                          active ? 'bg-ink-3 ring-1 ring-volt/70' : 'hover:bg-ink-3/60'
                        }`}
                      >
                        <span className={`tnum shrink-0 font-mono text-xs ${active ? 'text-volt' : 'text-dust'}`}>
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                          {capitalizePrompt(item.question)}
                        </span>
                        {chosen ? (
                          <span className="inline-flex max-w-[40%] shrink-0 items-center gap-1 truncate rounded-full bg-volt/15 px-2.5 py-1 text-xs font-semibold text-volt">
                            <Icon icon={Tick02Icon} size={12} />
                            <span className="truncate">{chosen}</span>
                          </span>
                        ) : skippedIds[item.id] ? (
                          <span className="shrink-0 rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-dust/70">
                            Skipped
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-dust">
                            Unpicked
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <div className="relative z-10 mx-auto flex w-full max-w-[640px] min-h-0 flex-1 flex-col px-4">
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          {done ? (
            <motion.div
              key="done"
              className="flex min-h-0 flex-1 flex-col"
              initial={{ opacity: 0, scale: reduce ? 1 : 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={SPRING}
            >
              <DeckDone
                deckId={deckId}
                title={deck.title}
                questions={questions}
                thenUrl={thenUrl}
                onWatchPlay100={() => setPromoModalOpen(true)}
              />
            </motion.div>
          ) : midBreakOpen ? (
            <motion.div
              key="play100-mid-break"
              className="flex min-h-0 flex-1 flex-col justify-center py-2"
              initial={{ opacity: 0, scale: reduce ? 1 : 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={SPRING}
            >
              <Play100MidDeckCard onContinue={() => setMidBreakOpen(false)} />
            </motion.div>
          ) : (
            <motion.section
              key={q.id}
              custom={dir}
              variants={cardVariants}
              initial="enter"
              animate="center"
              exit="exit"
              aria-labelledby="q-title"
              className="flex min-h-0 flex-1 flex-col sm:justify-center"
              transition={SPRING}
            >
              <Question q={q} tag={theme.tag} previous={stances[q.id]} />
              <Duel q={q} sides={theme.sides} locked={locked} onPick={pick} friendsOn={friendsOn} previous={stances[q.id]} />
              <div className="flex flex-wrap items-center justify-center gap-2 pb-3 pt-1">
                {choices.slice(q.options.length).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => pick(c)}
                    aria-pressed={locked === c || (!locked && stances[q.id] === c)}
                    className={`min-h-12 rounded-full border-2 border-current px-6 text-lg font-semibold transition-[transform,opacity] duration-150 active:scale-95 ${
                      locked === c || (!locked && stances[q.id] === c) ? 'bg-[var(--fg)] text-[var(--bg)]' : ''
                    } ${locked && locked !== c ? 'opacity-30' : ''}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {locked && q.triviaReveal && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduce ? 0 : 0.24 }}
                  className="mb-3 rounded-[20px] bg-ink p-3.5 text-bone shadow-[0_6px_0_rgb(0_0_0_/_0.25)]"
                >
                  <p className="text-sm font-medium leading-snug">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-volt">The catch: </span>
                    {q.triviaReveal}
                  </p>
                  <button
                    type="button"
                    onClick={() => advanceAfterPick(false)}
                    className="btn btn-volt mt-2.5 h-10 w-full rounded-[12px] text-sm font-bold"
                  >
                    Next question
                  </button>
                </motion.div>
              )}
              {q.category === 'Gaming' && !adDismissed && (
                <Play100InlineAd onWatch={() => setPromoModalOpen(true)} onDismiss={() => setAdDismissed(true)} />
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </div>

      {!done && !midBreakOpen && (
        <footer
          className="relative z-10 mx-auto flex w-full max-w-[640px] items-center justify-between px-4"
          style={{ paddingBottom: 'max(14px, var(--safe-bottom))' }}
        >
          <button
            type="button"
            onClick={back}
            disabled={!canBack}
            className="flex min-h-11 items-center gap-1.5 rounded-full px-3 font-semibold disabled:opacity-30"
          >
            <Icon icon={UndoIcon} size={18} /> Back
          </button>
          <button
            type="button"
            onClick={() => {
              if (locked && q.triviaReveal) {
                advanceAfterPick(false);
                return;
              }
              setDir(1);
              if (stances[q.id]) clearStance(q.id);
              skipQuestion(q.id);
              const nextHandled = { ...handledRef.current, [q.id]: true };
              setNavState((s) => advancePlayNavigation(s, questions, nextHandled));
            }}
            className="min-h-11 rounded-full px-3 font-semibold"
          >
            {locked && q.triviaReveal ? 'Next' : 'Skip'}
          </button>
        </footer>
      )}
      <Play100PromoModal open={promoModalOpen} onClose={() => setPromoModalOpen(false)} />
    </div>
  );
}

const ETHIOPIC_RE = /[\u1200-\u137F]/;

function Question({ q, tag, previous }: { q: StanceQuestion; tag?: string; previous?: string }) {
  const art = centerArt(q);
  const text = capitalizePrompt(q.question);
  const size = text.length > 60 ? 'text-[34px] sm:text-5xl' : text.length > 34 ? 'text-[40px] sm:text-6xl' : 'text-[48px] sm:text-7xl';
  const amharic = ETHIOPIC_RE.test(text);
  return (
    <div className={`flex flex-col items-center text-center ${previous ? 'pb-3 pt-2.5' : 'pb-4 pt-5'}`}>
      {art && <Sticker src={art} size={84} tilt={-6} eager className="mb-3" />}
      <h1 id="q-title" className={`poster max-w-[16ch] ${size} ${amharic ? '!leading-[1.12]' : ''}`}>
        {text}
      </h1>
      {tag && <p className="mt-2 font-mono text-xs uppercase tracking-wider opacity-70">{tag}</p>}
      {previous && (
        <p className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full bg-current/12 px-3 py-1 text-xs font-semibold">
          <Icon icon={Tick02Icon} size={13} />
          <span className="truncate">Picked: {previous}</span>
        </p>
      )}
    </div>
  );
}

function Duel({
  q,
  sides,
  locked,
  onPick,
  friendsOn,
  previous,
}: {
  q: StanceQuestion;
  sides: Side[];
  locked: string | null;
  onPick: (c: string) => void;
  friendsOn: (c: string) => Array<{ name: string; handle: string; color: string; avatar?: string }>;
  previous?: string;
}) {
  const arts = optionArt(q);
  const reduce = useReducedMotion();
  const x = useMotionValue(0);
  const crossedRef = useRef<'left' | 'right' | null>(null);
  const leftScale = useTransform(x, [-120, 0], [1.05, 1]);
  const rightScale = useTransform(x, [0, 120], [1, 1.05]);
  const leftCommitOpacity = useTransform(x, [-70, -24], [1, 0]);
  const rightCommitOpacity = useTransform(x, [24, 70], [0, 1]);
  const isDuel = q.options.length === 2;

  useMotionValueEvent(x, 'change', (v) => {
    if (locked || reduce || !isDuel) return;
    const next = v <= -70 ? 'left' : v >= 70 ? 'right' : Math.abs(v) < 50 ? null : crossedRef.current;
    if (next && next !== crossedRef.current) {
      if (getRuntime().isTma) haptic('tap');
      else navigator.vibrate?.(6);
    }
    crossedRef.current = next;
  });

  if (!isDuel) {
    const compact = q.options.length >= 4;
    const grid = q.options.length > 4;
    return (
      <div className={grid ? 'grid min-h-0 flex-1 auto-rows-fr grid-cols-2 content-center gap-2' : `flex min-h-0 flex-1 flex-col justify-center ${compact ? 'gap-2' : 'gap-3'}`}>
        {q.options.map((o, i) => (
          <OptionRow
            key={o}
            label={o}
            art={arts[i]}
            k={'ABCDEFGH'[i] ?? String(i + 1)}
            side={sides[i]}
            state={stateOf(o, locked, previous)}
            onPick={onPick}
            friends={friendsOn(o)}
            compact={compact}
            stacked={grid}
          />
        ))}
      </div>
    );
  }

  return (
    <motion.div
      className="relative grid min-h-0 flex-1 grid-cols-2 gap-3 pb-3 [touch-action:pan-y] sm:h-[500px] sm:flex-none"
      drag={locked || reduce ? false : 'x'}
      style={{ x }}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.35}
      onDragEnd={(_, info) => {
        if (info.offset.x < -70 || info.velocity.x < -450) onPick(q.options[0]);
        else if (info.offset.x > 70 || info.velocity.x > 450) onPick(q.options[1]);
      }}
    >
      {q.options.map((o, i) => (
        <motion.div key={o} style={{ scale: i === 0 ? leftScale : rightScale }} className="min-h-0">
          <OptionTile
            label={o}
            art={arts[i]}
            side={sides[i]}
            tilt={i ? 5 : -5}
            state={stateOf(o, locked, previous)}
            onPick={onPick}
            friends={friendsOn(o)}
            dragCommitOpacity={locked || reduce ? undefined : i === 0 ? leftCommitOpacity : rightCommitOpacity}
          />
        </motion.div>
      ))}
      <span
        aria-hidden="true"
        className="poster pointer-events-none absolute left-1/2 top-[42%] grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 rotate-[-8deg] place-items-center rounded-full bg-ink pt-0.5 text-2xl text-volt ring-[5px] ring-[var(--bg)]"
      >
        vs
      </span>
    </motion.div>
  );
}

type TileState = 'idle' | 'won' | 'lost' | 'prev';
const stateOf = (o: string, locked: string | null, prev?: string): TileState =>
  locked ? (locked === o ? 'won' : 'lost') : prev === o ? 'prev' : 'idle';

const tileMotion = (s: TileState) => ({
  scale: s === 'won' ? 1.03 : s === 'lost' ? 0.93 : 1,
  rotate: s === 'won' ? -1.5 : 0,
  opacity: s === 'lost' ? 0.35 : 1,
});

function OptionTile({
  label,
  art,
  side,
  tilt,
  state,
  onPick,
  friends,
  dragCommitOpacity,
}: {
  label: string;
  art: string | null;
  side: Side;
  tilt: number;
  state: TileState;
  onPick: (c: string) => void;
  friends: Array<{ name: string; handle: string; color: string; avatar?: string }>;
  dragCommitOpacity?: MotionValue<number>;
}) {
  return (
    <motion.button
      type="button"
      onClick={() => onPick(label)}
      aria-pressed={state === 'won' || state === 'prev'}
      animate={tileMotion(state)}
      transition={SPRING}
      whileTap={{ scale: 0.96 }}
      className={`relative flex h-full max-h-[540px] w-full flex-col items-center justify-between overflow-hidden rounded-[28px] px-3 pb-5 pt-4 ${
        state === 'prev' ? 'outline outline-4 outline-offset-[-4px] outline-current' : ''
      }`}
      style={{ background: side.bg, color: side.fg }}
    >
      <span className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden p-2">
        {art ? (
          <ArtThumb
            src={art}
            size={156}
            tilt={tilt}
            eager
            fluid
            className="min-h-0 max-h-full max-w-full"
            photoClassName="aspect-square max-h-full w-[min(78%,168px)] max-w-full rounded-[22px]"
          />
        ) : (
          <span className="poster text-[96px] opacity-20">{firstGrapheme(label)}</span>
        )}
      </span>
      <span
        className={`poster w-full text-center [overflow-wrap:anywhere] ${ETHIOPIC_RE.test(label) ? '!leading-[1.12]' : ''}`}
        style={{ fontSize: `min(${label.length > 14 ? 40 : 52}px, calc((min(100vw, 640px) - 80px) / (${Math.max(5, ...label.split(/\s+/).map((w) => w.length))} * 1.12)))` }}
      >
        {label}
      </span>
      <AnimatePresence>
        {state === 'won' && (
          <motion.span
            className="absolute inset-x-0 top-[34%] flex flex-col items-center gap-2"
            initial={{ scale: 1.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', duration: 0.32, bounce: 0.3 }}
          >
            <Stamp className="text-3xl" color={side.fg}>Locked</Stamp>
            {friends.length > 0 && <AvatarStack people={friends} size={26} />}
          </motion.span>
        )}
      </AnimatePresence>
      {state === 'prev' && (
        <Stamp className="absolute right-3 top-3 text-base" color={side.fg}>Ur pick</Stamp>
      )}
      {dragCommitOpacity && state !== 'won' && (
        <motion.span
          aria-hidden="true"
          style={{ opacity: dragCommitOpacity }}
          className="pointer-events-none absolute left-3 top-3"
        >
          <Stamp className="text-base" color={side.fg}>Pick</Stamp>
        </motion.span>
      )}
    </motion.button>
  );
}

function OptionRow({
  label,
  art,
  k,
  side,
  state,
  onPick,
  friends,
  compact = false,
  stacked = false,
}: {
  label: string;
  art: string | null;
  k: string;
  stacked?: boolean;
  side: Side;
  state: TileState;
  onPick: (c: string) => void;
  friends: Array<{ name: string; handle: string; color: string; avatar?: string }>;
  compact?: boolean;
}) {
  if (stacked) {
    // Five or more options: a 2-column grid of square-ish tiles, art on top and name below.
    return (
      <motion.button
        type="button"
        onClick={() => onPick(label)}
        aria-pressed={state === 'won' || state === 'prev'}
        animate={tileMotion(state)}
        transition={SPRING}
        whileTap={{ scale: 0.96 }}
        style={{ background: side.bg, color: side.fg }}
        className={`relative flex min-h-[112px] w-full flex-col items-center justify-center gap-1 rounded-[24px] px-2 py-2 text-center ${
          state === 'prev' ? 'outline outline-4 outline-offset-[-4px] outline-current' : ''
        }`}
      >
        <span className="grid h-16 w-16 place-items-center">
          {art ? (
            <ArtThumb src={art} size={60} tilt={-4} eager photoClassName="h-14 w-14 rounded-[16px]" />
          ) : (
            <span className="poster text-4xl opacity-20">{k}</span>
          )}
        </span>
        <span className="poster text-[clamp(18px,5.4vw,26px)] leading-none [overflow-wrap:anywhere]">{label}</span>
        {state === 'won' ? (
          <span className="absolute right-2 top-2 flex items-center gap-1">
            {friends.length > 0 && <AvatarStack people={friends} size={20} max={2} />}
            <Stamp className="text-[11px]" color={side.fg}>Locked</Stamp>
          </span>
        ) : state === 'prev' ? (
          <Stamp className="absolute right-2 top-2 text-[11px]" color={side.fg}>Ur pick</Stamp>
        ) : null}
      </motion.button>
    );
  }
  return (
    <motion.button
      type="button"
      onClick={() => onPick(label)}
      aria-pressed={state === 'won' || state === 'prev'}
      animate={tileMotion(state)}
      transition={SPRING}
      whileTap={{ scale: 0.97 }}
      style={{ background: side.bg, color: side.fg }}
      className={`relative flex w-full flex-1 items-center gap-3 rounded-[26px] pl-2 pr-4 text-left ${
        compact ? 'min-h-[84px] max-h-[120px] py-1.5' : 'min-h-[104px] max-h-[160px] py-2'
      } ${state === 'prev' ? 'outline outline-4 outline-offset-[-4px] outline-current' : ''}`}
    >
      <span className={`grid shrink-0 place-items-center ${compact ? 'h-16 w-16' : 'h-24 w-24'}`}>
        {art ? (
          <ArtThumb
            src={art}
            size={compact ? 60 : 96}
            tilt={-4}
            eager
            photoClassName={compact ? 'h-14 w-14 rounded-[16px]' : 'h-20 w-20 rounded-[16px]'}
          />
        ) : (
          <span className={`poster opacity-20 ${compact ? 'text-4xl' : 'text-6xl'}`}>{k}</span>
        )}
      </span>
      <span
        className={`poster min-w-0 flex-1 [overflow-wrap:anywhere] ${
          compact ? 'text-[clamp(24px,7vw,34px)]' : 'text-[clamp(30px,8.6vw,42px)]'
        }`}
      >
        {label}
      </span>
      {state === 'won' ? (
        <span className="flex shrink-0 items-center gap-2">
          {friends.length > 0 && <AvatarStack people={friends} size={24} max={3} />}
          <Stamp className="text-base" color={side.fg}>Locked</Stamp>
        </span>
      ) : state === 'prev' ? (
        <Stamp className="shrink-0 text-sm" color={side.fg}>Ur pick</Stamp>
      ) : null}
    </motion.button>
  );
}

function DeckDone({
  deckId,
  title,
  questions,
  thenUrl,
  onWatchPlay100,
}: {
  deckId: string;
  title: string;
  questions: StanceQuestion[];
  thenUrl: string | null;
  onWatchPlay100: () => void;
}) {
  const { user, stances, friends, packs, allQuestions, customQuestions } = useAppStore();
  const nav = useNavigate();
  const reduce = useReducedMotion();
  const answered = questions.filter((q) => stances[q.id]);
  const [shownCount, setShownCount] = useState(reduce ? answered.length : 0);
  const ids = questions.map((q) => q.id);

  useEffect(() => {
    if (getRuntime().isTma) haptic('success');
    if (reduce) {
      setShownCount(answered.length);
      return;
    }
    const id = window.setTimeout(() => setShownCount(answered.length), 140);
    return () => window.clearTimeout(id);
  }, [answered.length, reduce]);

  useEffect(() => {
    if (thenUrl && thenUrl.startsWith('/')) {
      const t = window.setTimeout(() => nav(thenUrl, { replace: true }), 900);
      return () => window.clearTimeout(t);
    }
  }, [thenUrl, nav]);

  const matches = useMemo(
    () =>
      selectDeckDoneMatches({
        friends,
        myStances: stances,
        questionPool: allQuestions,
        questions,
      }),
    [friends, stances, allQuestions, questions]
  );

  const stickers = answered
    .map((q) => optionArt(q)[q.options.indexOf(stances[q.id])])
    .filter((s): s is string => Boolean(s))
    .slice(0, 5);

  // Built (and shortened) as soon as this screen shows, so Share opens the sheet at once.
  const longUrl = useMemo(
    () =>
      user
        ? buildChallengeShareUrl({
            senderName: user.displayName,
            senderHandle: user.handle,
            senderColor: user.monogramColor,
            senderAvatar: user.avatar,
            deckTitle: title,
            deckId,
            questionIds: ids,
            myStances: stances,
            customQuestions: customQuestions.filter((q) => ids.includes(q.id)),
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, title, deckId, ids.join(','), stances, customQuestions]
  );
  const shareUrl = useShortLink(longUrl);

  const share = async () => {
    if (!user || !shareUrl) {
      toast('Add ur name first so they know who sent it');
      nav(`/auth?next=${encodeURIComponent(`/play/${deckId}`)}`);
      return;
    }
    await shareLink({ url: shareUrl, text: `I wanna know where u stand? (${title})` });
  };

  return (
    <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto pb-6 text-center" aria-live="polite">
      <div className="relative mb-4 flex h-28 items-end justify-center">
        {stickers.map((s, i) => (
          <motion.span
            key={s + i}
            initial={reduce ? { opacity: 0 } : { y: 28, scale: 0.92, opacity: 0, rotate: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1, rotate: (i - (stickers.length - 1) / 2) * 9 }}
            transition={reduce ? { duration: 0.12 } : { ...SPRING, delay: STICKER_DELAYS[i] ?? 0.145 }}
            style={{ marginLeft: i ? -26 : 0 }}
          >
            <ArtThumb src={s} size={84} photoClassName="h-20 w-20 rounded-[18px]" />
          </motion.span>
        ))}
      </div>
      <h1 className="poster overflow-hidden pb-1 text-[64px] sm:text-8xl">
        <motion.span
          className="block"
          initial={reduce ? { opacity: 0 } : { y: '105%', opacity: 0.2 }}
          animate={{ y: '0%', opacity: 1 }}
          transition={reduce ? { duration: 0.12 } : { duration: 0.34, ease: POPOVER_EASE }}
        >
          Locked in
        </motion.span>
      </h1>
      <p className="tnum mt-1 font-mono text-sm">
        <NumberFlow value={shownCount} /> / {questions.length} picked
      </p>

      {thenUrl ? (
        <p className="mt-6 font-semibold">
          {thenUrl.startsWith('/create/stack') ? 'Back to ur stack' : 'Opening ur verdict'}
        </p>
      ) : (
        <>
          {matches.length > 0 && (
            <ul className="mt-7 w-full max-w-sm space-y-2 text-left">
              {matches.map(({ f, c }) => (
                <li key={f.profile.id}>
                  <Link
                    to={deckComparePath(deckId, title, f.profile.handle, packs)}
                    className="flex min-h-14 items-center gap-3 rounded-[18px] bg-ink px-3 text-bone active:scale-[0.98]"
                  >
                    <Avatar
                      name={f.profile.displayName}
                      handle={f.profile.handle}
                      color={f.profile.monogramColor}
                      avatar={f.profile.avatar}
                      size={36}
                    />
                    <span className="min-w-0 flex-1 truncate font-semibold">{f.profile.displayName}</span>
                    <span className="poster tnum text-3xl text-volt">{c.matchPercent}%</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-7 flex w-full max-w-sm flex-col gap-3">
            <button type="button" onClick={share} className="btn bg-ink text-bone shadow-[0_4px_0_rgb(0_0_0/0.35)]">
              <Icon icon={TelegramIcon} /> Send to Telegram
            </button>
            <Link to="/" className="btn border-2 border-ink">
              Pick another deck
            </Link>
          </div>
          {questions.some((item) => item.category === 'Gaming') && (
            <div className="mt-6 w-full max-w-sm rounded-[22px] bg-[#15120f] p-4 text-left text-[#f4eee4] ring-1 ring-white/15">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded bg-[#d3f36b] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#20231e]">
                  Play 100
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playSoftUiChime();
                    onWatchPlay100();
                  }}
                  className="text-xs font-bold text-[#d3f36b] underline-offset-4 hover:underline"
                >
                  ▶ Watch video + sound
                </button>
              </div>
              <p className="poster mt-2 text-[26px] leading-none text-[#f4eee4]">Did u know u can rank ur games?</p>
              <p className="mt-1 text-xs text-[#cfc6b6]">
                Build ur own /10 list, save ur queue &amp; compare rankings with friends.
              </p>
              <a
                href={PLAY100_SIGNUP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="btn mt-3 w-full bg-[#d3f36b] text-[#20231e]"
              >
                Rank ur games
              </a>
            </div>
          )}
        </>
      )}
    </section>
  );
}
