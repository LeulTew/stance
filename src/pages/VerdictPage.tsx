import { Download04Icon, TelegramIcon } from '@hugeicons/core-free-icons';
import NumberFlow from '@number-flow/react';
import { motion, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { SegmentedTabs } from '../components/SegmentedTabs';
import { ArtThumb, Avatar, BackButton, Empty, Icon, Stamp } from '../components/kit';
import { optionArt } from '../lib/art';
import {
  buildChallengeShareUrl,
  decodeChallengePayload,
} from '../lib/challenge';
import { capitalizePrompt, formatPlural } from '../lib/format';
import { computeComparison } from '../lib/insights';
import { isValidCustomQuestion } from '../lib/validate';
import { getRuntime } from '../lib/runtime';
import { rememberReturn, shareLink } from '../lib/share';
import { haptic } from '../lib/telegram';
import { useShortLink } from '../lib/useShortLink';
import { renderVerdictPngBlob } from '../lib/verdictCanvas';
import { useAppStore } from '../store/useAppStore';
import { tone } from '../theme/palette';
import type { StanceQuestion, VerdictComparison } from '../types/stance';

export function VerdictPage({ payloadOverride, backPath }: { payloadOverride?: string; backPath?: string } = {}) {
  const params = useParams();
  const nav = useNavigate();
  const [searchParams] = useSearchParams();
  const payload = payloadOverride ?? params.payload;
  const handle = params.handle;
  const playedReturn = searchParams.get('played') === '1';
  const {
    user,
    stances,
    friends,
    allQuestions,
    importExternalCustomQuestions,
    customQuestions,
    myStacks,
    saveStack,
  } = useAppStore();
  const decoded = useMemo(() => (payload ? decodeChallengePayload(payload) : null), [payload]);
  const [savedStackId, setSavedStackId] = useState<string | null>(null);

  useEffect(() => {
    if (decoded?.customQuestions?.length) importExternalCustomQuestions(decoded.customQuestions);
  }, [decoded, importExternalCustomQuestions]);

  const friend = handle ? friends.find((f) => f.profile.handle === handle) : undefined;
  const acceptedFriends = useMemo(() => friends.filter((f) => f.status === 'accepted'), [friends]);

  const pool = useMemo(() => {
    const map = new Map(allQuestions.map((q) => [q.id, q]));
    decoded?.customQuestions?.filter(isValidCustomQuestion).forEach((q) => map.has(q.id) || map.set(q.id, q));
    return [...map.values()];
  }, [allQuestions, decoded]);

  const poolById = useMemo(() => new Map(pool.map((q) => [q.id, q])), [pool]);
  const stackQuestions = useMemo(
    () =>
      decoded?.questionIds?.length
        ? decoded.questionIds.map((id) => poolById.get(id)).filter((q): q is StanceQuestion => Boolean(q))
        : [],
    [decoded, poolById]
  );
  const isOpenStack = Boolean(decoded && decoded.answers.length === 0 && stackQuestions.length > 0);
  const focusIds = useMemo(() => {
    if (!decoded) return undefined;
    return decoded.questionIds?.length ? decoded.questionIds : decoded.answers.map(([id]) => id);
  }, [decoded]);

  const openStackReplyLongUrl = useMemo(() => {
    if (!isOpenStack || !decoded || !user) return null;
    const ids = stackQuestions.map((q) => q.id);
    if (!ids.some((id) => Boolean(stances[id]))) return null;
    return buildChallengeShareUrl({
      senderName: user.displayName,
      senderHandle: user.handle,
      senderColor: user.monogramColor,
      senderAvatar: user.avatar,
      deckTitle: decoded.deckTitle,
      deckId: decoded.deckId,
      questionIds: ids,
      myStances: stances,
      customQuestions: stackQuestions.filter((q) => q.isCustom),
    });
  }, [isOpenStack, decoded, user, stackQuestions, stances]);
  const openStackShareUrl = useShortLink(openStackReplyLongUrl);

  const comparison = useMemo<VerdictComparison | null>(() => {
    if (decoded) {
      return computeComparison({
        myStances: stances,
        targetName: decoded.senderName,
        targetHandle: decoded.senderHandle,
        targetColor: decoded.senderColor,
        targetAvatar: decoded.senderAvatar,
        targetStances: Object.fromEntries(decoded.answers),
        questionPool: pool,
        focusQuestionIds: focusIds,
      });
    }
    if (friend) {
      return computeComparison({
        myStances: stances,
        targetName: friend.profile.displayName,
        targetHandle: friend.profile.handle,
        targetColor: friend.profile.monogramColor,
        targetAvatar: friend.profile.avatar,
        targetStances: friend.stances,
        questionPool: pool,
      });
    }
    return null;
  }, [decoded, friend, stances, pool, focusIds]);

  const canSaveSharedStack =
    Boolean(decoded && stackQuestions.length >= 2) &&
    !myStacks.some(
      (s) =>
        s.id === savedStackId ||
        (decoded &&
          (s.id === decoded.deckId ||
            (s.name === decoded.deckTitle &&
              s.questionIds.join(',') === stackQuestions.map((q) => q.id).join(','))))
    );

  const handleSaveSharedStack = async () => {
    if (!decoded || stackQuestions.length < 2) return;
    try {
      const saved = await saveStack({
        name: decoded.deckTitle || 'Friend stack',
        questionIds: stackQuestions.map((q) => q.id),
      });
      setSavedStackId(saved.id);
      toast.success('Stack saved');
    } catch {
      toast.error('Could not save stack');
    }
  };

  if (isOpenStack && decoded) {
    const unansweredStack = stackQuestions.filter((q) => !stances[q.id]);
    const answeredStackCount = stackQuestions.length - unansweredStack.length;
    const back = backPath ?? (payload ? `/verdict/${payload}` : '/');
    const playedBack = back.includes('?') ? `${back}&played=1` : `${back}?played=1`;
    const titleQuery = decoded.deckTitle ? `&title=${encodeURIComponent(decoded.deckTitle)}` : '';

    if (unansweredStack.length > 0 && !(playedReturn && answeredStackCount > 0)) {
      const ids = stackQuestions.map((q) => q.id).join(',');
      const art = stackQuestions.flatMap((q) => optionArt(q)).filter((s): s is string => Boolean(s)).slice(0, 3);
      return (
        <section className="flex min-h-[80svh] flex-col justify-center pt-6">
          <Avatar
            name={decoded.senderName}
            handle={decoded.senderHandle}
            color={decoded.senderColor}
            avatar={decoded.senderAvatar}
            size={64}
          />
          <h1 className="poster mt-5 text-[clamp(48px,14vw,84px)]">
            {decoded.senderName.split(' ')[0]} shared <span className="text-volt">{decoded.deckTitle}</span>
          </h1>
          <p className="mt-2 font-mono text-sm text-dust">{formatPlural(stackQuestions.length, 'card')}</p>
          <div className="mt-5 flex items-end">
            {art.map((s, i) => (
              <span key={s + i} style={{ marginLeft: i ? -24 : 0 }}>
                <ArtThumb src={s} size={86} photoClassName="h-[78px] w-[78px] rounded-[18px]" tilt={(i - 1) * 10} eager />
              </span>
            ))}
          </div>
          <Link
            to={`/play/challenge?ids=${ids}${titleQuery}&then=${encodeURIComponent(playedBack)}`}
            className="btn btn-volt mt-8 w-full text-lg"
          >
            Play stack
          </Link>
          {canSaveSharedStack && (
            <button type="button" onClick={() => void handleSaveSharedStack()} className="btn btn-ghost mt-2.5 w-full">
              Save stack
            </button>
          )}
        </section>
      );
    }

    const sendBackTarget = openStackShareUrl ?? openStackReplyLongUrl;

    return (
      <section className="space-y-5 pb-6 pt-4">
        <div className="flex items-center justify-between">
          <BackButton to="/" />
          <span className="poster text-lg text-dust">{decoded.deckTitle}</span>
          <span className="w-11" />
        </div>

        <div className="rounded-[28px] bg-volt p-5 text-ink">
          <Stamp className="text-2xl">Locked in</Stamp>
          <h1 className="poster mt-3 text-[clamp(40px,12vw,60px)]">{decoded.deckTitle}</h1>
          <p className="mt-1 font-medium">
            U answered {answeredStackCount} of {formatPlural(stackQuestions.length, 'card')}.
          </p>
        </div>

        <ul className="space-y-2">
          {stackQuestions.map((q) => (
            <li key={q.id} className="flex items-center justify-between gap-3 rounded-[18px] bg-ink-2 px-4 py-3">
              <span className="min-w-0 flex-1 text-sm font-medium text-dust [overflow-wrap:anywhere]" dir="auto">
                {capitalizePrompt(q.question)}
              </span>
              <span className="shrink-0 rounded-full bg-volt/15 px-3 py-1 text-xs font-semibold text-volt">
                {stances[q.id] ?? 'Skipped'}
              </span>
            </li>
          ))}
        </ul>

        <div className="flex flex-col gap-2.5">
          {!user ? (
            <Link to={`/auth?next=${encodeURIComponent(back)}`} className="btn btn-volt w-full">
              Join to share
            </Link>
          ) : (
            <button
              type="button"
              disabled={!sendBackTarget}
              onClick={() =>
                sendBackTarget &&
                void shareLink({
                  url: sendBackTarget,
                  text: `I wanna know where u stand? (${decoded.deckTitle})`,
                })
              }
              className="btn btn-volt w-full"
            >
              <Icon icon={TelegramIcon} size={20} /> Send back
            </button>
          )}
          {unansweredStack.length > 0 && (
            <Link
              to={`/play/challenge?ids=${unansweredStack.map((q) => q.id).join(',')}${titleQuery}&then=${encodeURIComponent(playedBack)}`}
              className="btn btn-ghost w-full"
            >
              Play missing
            </Link>
          )}
          {canSaveSharedStack && (
            <button type="button" onClick={() => void handleSaveSharedStack()} className="btn btn-ghost w-full">
              Save stack
            </button>
          )}
        </div>
      </section>
    );
  }

  if (!comparison) {
    return <Empty art="/assets/obj/ghost.png" title="Link broke" body="This verdict link is cut off or expired. Ask them to send it again." action={<Link to="/" className="btn btn-volt">Go home</Link>} />;
  }

  const total = decoded ? (focusIds?.length ?? decoded.answers.length) : Object.keys(friend?.stances ?? {}).length;
  const needsAnswers = comparison.unansweredByMe.length > 0 && comparison.overlapCount < Math.ceil(total / 2);

  if (needsAnswers) {
    const ids = comparison.unansweredByMe.slice(0, 15).map((q) => q.id).join(',');
    const back = backPath ?? (payload ? `/verdict/${payload}` : `/compare/${handle}`);
    const titleQuery = decoded?.deckTitle ? `&title=${encodeURIComponent(decoded.deckTitle)}` : '';
    const art = comparison.unansweredByMe.flatMap((q) => optionArt(q)).filter((s): s is string => Boolean(s)).slice(0, 3);
    return (
      <section className="flex min-h-[80svh] flex-col justify-center pt-6">
        <Avatar
          name={comparison.targetName}
          handle={comparison.targetHandle}
          color={comparison.targetColor}
          avatar={comparison.targetAvatar}
          size={64}
        />
        <h1 className="poster mt-5 text-[clamp(52px,15vw,88px)]">
          {comparison.targetName.split(' ')[0]} wants to know where <span className="text-volt">u</span> stand
        </h1>
        <div className="mt-6 flex items-end">
          {art.map((s, i) => (
            <span key={s + i} style={{ marginLeft: i ? -24 : 0 }}>
              <ArtThumb src={s} size={86} photoClassName="h-[78px] w-[78px] rounded-[18px]" tilt={(i - 1) * 10} eager />
            </span>
          ))}
        </div>
        <Link to={`/play/challenge?ids=${ids}${titleQuery}&then=${encodeURIComponent(back)}`} className="btn btn-volt mt-8 w-full text-lg">
          Answer {formatPlural(Math.min(15, comparison.unansweredByMe.length), 'question')}
        </Link>
        <p className="mt-3 text-center text-sm text-dust">Their picks stay hidden till u lock urs.</p>
      </section>
    );
  }

  const friendSwitcher =
    !decoded && friend && acceptedFriends.length > 1 ? (
      <nav
        aria-label="Switch friend"
        className="no-scrollbar -mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-2 pt-1"
      >
        {acceptedFriends.map((f) => {
          const active = f.profile.handle === handle;
          return (
            <button
              key={f.profile.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (active) return;
                if (getRuntime().isTma) haptic('tap');
                nav(`/compare/${f.profile.handle}`, { replace: true });
              }}
              className={`flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-full border-[1.5px] pl-1.5 pr-3 text-xs font-semibold transition-transform active:scale-95 ${
                active ? 'border-volt bg-ink-3 text-bone' : 'border-line bg-ink-2 text-dust'
              }`}
            >
              <Avatar
                name={f.profile.displayName}
                handle={f.profile.handle}
                color={f.profile.monogramColor}
                avatar={f.profile.avatar}
                size={28}
              />
              <span className="max-w-[10ch] truncate">
                {f.profile.displayName.split(' ')[0]}
              </span>
            </button>
          );
        })}
      </nav>
    ) : null;

  return (
    <Verdict
      c={comparison}
      payload={payload}
      deckTitle={decoded?.deckTitle ?? 'Stance'}
      questionIds={decoded?.questionIds}
      onSaveStack={canSaveSharedStack ? () => void handleSaveSharedStack() : undefined}
      friendSwitcher={friendSwitcher}
      myName={user?.displayName ?? 'U'}
      myHandle={user?.handle ?? 'u'}
      myColor={user?.monogramColor ?? '#D6F84A'}
      myAvatar={user?.avatar}
      user={Boolean(user)}
      stances={stances}
      customQuestions={customQuestions}
    />
  );
}

