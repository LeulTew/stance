import type { CSSProperties, ReactNode } from 'react';
import { optionArt } from '../lib/art';
import { renderAvatarDataUri } from '../lib/avatar';
import type { CircleCard, Person } from '../lib/circleCards';
import { capitalizePrompt, getInitials } from '../lib/format';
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

function Face({ p, size }: { p: Person; size: number }) {
  const uri = p.avatar ? renderAvatarDataUri(p.avatar, p.color, 112) : null;
  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center overflow-hidden rounded-full font-display font-extrabold uppercase"
      style={{ width: `${size}cqw`, height: `${size}cqw`, background: p.color, color: INK, fontSize: `${size * 0.42}cqw`, boxShadow: `0 0 0 ${Math.max(size * 0.06, 0.4)}cqw ${INK}` }}
    >
      {uri ? <img src={uri} alt="" draggable={false} className="h-full w-full object-cover" /> : getInitials(p.name, p.handle)}
    </span>
  );
}

function Frame({ card, children }: { card: CircleCard; children: ReactNode }) {
  const { bg, fg } = cardColors(card);
  const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <div className="@container w-full">
      <article
        className="relative flex aspect-[4/5] w-full flex-col overflow-hidden"
        style={{ background: bg, color: fg, borderRadius: '6cqw', padding: '6.5cqw' }}
        aria-label={`${card.eyebrow}. ${card.title}`}
      >
        <header className="flex items-center justify-between font-mono font-semibold uppercase" style={{ ...cq(2.9), letterSpacing: '0.06em' }}>
          <span className="truncate opacity-75">{card.eyebrow}</span>
          <span className="shrink-0 opacity-75">Stance</span>
        </header>
        <h2 className="poster mt-[3cqw] [overflow-wrap:anywhere]" style={{ ...cq(card.title.length > 48 ? 7.6 : 9.6), lineHeight: 0.92 }}>
          {card.title}
        </h2>
        <div className="mt-[4cqw] flex min-h-0 flex-1 flex-col">{children}</div>
        <footer className="mt-[3cqw] flex items-center justify-between font-mono opacity-70" style={cq(2.6)}>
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

export function CircleCardView({
  card,
  questionsById,
  onMore,
}: {
  card: CircleCard;
  questionsById: Map<string, StanceQuestion>;
  onMore?: () => void;
}) {
  if (card.kind === 'ranking') {
    const rows = card.rows.slice(0, RANKING_PREVIEW_MAX);
    const hidden = card.rows.length - rows.length;
    return (
      <Frame card={card}>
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
    const n = card.people.length;
    const cell = Math.min(13, 76 / (n + 1));
    return (
      <Frame card={card}>
        <div className="flex flex-1 items-center justify-center">
          <table className="border-separate" style={{ borderSpacing: '1.2cqw' }}>
            <thead>
              <tr>
                <th aria-hidden="true" />
                {card.people.map((p) => (
                  <th key={p.id} scope="col" style={{ width: `${cell}cqw` }}>
                    <span className="sr-only">{p.name}</span>
                    <Face p={p} size={cell * 0.78} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {card.people.map((row, i) => (
                <tr key={row.id}>
                  <th scope="row" className="font-semibold">
                    <span className="sr-only">{row.name}</span>
                    <Face p={row} size={cell * 0.78} />
                  </th>
                  {card.cells[i].map((c, j) => (
                    <td
                      key={card.people[j].id}
                      className="poster tnum text-center"
                      style={{ width: `${cell}cqw`, height: `${cell}cqw`, borderRadius: '2.4cqw', background: c ? heat(c.pct) : 'rgb(244 238 228 / 0.06)', color: c ? INK : 'rgb(244 238 228 / 0.35)', ...cq(cell * 0.42) }}
                    >
                      {i === j ? '' : c ? c.pct : <span aria-label="Not enough shared answers">·</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="flex items-center font-mono font-semibold" style={{ ...cq(2.6), gap: '4cqw' }}>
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
      </Frame>
    );
  }

  if (card.kind === 'duo') {
    const { agree, clash } = duoExamples(card, questionsById);
    return (
      <Frame card={card}>
        <div className="flex items-center" style={{ gap: '3cqw' }}>
          <Face p={card.a} size={15} />
          <span className="poster" style={cq(6)}>vs</span>
          <Face p={card.b} size={15} />
          <span className="poster tnum ml-auto" style={{ ...cq(24), lineHeight: 0.8 }}>{card.pct}%</span>
        </div>
        <p className="mt-[3cqw] flex" style={{ gap: '2cqw' }}>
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
        <ul className="mt-auto flex min-h-0 flex-col overflow-hidden" style={{ gap: '2cqw' }}>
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
    <Frame card={card}>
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
