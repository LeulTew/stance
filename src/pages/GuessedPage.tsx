import { ArrowDown01Icon } from '@hugeicons/core-free-icons';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Empty, Icon, PageHead } from '../components/kit';
import { capitalizePrompt } from '../lib/format';
import { useGuessesAboutMe, useMarkGuessesSeen } from '../lib/guessRemote';
import { useAppStore } from '../store/useAppStore';

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** Inbox of rounds where friends tried to guess ur picks. */
export function GuessedPage() {
  const { authState, allQuestions } = useAppStore();
  const signedIn = authState === 'signedIn';
  const results = useGuessesAboutMe(signedIn);
  const markSeen = useMarkGuessesSeen();
  const [open, setOpen] = useState<string | null>(null);
  const byId = useMemo(() => new Map(allQuestions.map((q) => [q.id, q])), [allQuestions]);

  const unseen = useMemo(() => (results ?? []).filter((r) => !r.seen).map((r) => String(r.id)), [results]);
  useEffect(() => {
    if (!markSeen || unseen.length === 0) return;
    const t = window.setTimeout(() => void markSeen(unseen).catch(() => {}), 800);
    return () => window.clearTimeout(t);
  }, [markSeen, unseen]);

  const stats = useMemo(() => {
    const list = results ?? [];
    if (list.length === 0) return null;
    const best = list.reduce(
      (acc, r) => (r.total > 0 && r.score / r.total > acc.ratio ? { label: `${r.score}/${r.total}`, ratio: r.score / r.total } : acc),
      { label: `${list[0]!.score}/${list[0]!.total}`, ratio: -1 }
    );
    return { totalRounds: list.length, bestLabel: best.label, unseenCount: unseen.length };
  }, [results, unseen.length]);

  if (!signedIn) {
    return (
      <div className="pt-1">
        <PageHead title="Who guessed u" back="/friends" />
        <Empty
          art="/assets/obj/crystal-ball.png"
          title="Sign in to see this"
          body="When friends guess ur picks, their scores land here."
          action={<Link to="/auth" className="btn btn-volt">Make an account</Link>}
        />
      </div>
    );
  }

  return (
    <div className="pt-1">
      <PageHead title="Who guessed u" back="/friends" />
      {results === undefined ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-[74px] rounded-[24px] bg-ink-2 opacity-60" />
          <div className="h-[88px] rounded-[24px] bg-ink-2 opacity-40" />
          <div className="h-[88px] rounded-[24px] bg-ink-2 opacity-25" />
        </div>
      ) : results.length === 0 ? (
        <Empty
          art="/assets/obj/crystal-ball.png"
          title="No guesses yet"
          body="When a friend plays Guess ur picks, u see how well they know u here."
          action={<Link to="/friends" className="btn btn-volt">Go to friends</Link>}
        />
      ) : (
        <>
          {stats && (
            <div className="mb-4 grid grid-cols-3 gap-2 rounded-[24px] border border-line bg-ink-2 p-2.5">
              <div className="rounded-[14px] bg-ink px-3 py-2.5">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-dust">Rounds</span>
                <span className="poster tnum mt-0.5 block text-2xl leading-none text-bone">{stats.totalRounds}</span>
              </div>
              <div className="rounded-[14px] bg-ink px-3 py-2.5">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-dust">Top score</span>
                <span className="poster tnum mt-0.5 block text-2xl leading-none text-volt">{stats.bestLabel}</span>
              </div>
              <div className="rounded-[14px] bg-ink px-3 py-2.5">
                <span className="block font-mono text-[10px] uppercase tracking-wider text-dust">Unread</span>
                <span className="poster tnum mt-0.5 block text-2xl leading-none text-bone">{stats.unseenCount}</span>
              </div>
            </div>
          )}

          <ul className="space-y-3">
            {results.map((r) => {
              const id = String(r.id);
              const first = r.guesser.displayName.split(' ')[0];
              const isOpen = open === id;
              const pct = r.total ? Math.round((r.score / r.total) * 100) : 0;
              return (
                <li key={id} className="overflow-hidden rounded-[24px] border border-line bg-ink-2">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpen(isOpen ? null : id)}
                    className="flex min-h-[80px] w-full items-center gap-3 px-3.5 py-3 text-left transition-transform duration-150 active:scale-[0.99]"
                  >
                    <Avatar name={r.guesser.displayName} handle={r.guesser.handle} color={r.guesser.color} avatar={r.guesser.avatar} size={48} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate font-semibold text-bone">{first} guessed u</span>
                        {!r.seen && (
                          <span className="shrink-0 rounded-full bg-volt px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink">
                            New
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-xs text-dust">
                        {ago(r.createdAt)} · {pct}% match
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="poster tnum rounded-[14px] bg-ink px-2.5 py-1.5 text-2xl leading-none text-volt">
                        {r.score}/{r.total}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`grid h-8 w-8 place-items-center rounded-full bg-ink text-dust transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-bone' : ''
                        }`}
                      >
                        <Icon icon={ArrowDown01Icon} size={16} />
                      </span>
                    </span>
                  </button>

                  {isOpen && (
                    <div className="space-y-2 border-t border-line/70 px-3 pb-3 pt-2.5">
                      {r.picks.map((p) => {
                        const q = byId.get(p.questionId);
                        const right = p.guess === p.actual;
                        return (
                          <div key={p.questionId} className="rounded-[12px] bg-ink px-3 py-2.5">
                            <p className="text-xs font-semibold text-dust">{q ? capitalizePrompt(q.question) : 'A question'}</p>
                            <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
                              <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold text-ink ${right ? 'bg-volt' : 'bg-hot'}`}>
                                {right ? 'RIGHT' : 'WRONG'}
                              </span>
                              <span>
                                {first} said <b>{p.guess}</b>
                                {!right && (
                                  <>
                                    , u picked <b>{p.actual}</b>
                                  </>
                                )}
                              </span>
                            </p>
                          </div>
                        );
                      })}
                      <Link to={`/guess/${r.guesser.handle}`} className="btn btn-volt mt-1 w-full">
                        Guess {first} back
                      </Link>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
