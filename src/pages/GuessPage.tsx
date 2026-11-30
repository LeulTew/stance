import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArtThumb, Avatar, BackButton, Empty, Stamp } from '../components/kit';
import { optionArt } from '../lib/art';
import { useSubmitGuessRound, type GuessAnswer } from '../lib/guessRemote';
import { capitalizePrompt } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import { duelTheme } from '../theme/duels';
import type { StanceQuestion } from '../types/stance';

const ROUND = 10;
const SPRING = { type: 'spring', stiffness: 520, damping: 34 } as const;

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function scoreLine(score: number, total: number, first: string) {
  const r = total ? score / total : 0;
  if (r === 1) return `U know ${first} better than ${first} does.`;
  if (r >= 0.7) return `Certified ${first} expert.`;
  if (r >= 0.4) return `U kinda know ${first}. Kinda.`;
  return `Do u even know ${first}?`;
}

/**
 * Guess mode: the player picks what a friend chose, not their own answer. The friend's avatar
 * rides on top of every screen so it never reads as a normal play deck.
 */
export function GuessPage() {
  const { handle } = useParams();
  const [params] = useSearchParams();
  const { friends, allQuestions, authState } = useAppStore();
  const submitRound = useSubmitGuessRound();
  const reduce = useReducedMotion();
  const friend = friends.find((f) => f.profile.handle === handle && f.status === 'accepted');
  const [seed, setSeed] = useState(0);

  const [i, setI] = useState(0);
  const [guess, setGuess] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [answers, setAnswers] = useState<GuessAnswer[]>([]);
  const sentRef = useRef(false);
  const canSend = authState === 'signedIn' && Boolean(submitRound);

  // Draw the deck once per round and reset round progress whenever friend/handle/seed changes.
  // Friend background sync updates don't re-trigger this so cards never swap mid-tap.
  const [deckIds, setDeckIds] = useState<string[] | null>(null);
  const ready = Boolean(friend);
  useEffect(() => {
    setI(0);
    setGuess(null);
    setScore(0);
    setAnswers([]);
    sentRef.current = false;
    if (!friend) {
      setDeckIds(null);
      return;
    }
    const only = params.get('ids')?.split(',').filter(Boolean);
    const pool = allQuestions.filter((q) => {
      const theirs = friend.stances[q.id];
      return theirs && (!only || only.includes(q.id)) && [...q.options, 'Both', 'Neither'].includes(theirs);
    });
    setDeckIds(shuffle(pool).slice(0, ROUND).map((q) => q.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, handle, seed]);
  const deck = useMemo<StanceQuestion[]>(() => {
    const byId = new Map(allQuestions.map((q) => [q.id, q]));
    return (deckIds ?? []).map((id) => byId.get(id)).filter((q): q is StanceQuestion => Boolean(q));
  }, [deckIds, allQuestions]);

  // When the last card is answered, send the round once so the friend sees how well u know them.
  useEffect(() => {
    if (!friend || !submitRound || !canSend || sentRef.current) return;
    if (!deckIds?.length || answers.length < deckIds.length) return;
    sentRef.current = true;
    submitRound(friend.profile.id, answers).catch(() => {
      // Offline or signed out mid-round: the score still shows here, the friend just isn't pinged.
    });
  }, [answers, deckIds, friend, submitRound, canSend]);

  if (!friend) {
    return (
      <Empty
        art="/assets/obj/dotted-line-face.png"
        title="Not in ur circle"
        body={`No friend called @${handle ?? ''} yet.`}
        action={<Link to="/friends" className="btn btn-volt">Back to friends</Link>}
      />
    );
  }

  const first = friend.profile.displayName.split(' ')[0];
  const back = `/friends/${friend.profile.handle}`;
  const who = (
    <Avatar
      name={friend.profile.displayName}
      handle={friend.profile.handle}
      color={friend.profile.monogramColor}
      avatar={friend.profile.avatar}
      size={30}
    />
  );

  if (deckIds === null) return <div className="min-h-[60svh]" aria-busy="true" />;
  if (deck.length === 0) {
    return (
      <Empty
        art="/assets/obj/crystal-ball.png"
        title={`${first} has no picks here yet`}
        body={`Once ${first} plays some cards, u can guess them.`}
        action={<Link to={back} className="btn btn-volt">Back</Link>}
      />
    );
  }

  const done = i >= deck.length;
  if (done) {
    return (
      <div className="flex min-h-[70svh] flex-col items-center justify-center text-center">
        <Avatar
          name={friend.profile.displayName}
          handle={friend.profile.handle}
          color={friend.profile.monogramColor}
          avatar={friend.profile.avatar}
          size={88}
        />
        <p className="mt-4 font-mono text-xs uppercase tracking-widest text-dust">Mind read</p>
        <p className="poster tnum mt-1 text-[96px] leading-none text-volt">
          {score}/{deck.length}
        </p>
        <p className="mt-2 max-w-[26ch] text-lg font-semibold">{scoreLine(score, deck.length, first)}</p>
        {canSend && <p className="mt-1 text-sm text-dust">{first} gets ur score.</p>}
        <div className="mt-8 flex gap-3">
          <button
            type="button"
            className="btn btn-volt"
            onClick={() => {
              setSeed((n) => n + 1);
              setI(0);
              setScore(0);
              setAnswers([]);
              sentRef.current = false;
              setGuess(null);
            }}
          >
            Again
          </button>
          <Link to={back} className="btn btn-ghost">
            Done
          </Link>
        </div>
      </div>
    );
  }

  const q = deck[i];
  const theirs = friend.stances[q.id];
  const theme = duelTheme(q);
  const arts = optionArt(q);
  const choices = [...q.options, ...(q.allowBoth ? ['Both'] : []), ...(q.allowNeither ? ['Neither'] : [])];
  const extras = choices.slice(q.options.length);
  const grid = q.options.length === 2 || q.options.length > 4;
  const right = guess !== null && guess === theirs;

  const pick = (c: string) => {
    if (guess !== null) return;
    setGuess(c);
    if (c === theirs) setScore((n) => n + 1);
    setAnswers((a) => [...a, { questionId: q.id, guess: c }]);
    navigator.vibrate?.(c === theirs ? 8 : [6, 40, 6]);
  };

  return (
    <div className="flex min-h-[var(--app-vh)] flex-col px-4 pb-[max(16px,var(--safe-bottom))] pt-[max(12px,var(--safe-top))]">
      <div className="flex items-center justify-between gap-2 pb-3">
        <BackButton to={back} />
        <span className="tnum font-mono text-xs text-dust">
          {i + 1}/{deck.length} · {score} right
        </span>
      </div>

      {/* Mode banner: says whose head u are in, every card. */}
      <div className="flex items-center gap-2.5 rounded-full border-2 border-dashed border-volt/60 py-1.5 pl-1.5 pr-4">
        {who}
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">
          What did <span className="text-volt">{first}</span> pick?
        </p>
        <span className="font-mono text-[10px] uppercase tracking-widest text-volt">Guess</span>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={q.id}
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: -24 }}
          transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
          className="mt-4 flex flex-1 flex-col rounded-[28px] p-3"
          style={{ background: theme.bg, color: theme.fg }}
        >
          <h1 className={`poster px-1 pt-1 text-[clamp(28px,8vw,40px)] ${/[\u1200-\u137F]/.test(q.question) ? '!leading-[1.12]' : 'leading-[0.95]'}`}>{capitalizePrompt(q.question)}</h1>

          <div className={`mt-3 grid flex-1 content-center gap-2 ${grid ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {q.options.map((o, k) => {
              const side = theme.sides[k] ?? { bg: '#f4eee4', fg: '#15120f' };
              const isTheirs = guess !== null && o === theirs;
              const isMine = guess === o;
              const dim = guess !== null && !isTheirs && !isMine;
              return (
                <motion.button
                  key={o}
                  type="button"
                  onClick={() => pick(o)}
                  disabled={guess !== null}
                  animate={{ opacity: dim ? 0.35 : 1, scale: isTheirs ? 1.02 : 1 }}
                  transition={SPRING}
                  whileTap={guess === null ? { scale: 0.96 } : undefined}
                  style={{ background: side.bg, color: side.fg }}
                  className={`relative flex min-h-[96px] items-center gap-2 rounded-[22px] px-2 py-2 ${
                    grid ? 'flex-col justify-center text-center' : 'text-left'
                  } ${isMine && !right ? 'outline-dashed outline-[3px] outline-offset-[-3px] outline-current' : ''}`}
                >
                  {arts[k] && <ArtThumb src={arts[k]!} size={grid ? 64 : 56} tilt={-4} eager />}
                  <span className={`poster min-w-0 text-[clamp(20px,6vw,30px)] [overflow-wrap:anywhere] ${/[\u1200-\u137F]/.test(o) ? '!leading-[1.12]' : 'leading-none'}`}>{o}</span>
                  <AnimatePresence>
                    {isTheirs && (
                      <motion.span
                        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.4, y: -12 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        transition={SPRING}
                        className="absolute -right-1 -top-2"
                      >
                        {who}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.button>
              );
            })}
          </div>

          {extras.length > 0 && (
            <div className="mt-2 flex gap-2">
              {extras.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => pick(c)}
                  disabled={guess !== null}
                  className={`relative min-h-12 flex-1 rounded-full bg-ink/15 font-semibold transition-opacity ${
                    guess !== null && c !== theirs && c !== guess ? 'opacity-35' : ''
                  } ${c === theirs && guess !== null ? 'bg-ink text-bone' : ''}`}
                >
                  {c}
                </button>
              ))}
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <div className="mt-3 flex min-h-14 items-center justify-between gap-3">
        {guess === null ? (
          <p className="text-sm text-dust">Not ur answer. Theirs.</p>
        ) : (
          <>
            <Stamp className="text-lg" color={right ? '#d6f84a' : '#ff5a47'}>
              {right ? 'Called it' : `Nope, ${first} said ${theirs}`}
            </Stamp>
            <button
              type="button"
              className="btn btn-volt shrink-0"
              onClick={() => {
                setGuess(null);
                setI((n) => n + 1);
              }}
            >
              {i + 1 === deck.length ? 'Score' : 'Next'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
