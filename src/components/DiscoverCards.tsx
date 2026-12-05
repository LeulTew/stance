import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  ArrowUpRight01Icon,
  CheckmarkCircle02Icon,
  FireIcon,
  Share01Icon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from '@hugeicons/core-free-icons';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { coverArt, optionArt } from '../lib/art';
import { capitalizePrompt } from '../lib/format';
import type { CuriosityTag, FeedEntry, FeedSide } from '../lib/fypRanker';
import { getRuntime } from '../lib/runtime';
import { haptic } from '../lib/telegram';
import { tone } from '../theme/palette';
import { ArtThumb, AvatarStack, Icon, Stamp } from './kit';

const TAG_META: Record<
  CuriosityTag,
  { label: string; highlight?: boolean }
> = {
  needs_vote: { label: 'Ur tiebreak', highlight: true },
  dead_split: { label: 'Dead split' },
  unanimous: { label: 'Group lock' },
  rare_twin: { label: 'Rare twin' },
  rebel: { label: 'Solo stance' },
  nobody: { label: 'Untapped' },
  hot_custom: { label: 'Circle ask' },
  wildcard: { label: 'Explore' },
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Renders bold poster headlines with bidirectional isolation around names/choices
 * so mixed RTL/LTR friend handles never scramble adjacent words or punctuation.
 */
export function PosterHeadline({
  text,
  pick,
  names = [],
}: {
  text: string;
  pick: string;
  names?: ReadonlyArray<string>;
}) {
  const parts = useMemo(() => {
    const tokens = [pick, ...names]
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .sort((a, b) => b.length - a.length);
    if (tokens.length === 0) return [{ raw: text, isPick: false, isName: false }];

    const re = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'gi');
    const pickLower = pick.trim().toLowerCase();
    const nameSet = new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean));

    return text
      .split(re)
      .filter((part) => part.length > 0)
      .map((raw) => {
        const lower = raw.toLowerCase();
        return {
          raw,
          isPick: Boolean(pickLower) && lower === pickLower,
          isName: nameSet.has(lower),
        };
      });
  }, [text, pick, names]);

  return (
    <span className="[overflow-wrap:anywhere]">
      {parts.map((part, idx) => {
        if (part.isPick) {
          return (
            <bdi
              key={`${idx}-${part.raw}`}
              dir="auto"
              className="my-0.5 inline-block rounded-[7px] bg-ink px-1.5 py-[1px] text-bone [box-decoration-break:clone]"
            >
              {part.raw}
            </bdi>
          );
        }
        if (part.isName) {
          return (
            <bdi key={`${idx}-${part.raw}`} dir="auto" className="unicode-isolate">
              {part.raw}
            </bdi>
          );
        }
        return <span key={`${idx}-${part.raw}`}>{part.raw}</span>;
      })}
    </span>
  );
}

