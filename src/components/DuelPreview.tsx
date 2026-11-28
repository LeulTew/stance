import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import { capitalizePrompt, firstGrapheme } from '../lib/format';
import { centerArt, optionArt } from '../lib/art';
import { duelTheme, type Side } from '../theme/duels';
import { tone } from '../theme/palette';
import type { StanceQuestion } from '../types/stance';
import { Stamp, Sticker } from './kit';

export interface DuelPreviewProps {
  question: StanceQuestion;
  placeholderTitle?: string;
  placeholderOptions?: [string, string];
  myPick?: string | null;
  onPick?: (choice: string) => void;
  hint?: string;
  onArtSlotClick?: (slot: 'card' | number) => void;
  compact?: boolean;
}

function optionFontSize(label: string): string {
  const longestWord = Math.max(4, ...label.split(/\s+/).map((w) => w.length));
  const maxPx = label.length > 14 ? 26 : 34;
  const minPx = longestWord > 14 ? 15 : 18;
  const vw = longestWord > 14 ? 4.4 : 6.2;
  return `clamp(${minPx}px, ${vw}vw, ${maxPx}px)`;
}

function ArtThumb({
  src,
  photoClassName,
  stickerSize,
  tilt = 0,
  className = '',
}: {
  src: string;
  photoClassName: string;
  stickerSize: number;
  tilt?: number;
  className?: string;
}) {
  if (src.startsWith('data:')) {
    return (
      <img
        src={src}
        alt=""
        draggable={false}
        className={`${photoClassName} rounded-[14px] object-cover ring-2 ring-bone/85 ${className}`}
      />
    );
  }
  return <Sticker src={src} size={stickerSize} tilt={tilt} eager className={className} />;
}

function UrPickStamp({
  color,
  reduce,
  className = '',
}: {
  color: string;
  reduce: boolean | null;
  className?: string;
}) {
  return (
    <motion.span
      initial={reduce ? false : { scale: 1.45, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0.9, opacity: 0 }}
      transition={reduce ? { duration: 0 } : { type: 'spring', duration: 0.32, bounce: 0.25 }}
      className={`pointer-events-none inline-block ${className}`}
    >
      <Stamp className="border-2 px-2 pb-0.5 pt-0.5 text-xs" color={color}>
        Ur pick
      </Stamp>
    </motion.span>
  );
}

