import { ShuffleIcon } from '@hugeicons/core-free-icons';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AvatarStack, Empty, Icon, PageHead, Sticker } from '../components/kit';
import { CircleCardView } from '../components/CircleCardView';
import { optionArt } from '../lib/art';
import { getRuntime } from '../lib/runtime';
import { haptic } from '../lib/telegram';
import { useCircle } from '../lib/useCircle';
import { useAppStore } from '../store/useAppStore';
import { tone } from '../theme/palette';
import type { DiscoveryInsight } from '../types/stance';

const KINDS: Array<[DiscoveryInsight['kind'] | 'all', string]> = [
  ['all', 'All'],
  ['consensus', 'Group pick'],
  ['twins', 'Just u two'],
  ['lone_wolf', 'Lone wolf'],
  ['rejection', 'Nobody'],
];

function shuffle<T>(xs: T[], seed: number) {
  const a = [...xs];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function Headline({ text, pick }: { text: string; pick: string }) {
  const i = pick ? text.toLowerCase().indexOf(pick.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <span className="rounded-[6px] bg-ink px-1.5 text-bone [box-decoration-break:clone]">{text.slice(i, i + pick.length)}</span>
      {text.slice(i + pick.length)}
    </>
  );
}

export function DiscoverPage() {
  const { user, friends } = useAppStore();
  const { people: circlePeople, circle, insights, questionsById } = useCircle();
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('all');
  const [seed, setSeed] = useState(7);
  const me = circlePeople[0];
  const shown = useMemo(() => shuffle(insights.filter((i) => kind === 'all' || i.kind === kind), seed).slice(0, 24), [insights, kind, seed]);

  const people = new Map([
    [me.handle, { name: me.name, handle: me.handle, color: me.color, avatar: me.avatar }],
    ...friends.map((f) => [f.profile.handle, { name: f.profile.displayName, handle: f.profile.handle, color: f.profile.monogramColor, avatar: f.profile.avatar }] as const),
  ]);
  const byId = questionsById;
  const accepted = friends.filter((f) => f.status === 'accepted').length;

  return (
    <div>
      <PageHead
        title="Did u know"
        right={
          insights.length > 1 && (
            <button
              type="button"
              aria-label="Shuffle"
              onClick={() => {
                if (getRuntime().isTma) haptic('tap');
                setSeed((s) => s + 1);
              }}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink-2 transition-transform duration-150 active:scale-95"
            >
              <span
                className="inline-flex transition-transform duration-300 [transition-timing-function:var(--ease-out)]"
                style={{ transform: `rotate(${(seed - 7) * 180}deg)` }}
              >
                <Icon icon={ShuffleIcon} />
              </span>
            </button>
          )
        }
      />

      {circle.length > 0 && (
        <section className="mb-9" aria-labelledby="circle-h">
          <div className="mb-3 flex items-end justify-between">
            <h2 id="circle-h" className="poster text-[32px]">Ur circle</h2>
            <span className="text-sm text-dust">Tap one to send it</span>
          </div>
          <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2">
            {circle.map((c) => (
              <li key={c.id} className="w-[78%] max-w-[340px] shrink-0 snap-start">
                <Link to={`/card/${c.id}`} className="lift block rounded-[22px]" aria-label={`${c.eyebrow}: ${c.title}. Open to share`}>
                  <CircleCardView card={c} questionsById={questionsById} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {user && accepted > 0 && circle.length === 0 && (
        <p className="mb-8 rounded-[22px] bg-ink-2 p-4 text-dust">Circle cards show up once u and ur friends share a few answers. Play Quick 15 and nudge them to do the same.</p>
      )}

      {insights.length === 0 ? (
        <Empty
          art="/assets/obj/crystal-ball.png"
          title="Not enough picks yet"
          body={user ? 'Lock a few stances and add real friends. The overlaps show up here.' : 'Make an account and add friends. Ur circle shows up here.'}
          action={<Link to="/play/quick-15" className="btn btn-volt">Play Quick 15</Link>}
        />
      ) : (
        <>
          <div role="tablist" aria-label="Filter" className="no-scrollbar -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1">
            {KINDS.map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className="chip">
                {label}
              </button>
            ))}
          </div>

          <ul className="space-y-3">
            <AnimatePresence initial={false} mode="popLayout">
              {shown.map((ins) => {
                const q = byId.get(ins.questionId);
                const t = tone(ins.category);
                const art = q ? optionArt(q)[q.options.indexOf(ins.choiceLabel)] : null;
                const faces = ins.participantHandles.map((h) => people.get(h)).filter((p): p is NonNullable<typeof p> => Boolean(p));
                return (
                  <motion.li
                    key={ins.id}
                    layout
                    initial={{ opacity: 0, y: 18 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
                  >
                    <Link
                      to={`/card/insight-${ins.id}`}
                      className="lift relative flex min-h-[170px] flex-col justify-between overflow-hidden rounded-[28px] p-5 text-ink"
                      style={{ background: t.bg }}
                    >
                      <span className="text-sm font-semibold opacity-75">{KINDS.find(([k]) => k === ins.kind)?.[1]}</span>
                      <p className="poster relative z-10 mt-2 pr-24 text-[34px] [overflow-wrap:anywhere]">
                        <Headline text={ins.headline} pick={ins.choiceLabel} />
                      </p>
                      <span className="relative z-10 mt-4 flex items-center gap-2">
                        <AvatarStack people={faces} size={30} />
                      </span>
                      {art && (
                        <span className="absolute -right-3 bottom-2">
                          <Sticker src={art} size={118} tilt={9} />
                        </span>
                      )}
                    </Link>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        </>
      )}
    </div>
  );
}