function CuriosityBadge({ tag }: { tag: CuriosityTag }) {
  const meta = TAG_META[tag];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider ${
        meta.highlight ? 'bg-ink text-volt' : 'bg-ink/85 text-bone'
      }`}
    >
      {tag === 'needs_vote' ? (
        <Icon icon={FireIcon} size={12} stroke={2.4} />
      ) : tag === 'wildcard' ? (
        <Icon icon={ArrowUpRight01Icon} size={12} stroke={2.4} />
      ) : null}
      <span>{meta.label}</span>
    </span>
  );
}

/** Shows proportional friend alignment bars for each voted choice on a card. */
function ConsensusBars({
  sides,
  myChoice,
  compact = false,
}: {
  sides: ReadonlyArray<FeedSide>;
  myChoice: string | null;
  compact?: boolean;
}) {
  if (sides.length === 0) return null;
  const shown = sides.slice(0, compact ? 2 : 3);

  return (
    <ul className="space-y-1.5" aria-label="Circle split breakdown">
      {shown.map((side) => {
        const isMine = myChoice === side.choice;
        return (
          <li
            key={side.choice}
            className="relative overflow-clip rounded-[14px] bg-ink/12 px-3 py-2"
          >
            <div
              aria-hidden="true"
              className="absolute inset-y-0 left-0 bg-ink/15 transition-[width] duration-300 [transition-timing-function:var(--ease-out)]"
              style={{ width: `${Math.max(8, side.pct)}%` }}
            />
            <div className="relative flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                {isMine && (
                  <span
                    className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-ink text-volt"
                    aria-label="Ur pick"
                  >
                    <Icon icon={CheckmarkCircle02Icon} size={11} stroke={2.4} />
                  </span>
                )}
                <span className="truncate text-xs font-extrabold text-ink">
                  <bdi dir="auto">{side.choice}</bdi>
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <AvatarStack people={side.people} size={20} max={3} />
                <span className="tnum font-mono text-[11px] font-bold text-ink">
                  {side.pct}%
                </span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Interactive inline choice buttons for unanswered circle tiebreakers. */
function TiebreakerVoteControls({
  entry,
  onVote,
}: {
  entry: FeedEntry;
  onVote: (entry: FeedEntry, choice: string) => void;
}) {
  const q = entry.question;
  const arts = optionArt(q);
  const two = q.options.length === 2;

  return (
    <div className="mt-3">
      {/* The card's detail line often already is the question; don't print it twice. */}
      {q.question.trim().toLowerCase() !== entry.detail?.trim().toLowerCase() && (
        <p className="mb-2 text-xs font-semibold text-ink/80">{capitalizePrompt(q.question)}</p>
      )}
      <div className={two || q.options.length > 3 ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
        {q.options.map((opt, idx) => {
          const art = arts[idx];
          return (
            <button
              key={opt}
              type="button"
              onClick={() => onVote(entry, opt)}
              className="flex min-h-12 items-center gap-2.5 rounded-[14px] bg-ink px-3 py-2 text-left text-bone shadow-[0_3px_0_rgb(21_18_15_/_0.3)] transition-transform active:translate-y-0.5 active:scale-[0.98]"
            >
              {art && <ArtThumb src={art} size={32} className="shrink-0" />}
              <span className="poster line-clamp-2 min-w-0 flex-1 text-lg leading-[0.95] [overflow-wrap:anywhere]">
                <bdi dir="auto">{opt}</bdi>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CardActionBar({
  entry,
  reaction,
  onReact,
  onOpen,
  onShare,
  vertical = false,
}: {
  entry: FeedEntry;
  reaction?: 'more' | 'less';
  onReact: (entry: FeedEntry, type: 'more' | 'less') => void;
  onOpen: (entry: FeedEntry) => void;
  onShare: (entry: FeedEntry) => void;
  vertical?: boolean;
}) {
  const linkLabel = entry.entryType === 'tiebreaker' ? 'Play card' : 'Open poster';
  const targetPath = entry.cardPath ?? `/play/${entry.questionId}`;

  return (
    <div
      className={
        vertical
          ? 'flex flex-col items-center gap-2'
          : 'mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink/15 pt-2.5'
      }
    >
      <div className={vertical ? 'flex flex-col gap-2' : 'flex items-center gap-1.5'}>
        <button
          type="button"
          aria-pressed={reaction === 'more'}
          aria-label="More like this"
          onClick={() => onReact(entry, 'more')}
          className={`grid h-11 w-11 place-items-center rounded-full transition-transform active:scale-95 ${
            reaction === 'more'
              ? 'bg-volt text-ink ring-2 ring-ink'
              : 'bg-ink/85 text-bone'
          }`}
        >
          <Icon icon={ThumbsUpIcon} size={18} stroke={2.1} />
        </button>
        <button
          type="button"
          aria-pressed={reaction === 'less'}
          aria-label="Less like this"
          onClick={() => onReact(entry, 'less')}
          className={`grid h-11 w-11 place-items-center rounded-full transition-transform active:scale-95 ${
            reaction === 'less' ? 'bg-hot text-ink' : 'bg-ink/85 text-bone'
          }`}
        >
          <Icon icon={ThumbsDownIcon} size={18} stroke={2.1} />
        </button>
        <button
          type="button"
          aria-label="Share with friends"
          onClick={() => onShare(entry)}
          className="grid h-11 w-11 place-items-center rounded-full bg-ink/85 text-bone transition-transform active:scale-95"
        >
          <Icon icon={Share01Icon} size={18} stroke={2.1} />
        </button>
      </div>

      <Link
        to={targetPath}
        onClick={() => onOpen(entry)}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink px-3.5 text-xs font-bold uppercase tracking-wider text-bone transition-transform active:scale-95 ${
          vertical ? 'px-3' : ''
        }`}
      >
        <span>{vertical ? 'Card' : linkLabel}</span>
        <Icon icon={ArrowUpRight01Icon} size={15} stroke={2.3} />
      </Link>
    </div>
  );
}

