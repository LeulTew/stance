import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { optionArt } from '../lib/art';
import { renderAvatarDataUri } from '../lib/avatar';
import type { CircleCard, Person } from '../lib/circleCards';
import { capitalizePrompt, getInitials } from '../lib/format';
import { getRuntime } from '../lib/runtime';
import { haptic } from '../lib/telegram';
import { tone } from '../theme/palette';
import type { StanceQuestion } from '../types/stance';
import { Sticker } from './kit';

const INK = '#15120f';
const BONE = '#f4eee4';
const VOLT = '#d6f84a';
const HOT = '#ff5a47';

/** Colors shared by the on-screen card and the exported image. */
export function cardColors(card: CircleCard): { bg: string; fg: string } {
  if (card.kind === 'ranking') return { bg: VOLT, fg: INK };
  if (card.kind === 'matrix') return { bg: '#1f1b17', fg: BONE };
  if (card.kind === 'duo') return card.id === 'duo-rivals' ? { bg: HOT, fg: INK } : { bg: VOLT, fg: INK };
  return { bg: tone(card.question.category).bg, fg: INK };
}

/** Faces shown per side before "+N". Shared with the exported image. */
export const FACE_MAX = 6;

/**
 * How many faces fit on one side row, from the row's layout in card units (1 unit = 1% of card
 * width). The screen card and the exported image both use this, so they always show the same.
 */
export function faceLimit(big: boolean, hasArt: boolean) {
  const inner = 100 - 2 * 6.5 - 2 * 3 - 12; // card padding, row padding, count column
  const art = hasArt ? (big ? 15 : 11) + 3 : 0;
  const step = (big ? 7.4 : 6.4) + 1.4;
  return Math.max(1, Math.min(FACE_MAX, Math.floor((inner - art + 1.4) / step)));
}

export function heat(pct: number) {
  return pct >= 70 ? VOLT : pct >= 50 ? '#f4eee4' : pct >= 35 ? '#ffb494' : HOT;
}

const cq = (n: number): CSSProperties => ({ fontSize: `${n}cqw` });

function Face({
  p,
  size,
  active,
  dimmed,
}: {
  p: Person;
  size: number;
  active?: boolean;
  dimmed?: boolean;
}) {
  const uri = p.avatar ? renderAvatarDataUri(p.avatar, p.color, 112) : null;
  const ring = active
    ? `0 0 0 ${Math.max(size * 0.08, 0.55)}cqw ${VOLT}, 0 0 0 ${Math.max(size * 0.14, 1)}cqw ${INK}`
    : `0 0 0 ${Math.max(size * 0.06, 0.4)}cqw ${INK}`;
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-display font-extrabold uppercase transition-[transform,opacity,box-shadow] duration-150 ease-out"
      style={{
        width: `${size}cqw`,
        height: `${size}cqw`,
        background: p.color,
        color: INK,
        fontSize: `${size * 0.42}cqw`,
        boxShadow: ring,
        transform: active ? 'scale(1.12)' : 'scale(1)',
        opacity: dimmed ? 0.45 : 1,
      }}
    >
      {uri ? <img src={uri} alt="" draggable={false} className="h-full w-full object-cover" /> : getInitials(p.name, p.handle)}
    </span>
  );
}

function Frame({
  card,
  layout = 'card',
  children,
}: {
  card: CircleCard;
  layout?: 'card' | 'page';
  children: ReactNode;
}) {
  const { bg, fg } = cardColors(card);
  const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const isPage = layout === 'page';
  return (
    <div className="@container w-full">
      <article
        className={`relative flex w-full flex-col ${isPage ? '' : 'aspect-[4/5] overflow-hidden'}`}
        style={{
          background: bg,
          color: fg,
          borderRadius: '6cqw',
          padding: '6.5cqw',
          minHeight: isPage ? '115cqw' : undefined,
        }}
        aria-label={`${card.eyebrow}. ${card.title}`}
      >
        <header className="flex shrink-0 items-center justify-between font-mono font-semibold uppercase" style={{ ...cq(2.9), letterSpacing: '0.06em' }}>
          <span className="truncate opacity-75">{card.eyebrow}</span>
          <span className="shrink-0 opacity-75">Stance</span>
        </header>
        <h2 className="poster mt-[3cqw] shrink-0 [overflow-wrap:anywhere]" style={{ ...cq(card.title.length > 48 ? 7.6 : 9.6), lineHeight: 0.92 }}>
          {card.title}
        </h2>
        <div
          className={`mt-[4cqw] flex flex-1 flex-col ${
            isPage ? '' : 'no-scrollbar min-h-0 overflow-y-auto overscroll-contain'
          }`}
        >
          {children}
        </div>
        <footer className="mt-[3cqw] flex shrink-0 items-center justify-between font-mono opacity-70" style={cq(2.6)}>
          <span>where-u-stand.vercel.app</span>
          <span className="tnum">{date}</span>
        </footer>
      </article>
    </div>
  );
}

