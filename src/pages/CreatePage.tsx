import {
  Delete02Icon,
  Edit02Icon,
  PlayIcon,
  RefreshIcon,
  TelegramIcon,
} from '@hugeicons/core-free-icons';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AvatarStack, Icon, PageHead, Sticker } from '../components/kit';
import { badgeArt, coverArt } from '../lib/art';
import { buildChallengeShareUrl } from '../lib/challenge';
import { capitalizePrompt, formatPlural } from '../lib/format';
import { getRuntime } from '../lib/runtime';
import { shareLink } from '../lib/share';
import { confirmDialog } from '../lib/telegram';
import { useAppStore } from '../store/useAppStore';
import { tone } from '../theme/palette';
import type { CustomStack, StanceQuestion } from '../types/stance';

type LibraryTab = 'stacks' | 'asks';

export function CreatePage() {
  const {
    user,
    friends,
    stances,
    allQuestions,
    myCustomQuestions,
    myStacks,
    deleteCustomQuestion,
    deleteStack,
    isCustomUnsynced,
    isStackUnsynced,
    shortenChallengeUrl,
  } = useAppStore();
  const nav = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);

  const byId = useMemo(() => new Map(allQuestions.map((q) => [q.id, q])), [allQuestions]);
  const acceptedFriends = useMemo(() => friends.filter((f) => f.status === 'accepted'), [friends]);

  const hasStacks = myStacks.length > 0;
  const hasAsks = myCustomQuestions.length > 0;
  const rawTab = searchParams.get('tab');
  const tab: LibraryTab =
    rawTab === 'asks' && hasAsks
      ? 'asks'
      : rawTab === 'stacks' && hasStacks
        ? 'stacks'
        : hasStacks
          ? 'stacks'
          : 'asks';

  const setTab = (next: LibraryTab) => {
    setSearchParams({ tab: next }, { replace: true });
  };

  const shareAsk = async (q: StanceQuestion) => {
    if (!user) {
      nav(`/auth?next=${encodeURIComponent('/create?tab=asks')}`);
      return;
    }
    if (!stances[q.id]) {
      toast.info('Pick ur side');
      nav(`/create/one?made=${q.id}`);
      return;
    }
    const raw = buildChallengeShareUrl({
      senderName: user.displayName,
      senderHandle: user.handle,
      senderColor: user.monogramColor,
      deckTitle: tone(q.category).short,
      deckId: 'challenge',
      questionIds: [q.id],
      myStances: stances,
      customQuestions: [{ ...q, customImageUrl: undefined, optionImages: undefined }],
    });
    const text = `I wanna know where u stand? (${tone(q.category).short})`;
    if (!getRuntime().isTma) {
      await shareLink({ url: raw, text });
      return;
    }
    setSharingId(q.id);
    try {
      const short = await shortenChallengeUrl(raw);
      await shareLink({ url: short, text });
    } finally {
      setSharingId(null);
    }
  };

  const shareStackItem = async (stack: CustomStack) => {
    if (!user) {
      nav(`/auth?next=${encodeURIComponent('/create?tab=stacks')}`);
      return;
    }
    const stackQs = stack.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is StanceQuestion => Boolean(q));
    if (stackQs.length === 0) return;

    const raw = buildChallengeShareUrl({
      senderName: user.displayName,
      senderHandle: user.handle,
      senderColor: user.monogramColor,
      deckTitle: stack.name,
      deckId: stack.id,
      questionIds: stackQs.map((q) => q.id),
      myStances: stances,
      customQuestions: stackQs
        .filter((q) => q.isCustom)
        .map((q) => ({ ...q, customImageUrl: undefined, optionImages: undefined })),
      allowEmptyAnswers: true,
    });
    const text = `I wanna know where u stand? (${stack.name})`;
    if (!getRuntime().isTma) {
      await shareLink({ url: raw, text });
      return;
    }
    setSharingId(stack.id);
    try {
      const short = await shortenChallengeUrl(raw);
      await shareLink({ url: short, text });
    } finally {
      setSharingId(null);
    }
  };

  const handleDeleteAsk = async (q: StanceQuestion) => {
    if (deletingId) return;
    const ok = await confirmDialog('Delete this question and clear ur pick?');
    if (!ok) return;
    setDeletingId(q.id);
    try {
      const res = await deleteCustomQuestion(q.id);
      if (!res.ok) toast.error(res.error ?? 'Could not delete question');
      else toast.success('Question deleted');
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteStack = async (stack: CustomStack) => {
    if (deletingId) return;
    const ok = await confirmDialog('Delete this stack? Ur questions stay saved.');
    if (!ok) return;
    setDeletingId(stack.id);
    try {
      const res = await deleteStack(stack.id);
      if (!res.ok) toast.error(res.error ?? 'Could not delete stack');
      else toast.success('Stack deleted');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6 pb-4">
      <PageHead title="Create" />

      <div className="grid grid-cols-2 gap-3">
        <Link
          to="/create/one"
          className="lift flex min-h-[144px] flex-col justify-between overflow-hidden rounded-[26px] bg-volt p-4 text-ink"
        >
          <Sticker src={badgeArt('fire')} size={56} tilt={-8} eager />
          <div>
            <h2 className="poster text-[28px] leading-none">Single card</h2>
            <p className="mt-1 text-xs font-semibold opacity-75">1 quick duel</p>
          </div>
        </Link>

        <Link
          to="/create/stack"
          className="lift flex min-h-[144px] flex-col justify-between overflow-hidden rounded-[26px] bg-bone p-4 text-ink"
        >
          <span className="flex items-end" aria-hidden="true">
            <Sticker src="/assets/items/pizza.png" size={48} tilt={-10} eager />
            <span className="-ml-5">
              <Sticker src="/assets/items/burger.png" size={50} tilt={8} eager />
            </span>
          </span>
          <div>
            <h2 className="poster text-[28px] leading-none">Build a stack</h2>
            <p className="mt-1 text-xs font-semibold opacity-75">2 to 15 cards</p>
          </div>
        </Link>
      </div>

      {(hasStacks || hasAsks) && (
        <section aria-label="Ur saved creations" className="space-y-3">
          {hasStacks && hasAsks ? (
            <div
              className="grid grid-cols-2 gap-1.5 rounded-[18px] bg-ink-2 p-1.5"
              role="group"
              aria-label="Saved sections"
            >
              <button
                type="button"
                aria-pressed={tab === 'stacks'}
                onClick={() => setTab('stacks')}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-[13px] text-sm font-semibold transition-colors ${
                  tab === 'stacks' ? 'bg-bone text-ink' : 'text-dust'
                }`}
              >
                Ur stacks
                <span className="tnum font-mono text-xs opacity-70">{myStacks.length}</span>
              </button>
              <button
                type="button"
                aria-pressed={tab === 'asks'}
                onClick={() => setTab('asks')}
                className={`flex min-h-11 items-center justify-center gap-1.5 rounded-[13px] text-sm font-semibold transition-colors ${
                  tab === 'asks' ? 'bg-bone text-ink' : 'text-dust'
                }`}
              >
                Ur asks
                <span className="tnum font-mono text-xs opacity-70">{myCustomQuestions.length}</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <h2 className="poster text-[26px]">{hasStacks ? 'Ur stacks' : 'Ur asks'}</h2>
              <span className="tnum font-mono text-xs text-dust">
                {hasStacks ? myStacks.length : myCustomQuestions.length}
              </span>
            </div>
          )}

          {tab === 'stacks' && hasStacks ? (
            <div className="space-y-3">
              {myStacks.map((stack) => {
                const stackQs = stack.questionIds
                  .map((id) => byId.get(id))
                  .filter((q): q is StanceQuestion => Boolean(q));
                const picked = stackQs.filter((q) => Boolean(stances[q.id])).length;
                const arts = stackQs
                  .map(coverArt)
                  .filter((s): s is string => Boolean(s))
                  .slice(0, 3);
                const unsynced = isStackUnsynced(stack.id);
                const allPicked = stackQs.length > 0 && picked >= stackQs.length;

                return (
                  <article key={stack.id} className="rounded-[22px] bg-ink-2 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        {arts.length > 0 && (
                          <span className="flex shrink-0 items-end" aria-hidden="true">
                            {arts.map((src, i) =>
                              src.startsWith('data:') ? (
                                <img
                                  key={src + i}
                                  src={src}
                                  alt=""
                                  style={{ marginLeft: i ? -14 : 0 }}
                                  className="h-9 w-9 rounded-lg object-cover ring-2 ring-ink-2"
                                />
                              ) : (
                                <span key={src + i} style={{ marginLeft: i ? -14 : 0 }}>
                                  <Sticker src={src} size={38} tilt={(i - 1) * 8} />
                                </span>
                              )
                            )}
                          </span>
                        )}
                        <div className="min-w-0">
                          <h3 dir="auto" className="poster text-[26px] leading-tight [overflow-wrap:anywhere]">
                            {stack.name}
                          </h3>
                          <p className="tnum mt-0.5 font-mono text-xs text-dust">
                            {formatPlural(stackQs.length, 'card')}
                          </p>
                        </div>
                      </div>
                      {unsynced && (
                        <span className="shrink-0 rounded-full bg-ink-3 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-dust">
                          Waiting
                        </span>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                      <span
                        className={`tnum rounded-full px-2.5 py-1 font-mono text-xs font-semibold ${
                          allPicked ? 'bg-volt/15 text-volt' : 'bg-ink-3 text-dust'
                        }`}
                      >
                        {allPicked ? 'All picked' : `${picked}/${stackQs.length} picked`}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-[1fr_1fr_1fr_44px] gap-1.5">
                      <button
                        type="button"
                        disabled={sharingId === stack.id || stackQs.length === 0}
                        onClick={() => void shareStackItem(stack)}
                        className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                      >
                        <Icon icon={TelegramIcon} size={15} /> Share
                      </button>
                      <Link
                        to={`/play/${stack.id}`}
                        className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                      >
                        <Icon icon={PlayIcon} size={15} /> Play
                      </Link>
                      <Link
                        to={`/create/stack/${stack.id}`}
                        className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                      >
                        <Icon icon={Edit02Icon} size={15} /> Edit
                      </Link>
                      <button
                        type="button"
                        aria-label="Delete stack"
                        disabled={deletingId === stack.id}
                        onClick={() => void handleDeleteStack(stack)}
                        className="grid min-h-11 w-11 place-items-center rounded-[13px] bg-ink-3 text-hot transition-transform active:scale-95 disabled:opacity-50"
                      >
                        <Icon icon={Delete02Icon} size={17} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {myCustomQuestions.map((q) => {
                const t = tone(q.category);
                const art = coverArt(q);
                const myChoice = stances[q.id];
                const unsynced = isCustomUnsynced(q.id);
                const voters = acceptedFriends.filter((f) => Boolean(f.stances[q.id]));
                return (
                  <article key={q.id} className="rounded-[22px] bg-ink-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-dust">
                        <span
                          aria-hidden="true"
                          className="h-2.5 w-2.5 shrink-0 rounded-[4px]"
                          style={{ backgroundColor: t.bg }}
                        />
                        <span className="truncate">{t.short}</span>
                      </span>
                      {unsynced && (
                        <span className="shrink-0 rounded-full bg-ink-3 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-dust">
                          Waiting
                        </span>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-start gap-3">
                      {art &&
                        (art.startsWith('data:') ? (
                          <img src={art} alt="" className="h-[52px] w-[52px] shrink-0 rounded-[14px] object-cover" />
                        ) : (
                          <Sticker src={art} size={52} tilt={-4} className="shrink-0" />
                        ))}
                      <div className="min-w-0 flex-1">
                        <h3 dir="auto" className="poster text-[24px] leading-tight [overflow-wrap:anywhere]">
                          {capitalizePrompt(q.question)}
                        </h3>
                        <p dir="auto" className="mt-1 text-xs text-dust [overflow-wrap:anywhere]">
                          {q.options.join(' / ')}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                      {myChoice ? (
                        <span className="rounded-full bg-volt/15 px-2.5 py-1 text-xs font-semibold text-volt">
                          Ur pick: {myChoice}
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-dust">Pick ur side</span>
                      )}
                      {voters.length > 0 && (
                        <div className="flex items-center gap-2">
                          <AvatarStack
                            people={voters.map((f) => ({
                              name: f.profile.displayName,
                              handle: f.profile.handle,
                              color: f.profile.monogramColor,
                            }))}
                            size={24}
                            max={4}
                          />
                          <span className="tnum text-xs text-dust">
                            {formatPlural(voters.length, 'vote')}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 grid grid-cols-[1fr_1fr_1fr_44px] gap-1.5">
                      <button
                        type="button"
                        disabled={sharingId === q.id}
                        onClick={() => void shareAsk(q)}
                        className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                      >
                        <Icon icon={TelegramIcon} size={15} /> Share
                      </button>
                      <Link
                        to={`/play/${q.id}`}
                        className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                      >
                        <Icon icon={PlayIcon} size={15} /> Play
                      </Link>
                      <Link
                        to={`/create/one?remix=${q.id}`}
                        className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                      >
                        <Icon icon={RefreshIcon} size={15} /> Remix
                      </Link>
                      <button
                        type="button"
                        aria-label="Delete question"
                        disabled={deletingId === q.id}
                        onClick={() => void handleDeleteAsk(q)}
                        className="grid min-h-11 w-11 place-items-center rounded-[13px] bg-ink-3 text-hot transition-transform active:scale-95 disabled:opacity-50"
                      >
                        <Icon icon={Delete02Icon} size={17} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