function TriviaCatchBanner({ reveal }: { reveal?: string | null }) {
  if (!reveal) return null;
  return (
    <div className="rounded-[14px] bg-ink px-3.5 py-2.5 text-xs font-medium leading-snug text-bone">
      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-volt">The catch: </span>
      <span>{reveal}</span>
    </div>
  );
}

/** Editorial poster card for the scrollable For You feed. */
export function DiscoverFeedCard({
  entry,
  reaction,
  index,
  onVote,
  onReact,
  onOpen,
  onShare,
}: {
  entry: FeedEntry;
  reaction?: 'more' | 'less';
  index: number;
  onVote: (entry: FeedEntry, choice: string) => void;
  onReact: (entry: FeedEntry, type: 'more' | 'less') => void;
  onOpen: (entry: FeedEntry) => void;
  onShare: (entry: FeedEntry) => void;
}) {
  const t = tone(entry.category);
  const q = entry.question;
  const pickIdx = q.options.findIndex((o) => o === entry.choiceLabel);
  const opts = optionArt(q);
  const art = (pickIdx >= 0 ? opts[pickIdx] : null) ?? coverArt(q);
  const participantNames = entry.participants.map((p) => p.short);
  const showVotePrompt = entry.entryType === 'tiebreaker' && !entry.myChoice;

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.22, delay: Math.min(index, 6) * 0.028 }}
      className="relative overflow-clip rounded-[30px] p-4 text-ink shadow-[0_6px_0_rgb(0_0_0_/_0.3)]"
      style={{ background: t.bg }}
    >
      <div className="relative z-10">
        <div className="flex flex-wrap items-center gap-1.5">
          <CuriosityBadge tag={entry.curiosityTag} />
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink/75">
            {t.short}
          </span>
        </div>

        <div className="mt-3 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="poster text-[27px] leading-[1.02] sm:text-[34px]">
              <PosterHeadline
                text={entry.headline}
                pick={entry.choiceLabel}
                names={participantNames}
              />
            </p>
            <p className="mt-1.5 text-sm font-semibold text-ink/80 [overflow-wrap:anywhere]">
              {entry.detail}
            </p>
          </div>
          {art && (
            <div className="shrink-0 pt-1">
              <ArtThumb src={art} size={92} tilt={7} />
            </div>
          )}
        </div>

        {showVotePrompt ? (
          <TiebreakerVoteControls entry={entry} onVote={onVote} />
        ) : (
          <div className="mt-3 space-y-2.5">
            {entry.entryType === 'tiebreaker' && entry.myChoice && (
              <div className="flex items-center justify-between gap-2">
                <Stamp color="#15120f" className="text-sm">
                  Locked: {entry.myChoice}
                </Stamp>
                <span className="font-mono text-[11px] font-bold text-ink/80">
                  {entry.totalVoted} voted
                </span>
              </div>
            )}
            {entry.sides.length > 0 && (
              <ConsensusBars
                sides={entry.sides}
                myChoice={entry.myChoice}
                compact
              />
            )}
            {entry.myChoice && <TriviaCatchBanner reveal={q.triviaReveal} />}
            {entry.participants.length > 0 && entry.sides.length === 0 && (
              <div className="flex items-center gap-2 pt-0.5">
                <AvatarStack people={entry.participants} size={28} max={4} />
              </div>
            )}
          </div>
        )}

        <CardActionBar
          entry={entry}
          reaction={reaction}
          onReact={onReact}
          onOpen={onOpen}
          onShare={onShare}
        />
      </div>
    </motion.li>
  );
}