function Verdict({
  c,
  deckTitle,
  questionIds,
  onSaveStack,
  friendSwitcher,
  myName,
  myHandle,
  myColor,
  myAvatar,
  user,
  stances,
  customQuestions,
}: {
  c: VerdictComparison;
  payload?: string;
  deckTitle: string;
  questionIds?: string[];
  onSaveStack?: () => void;
  friendSwitcher?: ReactNode;
  myName: string;
  myHandle: string;
  myColor: string;
  myAvatar?: string;
  user: boolean;
  stances: Record<string, string>;
  customQuestions: StanceQuestion[];
}) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? c.matchPercent : 0);
  const [tab, setTab] = useState<'same' | 'war'>(c.instantWarZone.length > c.sameWavelength.length ? 'war' : 'same');
  const [saving, setSaving] = useState(false);
  const stampDelay = reduce ? 0 : c.matchPercent === 0 ? 0.22 : 0.78;

  useEffect(() => {
    if (reduce) {
      setShown(c.matchPercent);
      return;
    }
    const t = window.setTimeout(() => setShown(c.matchPercent), 180);
    return () => window.clearTimeout(t);
  }, [c.matchPercent, reduce]);

  useEffect(() => {
    if (!getRuntime().isTma) return;
    const t = window.setTimeout(
      () => haptic(c.matchPercent >= 50 ? 'success' : 'error'),
      Math.round(stampDelay * 1000)
    );
    return () => window.clearTimeout(t);
  }, [c.targetHandle, c.matchPercent, stampDelay]);

  const rows = tab === 'same' ? c.sameWavelength : c.instantWarZone;
  const isTma = getRuntime().isTma;
  const [cleanView, setCleanView] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const blob = await renderVerdictPngBlob({ myName, myHandle, myColor, myAvatar, comparison: c });
      const file = new File([blob], `stance-${c.targetHandle}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        rememberReturn();
        await navigator.share({ files: [file] });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
        URL.revokeObjectURL(a.href);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast.error('Could not save the image');
    } finally {
      setSaving(false);
    }
  };

  // Built (and shortened) as soon as the verdict shows, so Send back opens the sheet at once.
  const ids = questionIds?.length ? questionIds : [...c.sameWavelength, ...c.instantWarZone].map((r) => r.question.id);
  const longUrl = useMemo(
    () =>
      user
        ? buildChallengeShareUrl({
            senderName: myName,
            senderHandle: myHandle,
            senderColor: myColor,
            senderAvatar: myAvatar,
            deckTitle,
            deckId: 'challenge',
            questionIds: ids,
            myStances: stances,
            customQuestions: customQuestions.filter((q) => ids.includes(q.id)),
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, myName, myHandle, myColor, myAvatar, deckTitle, ids.join(','), stances, customQuestions]
  );
  const shareUrl = useShortLink(longUrl);

  const sendBack = async () => {
    if (!shareUrl) return;
    await shareLink({ url: shareUrl, text: `I wanna know where u stand? (${deckTitle})` });
  };

  if (cleanView) {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label="Exit clean view"
        onClick={() => setCleanView(false)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setCleanView(false)}
        className="flex min-h-[75svh] flex-col justify-center py-4"
      >
        <section className="relative overflow-hidden rounded-[30px] bg-volt px-5 pb-6 pt-5 text-ink" aria-live="polite">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Avatar name={myName} handle={myHandle} color={myColor} avatar={myAvatar} size={40} ring="#15120f" />
              <span className="poster text-xl">vs</span>
              <Avatar name={c.targetName} handle={c.targetHandle} color={c.targetColor} avatar={c.targetAvatar} size={40} ring="#15120f" />
            </span>
            <span className="max-w-[45%] truncate font-semibold" dir="auto">{c.targetName}</span>
          </div>
          <p className="poster tnum mt-4 text-[clamp(120px,40vw,200px)] leading-[0.8]">
            {c.matchPercent}%
          </p>
          <Stamp className="mt-3 text-[28px]">{c.verdictStamp}</Stamp>
          <p className="mt-3 max-w-[34ch] font-medium">{c.verdictNote}</p>
        </section>
        <p className="mt-4 text-center font-mono text-xs text-dust">Tap to close</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between pb-2">
        <BackButton />
        <span className="poster text-lg text-dust">Verdict</span>
        <span className="w-11" />
      </div>

      {friendSwitcher}

      <section className="relative mt-2 overflow-hidden rounded-[30px] bg-volt px-5 pb-6 pt-5 text-ink" aria-live="polite">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Avatar name={myName} handle={myHandle} color={myColor} avatar={myAvatar} size={40} ring="#15120f" />
            <span className="poster text-xl">vs</span>
            <Avatar name={c.targetName} handle={c.targetHandle} color={c.targetColor} avatar={c.targetAvatar} size={40} ring="#15120f" />
          </span>
          <span className="max-w-[45%] truncate font-semibold" dir="auto">{c.targetName}</span>
        </div>
        <p className="poster tnum mt-4 text-[clamp(120px,40vw,200px)] leading-[0.8]">
          <NumberFlow value={shown} suffix="%" />
        </p>
        <motion.div
          key={`${c.targetHandle}-${c.verdictStamp}`}
          initial={reduce ? { opacity: 0 } : { scale: 1.45, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={
            reduce
              ? { duration: 0.14 }
              : { delay: stampDelay, type: 'spring', duration: 0.34, bounce: 0.28 }
          }
        >
          <Stamp className="mt-3 text-[28px]">{c.verdictStamp}</Stamp>
        </motion.div>
        <p className="mt-3 max-w-[34ch] font-medium">{c.verdictNote}</p>
      </section>

      <div className="mt-4 grid grid-cols-2 gap-3">
        {isTma ? (
          <button type="button" onClick={() => setCleanView(true)} className="btn btn-ghost">
            Clean view
          </button>
        ) : (
          <button type="button" onClick={save} disabled={saving} className="btn btn-ghost">
            <Icon icon={Download04Icon} size={20} /> {saving ? 'Saving' : 'Save image'}
          </button>
        )}
        {user ? (
          <button type="button" onClick={sendBack} className="btn btn-ghost">
            <Icon icon={TelegramIcon} size={20} /> Send back
          </button>
        ) : (
          <Link to="/auth" className="btn btn-ghost">
            Join
          </Link>
        )}
      </div>

      {onSaveStack && (
        <button type="button" onClick={onSaveStack} className="btn btn-ghost mt-2.5 w-full">
          Save stack
        </button>
      )}

      <SegmentedTabs<'same' | 'war'>
        ariaLabel="Breakdown"
        value={tab}
        onChange={setTab}
        className="mt-8"
        options={[
          { value: 'same', label: 'Same wavelength', count: c.sameWavelength.length, showZeroCount: true },
          { value: 'war', label: 'War zone', count: c.instantWarZone.length, showZeroCount: true },
        ]}
      />

      <ul className="mt-3 space-y-2.5" role="tabpanel">
        {rows.length === 0 && <li className="py-8 text-center text-dust">{tab === 'same' ? 'Zero overlap. Wild.' : 'No fights. Suspicious.'}</li>}
        {rows.map(({ question: q, myChoice, theirChoice }) => (
          <PickRow key={q.id} q={q} left={myChoice} right={theirChoice} rightName={c.targetName.split(' ')[0]} />
        ))}
      </ul>
    </div>
  );
}

export function PickRow({ q, left, right, rightName }: { q: StanceQuestion; left?: string; right?: string; rightName: string }) {
  const arts = optionArt(q);
  const art = (c?: string) => (c ? arts[q.options.indexOf(c)] : null);
  const t = tone(q.category);
  const same = Boolean(left && right && left === right);
  return (
    <li className="rounded-[22px] border-[1.5px] border-line bg-ink-2 p-3.5">
      <p className="flex items-center gap-2 text-sm text-dust">
        <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: t.bg }} aria-hidden="true" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{capitalizePrompt(q.question)}</span>
      </p>
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {[
          ['U', left],
          [rightName, right],
        ].map(([who, pick], i) => (
          <div
            key={i}
            className="flex min-h-14 items-center gap-2 rounded-[14px] px-2.5 py-2"
            style={{ background: pick ? (same || i === 0 ? t.bg : '#3a332c') : '#2b2621', color: pick && (same || i === 0) ? '#15120f' : '#f4eee4' }}
          >
            {art(pick) && <ArtThumb src={art(pick)!} size={34} photoClassName="h-[34px] w-[34px] rounded-[10px]" />}
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold opacity-70">{who}</span>
              <span className="block font-semibold leading-tight [overflow-wrap:anywhere]">{pick ?? 'Not yet'}</span>
            </span>
          </div>
        ))}
      </div>
    </li>
  );
}
