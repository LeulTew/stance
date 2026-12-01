import { Link } from 'react-router-dom';
import { useGuessesAboutMe } from '../lib/guessRemote';
import { useAppStore } from '../store/useAppStore';
import { AvatarStack } from './kit';

/**
 * "Sami guessed u 7/10" row. On Home it shows only while something is new; on Friends it
 * stays as the way into the full list.
 */
export function GuessedAlert({ onlyNew = false, className = '' }: { onlyNew?: boolean; className?: string }) {
  const { authState } = useAppStore();
  const results = useGuessesAboutMe(authState === 'signedIn');
  if (!results?.length) return null;
  const fresh = results.filter((r) => !r.seen);
  if (onlyNew && fresh.length === 0) return null;
  const latest = (fresh[0] ?? results[0])!;
  const first = latest.guesser.displayName.split(' ')[0];
  const others = new Set((fresh.length ? fresh : results).map((r) => r.guesser.handle)).size - 1;
  const people = (fresh.length ? fresh : results).slice(0, 3).map((r) => ({
    name: r.guesser.displayName,
    handle: r.guesser.handle,
    color: r.guesser.color,
    avatar: r.guesser.avatar,
  }));
  return (
    <Link
      to="/guessed"
      className={`flex min-h-[68px] items-center gap-3 rounded-[22px] border-[1.5px] border-volt/45 bg-ink-2 px-3.5 py-2.5 shadow-[0_4px_0_#0c0a08] transition-[transform,box-shadow] duration-150 active:translate-y-[3px] active:shadow-[0_1px_0_#0c0a08] ${className}`}
    >
      <AvatarStack people={people} size={34} max={3} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-bone">
          {first} guessed u {latest.score}/{latest.total}
          {others > 0 && <span className="text-dust"> +{others} more</span>}
        </span>
        <span className="block truncate text-sm text-dust">See how well they know u</span>
      </span>
      {fresh.length > 0 ? (
        <span className="tnum shrink-0 rounded-full bg-volt px-2.5 py-1 font-mono text-xs font-bold text-ink">{fresh.length} new</span>
      ) : (
        <span className="shrink-0 rounded-full bg-ink px-3 py-1 font-mono text-xs font-semibold text-bone">Open →</span>
      )}
    </Link>
  );
}
