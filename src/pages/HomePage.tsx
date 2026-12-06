import { HERO_END_MS, HeroTitleText, nextHeroEffect } from '../components/HeroTitle';
import { GuessedAlert } from '../components/GuessedAlert';
import { ArrowRight01Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreatorLinks } from '../components/CreatorLinks';
import { AccountButton, Avatar, Icon, Sticker } from '../components/kit';
import { coverArt } from '../lib/art';
import { getRuntime } from '../lib/runtime';
import { openExternalLink } from '../lib/telegram';
import { useAppStore } from '../store/useAppStore';
import { CATEGORY_ORDER, TONES } from '../theme/palette';
import type { StanceQuestion } from '../types/stance';

function arts(qs: StanceQuestion[], n: number) {
  return qs.map(coverArt).filter((s): s is string => Boolean(s)).slice(0, n);
}

function Progress({ done, total, dark }: { done: number; total: number; dark?: boolean }) {
  const complete = total > 0 && done >= total;
  return (
    <span className={`tnum inline-flex items-center gap-1.5 font-mono text-[12px] ${dark ? 'text-bone/70' : 'text-ink/70'}`}>
      {String(done).padStart(2, '0')} / {String(total).padStart(2, '0')}
      {complete && (
        <span className={`rounded-full px-1.5 py-0.5 font-sans text-[10px] font-bold uppercase tracking-wider ${dark ? 'bg-volt text-ink' : 'bg-ink text-bone'}`}>
          Done
        </span>
      )}
    </span>
  );
}

function Fan({ srcs, size, spread = 10 }: { srcs: string[]; size: number; spread?: number }) {
  return (
    <span className="flex items-end" aria-hidden="true">
      {srcs.map((s, i) => (
        <span key={s} style={{ marginLeft: i ? -size * 0.38 : 0, zIndex: i === 1 ? 2 : 1 }}>
          <Sticker src={s} size={i === 1 ? size * 1.15 : size} tilt={(i - (srcs.length - 1) / 2) * spread} eager />
        </span>
      ))}
    </span>
  );
}

/** Pause after the title finishes so it can be read, then it shrinks into the top bar. */
const HERO_HOLD_AFTER_MS = 450;