/** The few questions a duo card lists: mostly agreements for friends, mostly clashes for rivals. */
export function duoExamples(card: Extract<CircleCard, { kind: 'duo' }>, questionsById: Map<string, StanceQuestion>) {
  const get = (ids: string[], n: number) => ids.slice(0, n).map((id) => questionsById.get(id)).filter((q): q is StanceQuestion => Boolean(q));
  const rivals = card.pct < 50;
  let agree = get(card.agreeOn, rivals ? 1 : 2);
  const clash = get(card.clashOn, 3 - agree.length);
  // Fill up to three rows with agreements when there are few clashes.
  if (clash.length < 3 - agree.length) agree = get(card.agreeOn, 3 - clash.length);
  return { agree, clash };
}

/** Ranked friends shown on the fixed 4:5 share card before opening the full list. */
export const RANKING_PREVIEW_MAX = 6;

function MatrixCard({
  card,
  interactive,
  layout = 'card',
}: {
  card: Extract<CircleCard, { kind: 'matrix' }>;
  interactive: boolean;
  layout?: 'card' | 'page';
}) {
  const reduce = useReducedMotion();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const peopleKey = card.people.map((p) => p.id).join(',');

  useEffect(() => {
    setSelectedId(null);
  }, [card.id, peopleKey]);

  const n = card.people.length;
  const cell = Math.min(12, 67 / (n + 1));
  const selected = interactive && selectedId ? card.people.find((p) => p.id === selectedId) ?? null : null;

  const toggle = (personId: string) => {
    if (!interactive) return;
    if (getRuntime().isTma) haptic('tap');
    setSelectedId((cur) => (cur === personId ? null : personId));
  };

  const renderFaceHeader = (p: Person, axis: 'col' | 'row') => {
    const active = selected?.id === p.id;
    const dimmed = Boolean(selected && !active);
    const face = <Face p={p} size={cell * 0.78} active={active} dimmed={dimmed} />;
    if (!interactive) {
      return (
        <>
          <span className="sr-only">{p.name}</span>
          {face}
        </>
      );
    }
    return (
      <button
        type="button"
        onClick={() => toggle(p.id)}
        aria-pressed={active}
        aria-label={`${p.name} (${axis === 'col' ? 'column' : 'row'})`}
        className="inline-flex cursor-pointer items-center justify-center rounded-full p-0 transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-volt"
      >
        {face}
      </button>
    );
  };

  return (
    <Frame card={card} layout={layout}>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <table className="border-separate" style={{ borderSpacing: '1cqw' }}>
          <thead>
            <tr>
              <th aria-hidden="true" />
              {card.people.map((p) => (
                <th key={p.id} scope="col" style={{ width: `${cell}cqw` }}>
                  {renderFaceHeader(p, 'col')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {card.people.map((row, i) => (
              <tr key={row.id}>
                <th scope="row" className="font-semibold">
                  {renderFaceHeader(row, 'row')}
                </th>
                {card.cells[i].map((c, j) => {
                  const colPerson = card.people[j];
                  const onAxis = selected ? row.id === selected.id || colPerson.id === selected.id : false;
                  const selfSelected = selected && i === j && row.id === selected.id;
                  const bg = selfSelected
                    ? 'rgb(214 248 74 / 0.16)'
                    : c
                      ? heat(c.pct)
                      : 'rgb(244 238 228 / 0.06)';
                  return (
                    <td
                      key={colPerson.id}
                      className="poster tnum text-center transition-opacity duration-150 ease-out"
                      style={{
                        width: `${cell}cqw`,
                        height: `${cell}cqw`,
                        borderRadius: '2.4cqw',
                        background: bg,
                        color: c ? INK : 'rgb(244 238 228 / 0.35)',
                        opacity: selected && !onAxis ? 0.38 : 1,
                        ...cq(cell * 0.42),
                      }}
                    >
                      {i === j ? '' : c ? c.pct : <span aria-label="Not enough shared answers">·</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-[1.5cqw] flex shrink-0 items-center justify-between gap-[2cqw]" style={{ minHeight: '6.8cqw' }}>
        <p className="flex shrink-0 items-center font-mono font-semibold" style={{ ...cq(2.6), gap: '3.2cqw' }}>
          <span className="sr-only">Cells show the % of shared questions picked the same way.</span>
          <span className="inline-flex items-center" style={{ gap: '1.4cqw' }} aria-hidden="true">
            <span style={{ width: '3cqw', height: '3cqw', borderRadius: '0.8cqw', background: VOLT }} />
            SAME
          </span>
          <span className="inline-flex items-center" style={{ gap: '1.4cqw' }} aria-hidden="true">
            <span style={{ width: '3cqw', height: '3cqw', borderRadius: '0.8cqw', background: HOT }} />
            CLASH
          </span>
        </p>

        {interactive && (
          <div className="flex min-w-0 flex-1 items-center justify-end" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              {selected ? (
                <motion.button
                  key={selected.id}
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label={`Showing ${selected.name}. Tap to clear`}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -3, scale: 0.96 }}
                  transition={{ duration: reduce ? 0 : 0.16, ease: [0.23, 1, 0.32, 1] }}
                  className="inline-flex max-w-full cursor-pointer items-center rounded-full font-semibold transition-transform active:scale-95"
                  style={{
                    background: BONE,
                    color: INK,
                    padding: '1cqw 3.4cqw 1cqw 1.4cqw',
                    gap: '1.6cqw',
                    ...cq(3),
                  }}
                >
                  <Face p={selected} size={4.4} />
                  <span className="truncate leading-snug">{selected.name}</span>
                </motion.button>
              ) : (
                <motion.span
                  key="hint"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.58 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reduce ? 0 : 0.14 }}
                  className="truncate font-mono font-medium"
                  style={cq(2.4)}
                >
                  Tap a face
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </Frame>
  );
}

export function CircleCardView({
  card,
  questionsById,
  onMore,
  interactive = false,
  layout = 'card',
}: {
  card: CircleCard;
  questionsById: Map<string, StanceQuestion>;
  onMore?: () => void;
  interactive?: boolean;
  layout?: 'card' | 'page';
}) {
  if (card.kind === 'ranking') {
    const rows = card.rows.slice(0, RANKING_PREVIEW_MAX);
    const hidden = card.rows.length - rows.length;
    return (
      <Frame card={card} layout={layout}>
        <ol className="flex flex-1 flex-col justify-center" style={{ gap: '2.2cqw' }}>
          {rows.map((r, i) => (
            <li key={r.person.id} className="flex items-center" style={{ gap: '2.6cqw' }}>
              <span className="poster tnum w-[6cqw] text-center" style={cq(6)}>{i + 1}</span>
              <Face p={r.person} size={9} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold" style={cq(4.2)}>{r.person.name}</span>
                <span className="mt-[1cqw] block overflow-hidden rounded-full" style={{ height: '1.8cqw', background: 'rgb(21 18 15 / 0.16)' }}>
                  <span className="block h-full rounded-full" style={{ width: `${Math.max(r.pct, 3)}%`, background: INK }} />
                </span>
              </span>
              <span className="poster tnum text-right" style={{ ...cq(8), minWidth: '17cqw' }}>{r.pct}%</span>
            </li>
          ))}
        </ol>
        {hidden > 0 &&
          (onMore ? (
            <button
              type="button"
              onClick={onMore}
              className="mt-[1.5cqw] inline-flex w-fit items-center gap-[1.8cqw] rounded-full font-semibold transition-transform active:scale-95"
              style={{ ...cq(3), background: INK, color: VOLT, padding: '1.2cqw 3.2cqw' }}
            >
              <span>+{hidden} more</span>
              <span className="opacity-80">See all {card.rows.length}</span>
            </button>
          ) : (
            <p className="font-semibold opacity-75" style={cq(3)}>
              +{hidden} more in ur circle (tap for all {card.rows.length})
            </p>
          ))}
      </Frame>
    );
  }

  if (card.kind === 'matrix') {
    return <MatrixCard card={card} interactive={interactive} layout={layout} />;
  }

  if (card.kind === 'duo') {
    const { agree, clash } = duoExamples(card, questionsById);
    return (
      <Frame card={card} layout={layout}>
        <div className="flex shrink-0 items-center" style={{ gap: '3cqw' }}>
          <Face p={card.a} size={15} />
          <span className="poster" style={cq(6)}>vs</span>
          <Face p={card.b} size={15} />
          <span className="poster tnum ml-auto" style={{ ...cq(24), lineHeight: 0.8 }}>{card.pct}%</span>
        </div>
        <p className="mt-[3cqw] flex shrink-0" style={{ gap: '2cqw' }}>
          {[
            { n: card.agreeOn.length, label: 'SAME', color: VOLT },
            { n: card.clashOn.length, label: 'CLASH', color: HOT },
          ].map((s) => (
            <span key={s.label} className="tnum inline-flex items-center rounded-full" style={{ background: INK, color: s.color, height: '6.5cqw', padding: '0 3cqw', gap: '1.5cqw' }}>
              <span className="poster" style={cq(5)}>{s.n}</span>
              <span className="font-mono font-semibold" style={cq(2.6)}>{s.label}</span>
            </span>
          ))}
        </p>
        <ul className="mt-auto flex flex-col pt-[3cqw]" style={{ gap: '2cqw' }}>
          {[...agree.map((q) => ({ q, same: true })), ...clash.map((q) => ({ q, same: false }))].map(({ q, same }) => (
            <li key={q.id} className="rounded-[3cqw]" style={{ background: 'rgb(21 18 15 / 0.12)', padding: '2.4cqw 3cqw' }}>
              <p className="truncate font-semibold" style={cq(3.2)}>{capitalizePrompt(q.question)}</p>
              <p className="flex min-w-0 font-medium" style={{ ...cq(3), gap: '1.5cqw', marginTop: '1cqw' }}>
                {(same
                  ? [`Both: ${card.a.stances[q.id]}`]
                  : [`${card.a.short}: ${card.a.stances[q.id]}`, `${card.b.short}: ${card.b.stances[q.id]}`]
                ).map((t) => (
                  <span key={t} className="min-w-0 truncate rounded-full" style={{ background: 'rgb(21 18 15 / 0.14)', padding: '0.4cqw 2cqw', maxWidth: same ? '100%' : '50%' }}>
                    {t}
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      </Frame>
    );
  }

  const q = card.question;
  const arts = optionArt(q);
  const big = card.sides.length <= 2;
  const limit = (art: string | null | undefined) => faceLimit(big, Boolean(art));
  return (
    <Frame card={card} layout={layout}>
      {card.title !== capitalizePrompt(q.question) && <p className="font-semibold opacity-80 [overflow-wrap:anywhere]" style={cq(3.6)}>{capitalizePrompt(q.question)}</p>}
      <ul className="my-auto flex flex-col" style={{ gap: '2.4cqw' }}>
        {card.sides.map((s) => {
          const art = arts[q.options.indexOf(s.choice)];
          const pct = Math.round((s.people.length / card.total) * 100);
          return (
            <li key={s.choice} className="relative overflow-hidden rounded-[4cqw]" style={{ background: 'rgb(21 18 15 / 0.12)', padding: card.sides.length > 2 ? '3cqw' : '4.5cqw 4cqw' }}>
              <span className="absolute inset-y-0 left-0" style={{ width: `${pct}%`, background: 'rgb(21 18 15 / 0.14)' }} aria-hidden="true" />
              <div className="relative flex items-center" style={{ gap: '3cqw' }}>
                {art && (
                  <span className="shrink-0" style={{ width: big ? '15cqw' : '11cqw', height: big ? '15cqw' : '11cqw' }}>
                    <Sticker src={art} size={80} fluid eager />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="poster block truncate" style={{ ...cq(big ? 8 : 6.4), lineHeight: 1 }}>{s.choice}</span>
                  <span className="mt-[1.2cqw] flex flex-wrap items-center" style={{ gap: '1cqw' }}>
                    {(s.people.length > limit(art) ? s.people.slice(0, limit(art) - 1) : s.people).map((p) => (
                      <Face key={p.id} p={p} size={big ? 7.4 : 6.4} />
                    ))}
                    {s.people.length > limit(art) && <span className="font-mono font-semibold" style={cq(2.8)} aria-hidden="true">+{s.people.length - limit(art) + 1}</span>}
                    <span className="sr-only">{s.people.map((p) => (p.isMe ? 'u' : p.name)).join(', ')}</span>
                  </span>
                </span>
                <span className="poster tnum shrink-0" style={cq(big ? 12 : 9)}>{s.people.length}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </Frame>
  );
}