export function DuelPreview({
  question,
  placeholderTitle = 'Ur question shows up here',
  placeholderOptions = ['Side A', 'Side B'],
  myPick = null,
  onPick,
  hint,
  onArtSlotClick,
  compact = false,
}: DuelPreviewProps) {
  const reduce = useReducedMotion();
  const theme = duelTheme(question);
  const catTone = tone(question.category);
  const heroArt = centerArt(question);
  const optArts = optionArt(question);

  const trimmedTitle = question.question.trim();
  const isTitlePlaceholder = trimmedTitle.length === 0;
  const displayTitle = isTitlePlaceholder ? placeholderTitle : capitalizePrompt(trimmedTitle);
  const titleSize = compact
    ? displayTitle.length > 50
      ? 'text-[clamp(20px,5.5vw,28px)]'
      : 'text-[clamp(24px,6.8vw,34px)]'
    : displayTitle.length > 60
      ? 'text-[clamp(22px,6vw,32px)]'
      : displayTitle.length > 34
        ? 'text-[clamp(26px,7vw,38px)]'
        : 'text-[clamp(30px,8.2vw,44px)]';

  const isDuel = question.options.length === 2;
  const extraChoices = [
    ...(question.allowBoth ? ['Both'] : []),
    ...(question.allowNeither ? ['Neither'] : []),
  ];

  const renderTile = (rawOpt: string, i: number) => {
    const trimmedOpt = rawOpt.trim();
    const isPlaceholderOpt = trimmedOpt.length === 0;
    const displayLabel = isPlaceholderOpt
      ? (placeholderOptions[i] ?? `Side ${i + 1}`)
      : trimmedOpt;
    const side: Side = theme.sides[i] ?? { bg: '#f4eee4', fg: '#15120f' };
    const art = optArts[i] ?? null;
    const isPicked = !isPlaceholderOpt && myPick === trimmedOpt;
    const canPick = Boolean(onPick) && !isPlaceholderOpt;

    if (isDuel) {
      return (
        <div key={i} className="relative min-w-0">
          <button
            type="button"
            disabled={!canPick}
            aria-pressed={isPicked}
            onClick={() => canPick && onPick?.(trimmedOpt)}
            style={{ background: side.bg, color: side.fg }}
            className={`relative flex ${compact ? 'min-h-[108px] pb-2.5 pt-2' : 'min-h-[152px] pb-3.5 pt-3'} w-full min-w-0 flex-col items-center justify-between overflow-hidden rounded-[22px] px-2.5 transition-transform duration-150 ${
              canPick ? 'cursor-pointer active:scale-[0.97]' : 'cursor-default'
            } ${isPicked ? 'outline outline-[3px] outline-offset-[-3px] outline-current' : ''}`}
          >
            <span className={`grid ${compact ? 'min-h-[48px]' : 'min-h-[76px]'} w-full flex-1 place-items-center py-0.5`}>
              {art ? (
                <ArtThumb
                  src={art}
                  photoClassName={compact ? 'h-[50px] w-[50px]' : 'h-[68px] w-[68px]'}
                  stickerSize={compact ? 52 : 74}
                  tilt={i ? 5 : -5}
                />
              ) : (
                <span aria-hidden="true" className={`poster ${compact ? 'text-[36px]' : 'text-[52px]'} leading-none opacity-20`}>
                  {isPlaceholderOpt ? ('ABC'[i] ?? 'A') : firstGrapheme(displayLabel)}
                </span>
              )}
            </span>
            <span
              dir="auto"
              className={`poster w-full min-w-0 py-0.5 text-center [overflow-wrap:anywhere] ${
                isPlaceholderOpt ? 'opacity-55' : ''
              }`}
              style={{ fontSize: optionFontSize(displayLabel) }}
            >
              {displayLabel}
            </span>
          </button>

          <AnimatePresence>
            {isPicked && (
              <UrPickStamp color={side.fg} reduce={reduce} className="absolute right-2 top-2" />
            )}
          </AnimatePresence>

          {onArtSlotClick && (
            <button
              type="button"
              onClick={() => onArtSlotClick(i)}
              aria-label={`Change sticker for ${displayLabel}`}
              className="absolute left-0 top-0 flex min-h-11 min-w-11 items-start justify-start p-2 transition-transform active:scale-95"
            >
              <span className="rounded-full bg-ink/85 px-2 py-0.5 text-[11px] font-semibold text-bone ring-1 ring-bone/20">
                {art ? 'Art' : '+ Art'}
              </span>
            </button>
          )}
        </div>
      );
    }

    return (
      <div key={i} className="relative min-w-0">
        <button
          type="button"
          disabled={!canPick}
          aria-pressed={isPicked}
          onClick={() => canPick && onPick?.(trimmedOpt)}
          style={{ background: side.bg, color: side.fg }}
          className={`relative flex min-h-[62px] w-full min-w-0 items-center gap-3 overflow-hidden rounded-[18px] py-2 pl-3 ${
            onArtSlotClick ? 'pr-16' : 'pr-3'
          } text-left transition-transform duration-150 ${
            canPick ? 'cursor-pointer active:scale-[0.98]' : 'cursor-default'
          } ${isPicked ? 'outline outline-[3px] outline-offset-[-3px] outline-current' : ''}`}
        >
          <span className="grid h-11 w-11 shrink-0 place-items-center">
            {art ? (
              <ArtThumb src={art} photoClassName="h-11 w-11" stickerSize={42} tilt={-4} />
            ) : (
              <span aria-hidden="true" className="poster text-3xl leading-none opacity-25">
                {firstGrapheme(displayLabel)}
              </span>
            )}
          </span>
          <span
            dir="auto"
            className={`poster min-w-0 flex-1 py-0.5 text-[clamp(20px,5.5vw,28px)] [overflow-wrap:anywhere] ${
              isPlaceholderOpt ? 'opacity-55' : ''
            }`}
          >
            {displayLabel}
          </span>
          <AnimatePresence>
            {isPicked && <UrPickStamp color={side.fg} reduce={reduce} className="shrink-0" />}
          </AnimatePresence>
        </button>

        {onArtSlotClick && (
          <button
            type="button"
            onClick={() => onArtSlotClick(i)}
            aria-label={`Change sticker for ${displayLabel}`}
            className="absolute right-1 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-end pr-1.5 transition-transform active:scale-95"
          >
            <span className="rounded-full bg-ink/85 px-2 py-0.5 text-[11px] font-semibold text-bone ring-1 ring-bone/20">
              {art ? 'Art' : '+ Art'}
            </span>
          </button>
        )}
      </div>
    );
  };

  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-label="Live duel preview"
        className={`w-full overflow-hidden rounded-[28px] transition-colors duration-300 ${
          compact ? 'p-3' : 'p-4'
        }`}
        style={{
          backgroundColor: theme.bg,
          color: theme.fg,
          ['--bg' as string]: theme.bg,
          ['--fg' as string]: theme.fg,
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-current/12 px-2.5 py-1 text-xs font-semibold">
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-current/30"
              style={{ backgroundColor: catTone.bg }}
            />
            <span className="truncate">{catTone.short}</span>
          </span>
          <span className="shrink-0 rounded-full bg-current/12 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide">
            {question.heatLevel}
          </span>
        </div>

        <div className={`flex flex-col items-center text-center ${compact ? 'pb-2 pt-1.5' : 'pb-3.5 pt-3'}`}>
          {heroArt &&
            (onArtSlotClick ? (
              <button
                type="button"
                onClick={() => onArtSlotClick('card')}
                aria-label="Change card art"
                className="mb-1 inline-grid min-h-11 min-w-11 place-items-center rounded-2xl p-1 transition-transform active:scale-95"
              >
                <ArtThumb
                  src={heroArt}
                  photoClassName={compact ? 'h-[50px] w-[50px]' : 'h-[68px] w-[68px]'}
                  stickerSize={compact ? 50 : 72}
                  tilt={-6}
                />
              </button>
            ) : (
              <ArtThumb
                src={heroArt}
                photoClassName={compact ? 'h-[50px] w-[50px]' : 'h-[68px] w-[68px]'}
                stickerSize={compact ? 50 : 72}
                tilt={-6}
                className="mb-1.5"
              />
            ))}
          <h2
            dir="auto"
            className={`poster max-w-full py-0.5 [overflow-wrap:anywhere] ${titleSize} ${
              isTitlePlaceholder ? 'opacity-50' : ''
            }`}
          >
            {displayTitle}
          </h2>
          {theme.tag && (
            <p className="mt-1 font-mono text-[11px] uppercase tracking-wider opacity-75">
              {theme.tag}
            </p>
          )}
        </div>

        {isDuel ? (
          <div className="relative grid grid-cols-2 gap-2.5">
            {question.options.map((opt, i) => renderTile(opt, i))}
            <span
              aria-hidden="true"
              className={`poster pointer-events-none absolute left-1/2 top-[44%] grid -translate-x-1/2 -translate-y-1/2 -rotate-8 place-items-center rounded-full bg-ink pt-0.5 text-volt ring-4 ring-[var(--bg)] ${
                compact ? 'h-8 w-8 text-base' : 'h-10 w-10 text-lg'
              }`}
            >
              vs
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {question.options.map((opt, i) => renderTile(opt, i))}
          </div>
        )}

        {extraChoices.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
            {extraChoices.map((choice) => {
              const isPicked = myPick === choice;
              return (
                <button
                  key={choice}
                  type="button"
                  disabled={!onPick}
                  aria-pressed={isPicked}
                  onClick={() => onPick?.(choice)}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-current px-4 text-sm font-semibold transition-transform duration-150 ${
                    onPick ? 'cursor-pointer active:scale-95' : 'cursor-default'
                  } ${isPicked ? 'bg-[var(--fg)] text-[var(--bg)]' : ''}`}
                >
                  <span>{choice}</span>
                  <AnimatePresence>
                    {isPicked && (
                      <UrPickStamp
                        color={isPicked ? theme.bg : theme.fg}
                        reduce={reduce}
                      />
                    )}
                  </AnimatePresence>
                </button>
              );
            })}
          </div>
        )}

        {hint && (
          <p className="mt-2.5 text-center text-xs font-medium opacity-75">{hint}</p>
        )}
      </section>
    </MotionConfig>
  );
}
