import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Empty, PageHead } from '../components/kit';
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

  if (!signedIn) {
    return (
      <Empty
        art="/assets/obj/crystal-ball.png"
        title="Sign in to see this"
        body="When friends guess ur picks, their scores land here."
        action={<Link to="/auth" className="btn btn-volt">Make an account</Link>}
      />
    );
  }

  return (
    <div>
      <PageHead title="Who guessed u" back="/friends" />
      {results === undefined ? (
        <div className="min-h-[40svh]" aria-busy="true" />
      ) : results.length === 0 ? (
        <Empty
          art="/assets/obj/crystal-ball.png"
          title="No guesses yet"
          body="When a friend plays Guess ur picks, u see how well they know u here."
          action={<Link to="/friends" className="btn btn-volt">Go to friends</Link>}
        />
      ) : (
        <ul className="space-y-2.5">
          {results.map((r) => {
            const id = String(r.id);
            const first = r.guesser.displayName.split(' ')[0];
            const isOpen = open === id;
            return (
              <li key={id} className="overflow-hidden rounded-[22px] bg-ink-2">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : id)}
                  className="flex min-h-[76px] w-full items-center gap-3 px-3 py-3 text-left active:scale-[0.99]"
                >
                  <Avatar name={r.guesser.displayName} handle={r.guesser.handle} color={r.guesser.color} avatar={r.guesser.avatar} size={48} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">
                      {first} guessed u {!r.seen && <span className="ml-2 font-mono text-[11px] uppercase tracking-wider text-volt">New</span>}
                    </span>
                    <span className="block text-sm text-dust">{ago(r.createdAt)}</span>
                  </span>
                  <span className="poster tnum shrink-0 text-4xl text-volt">
                    {r.score}/{r.total}
                  </span>
                </button>
                {isOpen && (
                  <div className="space-y-2 px-3 pb-3">
                    {r.picks.map((p) => {
                      const q = byId.get(p.questionId);
                      const right = p.guess === p.actual;
                      return (
                        <div key={p.questionId} className="rounded-[16px] bg-ink px-3 py-2.5">
                          <p className="text-xs font-semibold text-dust">{q ? capitalizePrompt(q.question) : 'A question'}</p>
                          <p className="mt-1 text-sm">
                            <span className={`mr-2 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold text-ink ${right ? 'bg-volt' : 'bg-hot'}`}>{right ? 'RIGHT' : 'WRONG'}</span>
                            {first} said <b>{p.guess}</b>
                            {!right && (
                              <>
                                , u picked <b>{p.actual}</b>
                              </>
                            )}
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
      )}
    </div>
  );
}