export function HomePage() {
  const { user, unseenRelease, dismissRelease, packs, taxonomy, stances, getDeckQuestions, baseQuestions, customQuestions, needsRecoveryCode, friends } =
    useAppStore();
  const [activeTopic, setActiveTopic] = useState<string | null>(null);
  const guessable = friends
    .filter((f) => f.status === 'accepted' && Object.keys(f.stances).length >= 3)
    .sort((a, b) => Object.keys(b.stances).length - Object.keys(a.stances).length);
  const reduce = useReducedMotion();
  // Every visit: the title plays one of three React Bits effects (rotating), holds a beat, then shrinks into the
  // top bar so the decks get the screen. Reduced motion skips straight to the small title.
  const [heroDone, setHeroDone] = useState(Boolean(reduce));
  const [heroFx] = useState(nextHeroEffect);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reduce) return;
    const t = window.setTimeout(() => setHeroDone(true), HERO_END_MS[heroFx] + HERO_HOLD_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [reduce, heroFx]);

  useEffect(() => {
    if (heroDone) return;
    const scroller = rootRef.current?.closest('.stance-viewport');
    const onScroll = () => {
      const y = scroller ? scroller.scrollTop : window.scrollY;
      if (y > 6) setHeroDone(true);
    };
    const target: EventTarget = scroller ?? window;
    target.addEventListener('scroll', onScroll, { passive: true });
    return () => target.removeEventListener('scroll', onScroll);
  }, [heroDone]);

  const FLAGSHIP_SIDE_IDS = new Set(['closest-friends', 'fandom-anime', '2am-chaos']);
  const deck = (id: string) => getDeckQuestions(id).questions;
  const count = (qs: StanceQuestion[]) => qs.filter((q) => stances[q.id]).length;
  const quick = deck('quick-15');
  const quickDone = count(quick);
  const side = packs.filter((p) => FLAGSHIP_SIDE_IDS.has(p.id));
  const spotlightPacks = packs.filter((p) => p.id !== 'quick-15' && !FLAGSHIP_SIDE_IDS.has(p.id));
  const sideTone = ['#FFB494', '#FF9A2E', '#D6F84A'];
  const spotlightTone = ['#C6A7FF', '#FF5A47', '#5CA8FF', '#F58CFF', '#FF9A2E'];

  return (
    <div ref={rootRef}>
      <div className="stance-sticky-top flex items-center justify-between pb-2.5">
        {/* The hero title shrinks into this small one, so the line stays on screen. */}
        <span className="relative h-7 min-w-0 flex-1">
          <motion.span
            initial={false}
            animate={{ opacity: heroDone ? 0 : 1 }}
            transition={{ duration: 0.15 }}
            className="poster absolute inset-y-0 left-0 flex items-center text-lg text-dust"
          >
            Stance
          </motion.span>
          <motion.span
            initial={false}
            animate={heroDone ? { opacity: 1, transform: 'translateY(0px) scale(1)' } : { opacity: 0, transform: 'translateY(14px) scale(1.25)' }}
            transition={{ duration: 0.32, delay: heroDone && !reduce ? 0.12 : 0, ease: [0.23, 1, 0.32, 1] }}
            aria-hidden="true"
            className="poster absolute inset-y-0 left-0 flex origin-left items-center whitespace-nowrap text-[22px]"
          >
            Where <span className="px-[0.2em] text-volt">u</span> stand?
          </motion.span>
        </span>
        <AccountButton />
      </div>

      {needsRecoveryCode && (
        <Link to="/me" className="lift mt-2 flex items-center justify-between gap-3 rounded-[20px] bg-hot/15 p-4">
          <span className="text-sm font-semibold text-bone">No recovery code yet. Make one now.</span>
          <span className="poster shrink-0 text-lg text-hot">Fix</span>
        </Link>
      )}

      <AnimatePresence initial={false}>
        {unseenRelease && (
          <motion.section
            key={unseenRelease.id}
            aria-label={unseenRelease.title}
            initial={false}
            exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0, marginTop: 0 }}
            transition={{ duration: reduce ? 0 : 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="mt-2 overflow-hidden"
          >
            <div className="relative rounded-[18px] border-[1.5px] border-volt/35 bg-raised px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="tnum shrink-0 rounded-full bg-volt px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink">
                    {unseenRelease.badge}
                  </span>
                  <span className="text-[13px] font-bold text-bone">{unseenRelease.title}</span>
                </div>
                <button
                  type="button"
                  aria-label="Dismiss update"
                  onClick={() => dismissRelease(unseenRelease.id)}
                  className="-my-2 -mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-dust hover:text-bone active:scale-95"
                >
                  <Icon icon={Cancel01Icon} size={16} />
                </button>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <p className="min-w-0 text-[11px] leading-snug text-bone/75">{unseenRelease.body}</p>
                <div className="flex shrink-0 items-center gap-1.5">
                  {user && !user.avatar && (
                    <Link
                      to="/me#sticker"
                      onClick={() => dismissRelease(unseenRelease.id)}
                      className="inline-flex min-h-[32px] items-center rounded-full border border-line bg-ink px-2.5 py-1 text-[11px] font-semibold text-bone active:scale-95"
                    >
                      Sticker
                    </Link>
                  )}
                  <Link
                    to="/create/stack"
                    onClick={() => dismissRelease(unseenRelease.id)}
                    className="inline-flex min-h-[32px] items-center rounded-full bg-volt px-3 py-1 text-[11px] font-bold text-ink active:scale-95"
                  >
                    Build a stack
                  </Link>
                </div>
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <motion.div
        initial={false}
        animate={{ height: heroDone ? 0 : 'auto' }}
        transition={{ duration: reduce ? 0 : 0.32, ease: [0.77, 0, 0.175, 1] }}
        className="overflow-hidden"
      >
        <motion.h1
          aria-label="I wanna know where u stand?"
          initial={false}
          animate={
            heroDone
              ? { transform: 'translateY(-48px) scale(0.24)', opacity: 0 }
              : { transform: 'translateY(0px) scale(1)', opacity: 1 }
          }
          transition={{ duration: reduce ? 0 : 0.32, ease: [0.77, 0, 0.175, 1] }}
          className="poster origin-top-left pb-6 pt-3 text-[clamp(60px,18vw,104px)]"
        >
          {!reduce && <HeroTitleText effect={heroFx} />}
        </motion.h1>
      </motion.div>

      <GuessedAlert onlyNew className="mb-3 mt-2" />

      <Link
        to="/play/quick-15"
        className="lift relative flex min-h-[230px] flex-col justify-between overflow-hidden rounded-[30px] bg-bone p-5 text-ink"
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="poster text-[52px]">Quick 15</h2>
            <Progress done={quickDone} total={quick.length} />
          </div>
          <span className="absolute -right-2 bottom-3">
            <Fan srcs={arts(quick, 3)} size={96} />
          </span>
        </div>
        <span className="relative z-10 mt-6 inline-flex h-12 w-fit items-center gap-2 rounded-full bg-ink px-5 font-semibold text-bone">
          {quickDone === 0 ? 'Start' : quickDone >= quick.length ? 'Replay' : 'Keep going'}
          <Icon icon={ArrowRight01Icon} size={18} />
        </span>
      </Link>

      <div className="mt-3 grid grid-cols-2 gap-3">
        {side.map((p, i) => {
          const qs = deck(p.id);
          const tall = i === 0;
          return (
            <Link
              key={p.id}
              to={`/play/${p.id}`}
              className={`lift relative flex flex-col justify-between overflow-hidden rounded-[26px] p-4 text-ink ${tall ? 'row-span-2 min-h-[300px]' : 'min-h-[144px]'}`}
              style={{ background: sideTone[i % 3] }}
            >
              <div className="relative z-10">
                <h2 className="poster text-[30px]">{p.name}</h2>
                <Progress done={count(qs)} total={qs.length} />
              </div>
              <span className={`absolute ${tall ? 'bottom-3 left-1/2 -translate-x-1/2' : '-bottom-2 -right-2'}`}>
                <Fan srcs={arts(qs, tall ? 3 : 2)} size={tall ? 74 : 58} spread={tall ? 12 : 14} />
              </span>
            </Link>
          );
        })}
      </div>

      <Link
        to="/play/all-106"
        className="lift mt-3 flex min-h-[88px] items-center justify-between gap-3 rounded-[26px] border-[1.5px] border-line bg-ink-2 px-5"
      >
        <div>
          <h2 className="poster text-[34px]">All {baseQuestions.length}</h2>
          <Progress done={count(baseQuestions)} total={baseQuestions.length} dark />
        </div>
        <Fan srcs={arts(baseQuestions.filter((_, i) => i % 17 === 3), 4)} size={46} spread={8} />
      </Link>

      {customQuestions.length > 0 && (
        <Link
          to="/play/friends-custom"
          className="lift mt-3 flex min-h-[72px] items-center justify-between rounded-[26px] bg-ink-3 px-5"
        >
          <h2 className="poster text-[28px]">From ur friends</h2>
          <Progress done={count(customQuestions)} total={customQuestions.length} dark />
        </Link>
      )}

      {guessable.length > 0 && (
        <section aria-label="Guess a friend" className="mt-3 rounded-[28px] border border-line bg-ink-2 p-4">
          <div className="flex items-center gap-3">
            <img src="/assets/obj/crystal-ball.png" alt="" className="h-10 w-10 shrink-0 object-contain" />
            <span className="min-w-0">
              <span className="poster block text-[26px] leading-none text-volt">Guess a friend</span>
              <span className="block text-sm text-dust">Pick what they said</span>
            </span>
          </div>
          <div className="no-scrollbar -mx-4 mt-3.5 flex gap-2.5 overflow-x-auto px-4 pb-1">
            {guessable.map((f) => (
              <Link
                key={f.profile.id}
                to={`/guess/${f.profile.handle}`}
                aria-label={`Guess ${f.profile.displayName}'s picks`}
                className="flex w-[84px] shrink-0 flex-col items-center gap-1.5 rounded-[12px] border border-line bg-ink px-2 py-2.5 shadow-[0_3px_0_#0c0a08] transition-[transform,box-shadow] duration-150 active:translate-y-[2px] active:shadow-none"
              >
                <Avatar name={f.profile.displayName} handle={f.profile.handle} color={f.profile.monogramColor} avatar={f.profile.avatar} size={46} />
                <span className="w-full truncate text-center text-xs font-semibold text-bone">{f.profile.displayName.split(' ')[0]}</span>
                <span className="rounded-full bg-volt px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide text-ink">
                  Guess
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <h2 className="poster mb-3 mt-10 text-[32px]">By topic</h2>
      <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-2">
        {CATEGORY_ORDER.map((c) => {
          const qs = baseQuestions.filter((q) => q.category === c);
          const t = TONES[c];
          return (
            <li key={c} className="snap-start">
              <Link
                to={`/play/${t.slug}`}
                className="relative flex h-[150px] w-[124px] flex-col justify-between overflow-hidden rounded-[22px] p-3 text-ink active:scale-[0.97]"
                style={{ background: t.bg }}
                aria-label={`${c}, ${count(qs)} of ${qs.length} picked`}
              >
                <span className="relative z-10 flex flex-col gap-0.5">
                  <span className="poster text-[22px] leading-tight">{t.short}</span>
                  <Progress done={count(qs)} total={qs.length} />
                </span>
                <span className="pointer-events-none absolute -bottom-1 -right-1">
                  <Sticker src={arts(qs, 1)[0] ?? '/assets/obj/game-die.png'} size={72} tilt={8} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="mt-3">
        <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Drill down by subtopic">
          <button
            type="button"
            role="tab"
            aria-selected={activeTopic === null}
            onClick={() => setActiveTopic(null)}
            className="chip shrink-0 text-xs"
          >
            All topics
          </button>
          {CATEGORY_ORDER.map((c) => {
            const selected = activeTopic === c;
            return (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTopic(selected ? null : c)}
                className="chip shrink-0 text-xs"
              >
                {TONES[c].short}
              </button>
            );
          })}
        </div>
        {activeTopic && (() => {
          const catTax = taxonomy.find((item) => item.category === activeTopic);
          const catQs = baseQuestions.filter((q) => q.category === activeTopic);
          if (!catTax) return null;
          return (
            <div className="no-scrollbar -mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1" aria-label={`${activeTopic} subtopics`}>
              <Link
                to={`/play/${TONES[catTax.category].slug}`}
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-volt px-3.5 text-xs font-bold text-ink"
              >
                <span>All {TONES[catTax.category].short}</span>
                <span className="tnum font-mono text-[11px] opacity-75">{catQs.length}</span>
              </Link>
              {catTax.subcategories.map((sub) => {
                const subCount = catQs.filter((q) => q.subcategory === sub.id).length;
                if (subCount === 0) return null;
                return (
                  <Link
                    key={sub.id}
                    to={`/play/sub-${sub.id}`}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-line bg-ink-2 px-3.5 text-xs font-semibold text-bone"
                  >
                    <span>{sub.label}</span>
                    <span className="tnum font-mono text-[11px] text-dust">{subCount}</span>
                  </Link>
                );
              })}
            </div>
          );
        })()}
      </div>

      {spotlightPacks.length > 0 && (
        <>
          <h2 className="poster mb-3 mt-9 text-[32px]">Fresh decks</h2>
          <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-2">
            {spotlightPacks.map((p, i) => {
              const qs = deck(p.id);
              return (
                <li key={p.id} className="w-[218px] shrink-0 snap-start">
                  <Link
                    to={`/play/${p.id}`}
                    className="lift relative flex min-h-[112px] flex-col justify-between overflow-hidden rounded-[22px] p-3.5 text-ink"
                    style={{ background: spotlightTone[i % spotlightTone.length] }}
                  >
                    <div className="relative z-10 pr-16">
                      <h3 className="poster text-[24px] leading-[0.95]">{p.name}</h3>
                      <p className="mt-0.5 text-[11px] font-semibold text-ink/75">{p.bestFor}</p>
                    </div>
                    <span className="absolute bottom-2 right-2">
                      <Fan srcs={arts(qs, 2)} size={48} spread={12} />
                    </span>
                    <div className="relative z-10 mt-3">
                      <Progress done={count(qs)} total={qs.length} />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <h2 className="poster mb-3 mt-10 text-[32px]">More games</h2>
      <div className="grid grid-cols-2 gap-3">
        {[
          { name: 'Kitefew', note: 'Slice it', href: 'https://kitefew.vercel.app', bg: '#ff5a47' },
          { name: 'Play 100', note: '100 games', href: 'https://play-100-collection.vercel.app', bg: '#5ca8ff' },
        ].map((g) => (
          <a
            key={g.name}
            href={g.href}
            target="_blank"
            rel="noopener"
            onClick={(e) => {
              if (getRuntime().isTma) {
                e.preventDefault();
                openExternalLink(g.href);
              }
            }}
            className="lift flex min-h-[96px] flex-col justify-between rounded-[24px] p-4 text-ink"
            style={{ background: g.bg }}
          >
            <span className="poster text-[30px]">{g.name}</span>
            <span className="text-sm font-semibold">{g.note}</span>
          </a>
        ))}
      </div>

      <CreatorLinks variant="strip" />
    </div>
  );
}