/**
 * Full-focus vertical snap-scroll deck inspired by modern short-form feeds.
 * Tracks the active slide via IntersectionObserver to record impressions accurately.
 */
export function DiscoverStackDeck({
  entries,
  reactions,
  onVote,
  onReact,
  onOpen,
  onShare,
  onActiveSlideChange,
}: {
  entries: ReadonlyArray<FeedEntry>;
  reactions: Record<string, 'more' | 'less'>;
  onVote: (entry: FeedEntry, choice: string) => void;
  onReact: (entry: FeedEntry, type: 'more' | 'less') => void;
  onOpen: (entry: FeedEntry) => void;
  onShare: (entry: FeedEntry) => void;
  onActiveSlideChange?: (entry: FeedEntry, index: number) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    setActiveIdx(0);
    if (scrollerRef.current) scrollerRef.current.scrollTo({ top: 0 });
  }, [entries.length]);

  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const slides = Array.from(root.querySelectorAll<HTMLElement>('[data-slide-idx]'));
    if (slides.length === 0) return;

    const obs = new IntersectionObserver(
      (records) => {
        for (const rec of records) {
          if (!rec.isIntersecting || rec.intersectionRatio < 0.6) continue;
          const idx = Number((rec.target as HTMLElement).dataset.slideIdx);
          if (!Number.isFinite(idx) || !entries[idx]) continue;
          setActiveIdx(idx);
          onActiveSlideChange?.(entries[idx], idx);
        }
      },
      { root, threshold: [0.6] },
    );

    slides.forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, [entries, onActiveSlideChange]);

  const jump = (delta: number) => {
    const next = Math.max(0, Math.min(entries.length - 1, activeIdx + delta));
    const el = scrollerRef.current?.querySelector<HTMLElement>(
      `[data-slide-idx="${next}"]`,
    );
    if (el) {
      if (getRuntime().isTma) haptic('tap');
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="relative">
      <div
        ref={scrollerRef}
        aria-label="Did u know vertical card stack"
        className="no-scrollbar h-[calc(var(--app-vh)-17.2rem)] min-h-[340px] max-h-[540px] snap-y snap-mandatory overflow-y-auto overscroll-y-contain rounded-[30px]"
      >
        {entries.map((entry, idx) => {
          const t = tone(entry.category);
          const q = entry.question;
          const pickIdx = q.options.findIndex((o) => o === entry.choiceLabel);
          const opts = optionArt(q);
          const primaryArt =
            (pickIdx >= 0 ? opts[pickIdx] : null) ??
            coverArt(q) ??
            opts.find(Boolean) ??
            null;
          const showVotePrompt = entry.entryType === 'tiebreaker' && !entry.myChoice;

          return (
            <section
              key={entry.key}
              data-slide-idx={idx}
              className="relative flex h-full snap-start snap-always flex-col justify-between overflow-hidden rounded-[30px] p-4 text-ink sm:p-5"
              style={{ background: t.bg }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <CuriosityBadge tag={entry.curiosityTag} />
                  <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink/75">
                    {t.short}
                  </span>
                </div>
                <span className="tnum rounded-full bg-ink px-2.5 py-1 font-mono text-[11px] font-bold text-bone">
                  {idx + 1} / {entries.length}
                </span>
              </div>

              <div className="no-scrollbar min-h-0 w-full flex-1 overflow-y-auto overscroll-contain py-2">
                <div className="flex min-h-full flex-col justify-center">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="poster text-[32px] leading-[0.98] sm:text-[40px]">
                        <PosterHeadline
                          text={entry.headline}
                          pick={entry.choiceLabel}
                          names={entry.participants.map((p) => p.short)}
                        />
                      </h2>
                      <p className="mt-1.5 text-sm font-semibold text-ink/80 [overflow-wrap:anywhere]">
                        {entry.detail}
                      </p>
                    </div>
                    {primaryArt && (
                      <div className="shrink-0">
                        <ArtThumb src={primaryArt} size={96} tilt={8} eager={idx < 2} />
                      </div>
                    )}
                  </div>

                  {showVotePrompt ? (
                    <TiebreakerVoteControls entry={entry} onVote={onVote} />
                  ) : (
                    <div className="mt-3 space-y-2">
                      {entry.entryType === 'tiebreaker' && entry.myChoice && (
                        <Stamp color="#15120f" className="text-base">
                          Locked: {entry.myChoice}
                        </Stamp>
                      )}
                      <ConsensusBars
                        sides={entry.sides}
                        myChoice={entry.myChoice}
                      />
                      {entry.myChoice && <TriviaCatchBanner reveal={q.triviaReveal} />}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-ink/15 pt-2.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={reactions[entry.key] === 'more'}
                    aria-label="More like this"
                    onClick={() => onReact(entry, 'more')}
                    className={`grid h-11 w-11 place-items-center rounded-full ${
                      reactions[entry.key] === 'more'
                        ? 'bg-volt text-ink ring-2 ring-ink'
                        : 'bg-ink/85 text-bone'
                    }`}
                  >
                    <Icon icon={ThumbsUpIcon} size={18} stroke={2.1} />
                  </button>
                  <button
                    type="button"
                    aria-pressed={reactions[entry.key] === 'less'}
                    aria-label="Less like this"
                    onClick={() => onReact(entry, 'less')}
                    className="grid h-11 w-11 place-items-center rounded-full bg-ink/85 text-bone"
                  >
                    <Icon icon={ThumbsDownIcon} size={18} stroke={2.1} />
                  </button>
                  <button
                    type="button"
                    aria-label="Share card"
                    onClick={() => onShare(entry)}
                    className="grid h-11 w-11 place-items-center rounded-full bg-ink/85 text-bone"
                  >
                    <Icon icon={Share01Icon} size={18} stroke={2.1} />
                  </button>
                </div>

                <Link
                  to={entry.cardPath ?? `/play/${entry.questionId}`}
                  onClick={() => onOpen(entry)}
                  className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-xs font-bold uppercase tracking-wider text-bone"
                >
                  <span>{entry.entryType === 'tiebreaker' ? 'Play' : 'Poster'}</span>
                  <Icon icon={ArrowUpRight01Icon} size={15} stroke={2.3} />
                </Link>
              </div>
            </section>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 px-1">
        <button
          type="button"
          aria-label="Previous card"
          disabled={activeIdx === 0}
          onClick={() => jump(-1)}
          className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-ink-2 px-3.5 text-xs font-semibold text-bone transition-transform active:scale-95 disabled:opacity-35"
        >
          <Icon icon={ArrowUp01Icon} size={16} stroke={2.3} />
          <span>Prev</span>
        </button>

        <button
          type="button"
          aria-label="Next card"
          disabled={activeIdx === entries.length - 1}
          onClick={() => jump(1)}
          className="inline-flex h-11 items-center gap-1.5 rounded-full border border-line bg-ink-2 px-3.5 text-xs font-semibold text-bone transition-transform active:scale-95 disabled:opacity-35"
        >
          <span>Next</span>
          <Icon icon={ArrowDown01Icon} size={16} stroke={2.3} />
        </button>
      </div>
    </div>
  );
}
