import { ShuffleIcon } from '@hugeicons/core-free-icons';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AvatarStack, Empty, Icon, PageHead, Sticker } from '../components/kit';
import { optionArt } from '../lib/art';
import { computeDiscoveryInsights } from '../lib/insights';
import { useAppStore } from '../store/useAppStore';
import { tone } from '../theme/palette';
import type { DiscoveryInsight, UserProfile } from '../types/stance';

const KINDS: Array<[DiscoveryInsight['kind'] | 'all', string]> = [
  ['all', 'All'],
  ['consensus', 'Group pick'],
  ['twins', 'Just u two'],
  ['lone_wolf', 'Lone wolf'],
  ['rejection', 'Nobody'],
];

const GUEST: UserProfile = { id: 'guest', handle: 'u', displayName: 'U', monogramColor: '#D6F84A', createdAt: '' };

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
  const { user, stances, friends, allQuestions } = useAppStore();
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('all');
  const [seed, setSeed] = useState(7);

  const me = user ?? GUEST;
  const insights = useMemo(
    () => computeDiscoveryInsights({ user: me, myStances: stances, friends, questions: allQuestions }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me.handle, stances, friends, allQuestions]
  );
  const shown = useMemo(() => shuffle(insights.filter((i) => kind === 'all' || i.kind === kind), seed).slice(0, 24), [insights, kind, seed]);

  const people = new Map([
    [me.handle, { name: me.displayName, handle: me.handle, color: me.monogramColor }],
    ...friends.map((f) => [f.profile.handle, { name: f.profile.displayName, handle: f.profile.handle, color: f.profile.monogramColor }] as const),
  ]);
  const byId = new Map(allQuestions.map((q) => [q.id, q]));

  return (
    <div>
      <PageHead
        title="Did u know"
        right={
          insights.length > 1 && (
            <button type="button" aria-label="Shuffle" onClick={() => setSeed((s) => s + 1)} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink-2 active:rotate-180 active:scale-95 [transition:transform_300ms_var(--ease-out)]">
              <Icon icon={ShuffleIcon} />
            </button>
          )
        }
      />

      {insights.length === 0 ? (
        <Empty
          art="/assets/obj/crystal-ball.png"
          title="Not enough picks yet"
          body="Lock a few stances and add friends. The overlaps show up here."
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
              {shown.map((ins, i) => {
                const q = byId.get(ins.questionId);
                const t = tone(ins.category);
                const art = q ? optionArt(q)[q.options.indexOf(ins.choiceLabel)] : null;
                const faces = ins.participantHandles.map((h) => people.get(h)).filter((p): p is NonNullable<typeof p> => Boolean(p));
                return (
                  <motion.li
                    key={ins.id}
                    layout
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ type: 'spring', duration: 0.45, bounce: 0, delay: Math.min(i, 6) * 0.04 }}
                  >
                    <Link
                      to={`/play/${ins.questionId}`}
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
