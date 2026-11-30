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
      className={`lift flex min-h-[64px] items-center gap-3 rounded-[22px] border-2 border-dashed border-volt/60 px-3 py-2 ${className}`}
    >
      <AvatarStack people={people} size={34} max={3} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">
          {first} guessed u {latest.score}/{latest.total}
          {others > 0 && <span className="text-dust"> +{others} more</span>}
        </span>
        <span className="block truncate text-sm text-dust">See how well they know u</span>
      </span>
      {fresh.length > 0 && (
        <span className="tnum shrink-0 rounded-full bg-volt px-2 py-0.5 font-mono text-xs font-bold text-ink">{fresh.length} new</span>
      )}
    </Link>
  );
}
