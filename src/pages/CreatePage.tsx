import {
  Cancel01Icon,
  Copy01Icon,
  Delete02Icon,
  Image01Icon,
  PlayIcon,
  PlusSignIcon,
  RefreshIcon,
  SparklesIcon,
  TelegramIcon,
} from '@hugeicons/core-free-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { DuelPreview } from '../components/DuelPreview';
import { AvatarStack, Empty, Icon, PageHead, Sticker } from '../components/kit';
import { badgeArt, coverArt, CREATOR_STICKER_GROUPS, resolveArtToken } from '../lib/art';
import { buildChallengeShareUrl } from '../lib/challenge';
import { clearCreateDraft, loadCreateDraft, saveCreateDraft } from '../lib/createDraft';
import { CREATE_SPARKS, type CreateSpark } from '../lib/createSparks';
import { capitalizePrompt, formatPlural } from '../lib/format';
import { getRuntime } from '../lib/runtime';
import { copyTextSafe, shareLink } from '../lib/share';
import { confirmDialog } from '../lib/telegram';
import { useShortLink } from '../lib/useShortLink';
import { isValidCustomQuestion } from '../lib/validate';
import { useAppStore } from '../store/useAppStore';
import { CATEGORY_ORDER, tone, TONES } from '../theme/palette';
import type { HeatLevel, QuestionCategory, StanceQuestion } from '../types/stance';

const HEATS: HeatLevel[] = ['Chill', 'Debate', 'War Zone'];
const QUESTION_MIN = 4;
const QUESTION_MAX = 100;
const SIDE_MAX = 32;
const IMAGE_SOFT_MAX = 250_000;
const IMAGE_HARD_MAX = 260_000;
const IMAGE_SERVER_MAX = 300_000;
const JPEG_QUALITIES = [0.82, 0.7, 0.58, 0.45] as const;
const MAX_SIDES = [360, 270, 200, 144] as const;

type ArtTarget = 'card' | number;
type CreateTab = 'make' | 'mine';

interface DecodedImage {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
}

function Switch({ id, label, on, set }: { id: string; label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => set(!on)}
      className="flex min-h-12 w-full min-w-0 items-center justify-between gap-2 rounded-[16px] bg-ink-2 px-3 py-2 text-left text-[13px] font-semibold leading-tight sm:px-3.5 sm:text-sm"
    >
      <span>{label}</span>
      <span className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-150 ${on ? 'bg-volt' : 'bg-line'}`}>
        <span
          className={`absolute top-1 h-4 w-4 rounded-full bg-ink transition-transform duration-200 [transition-timing-function:var(--ease-out)] ${
            on ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      if (bmp.width > 0 && bmp.height > 0) {
        return {
          width: bmp.width,
          height: bmp.height,
          draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
          cleanup: () => bmp.close?.(),
        };
      }
      bmp.close?.();
    } catch {
      // Fallback for WebViews/codecs where createImageBitmap rejects.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('That image did not load'));
      el.src = url;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      throw new Error('That image did not load');
    }
    return {
      width,
      height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function renderToCanvas(img: DecodedImage, maxSide: number, fillInk: boolean): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image processing is unavailable');
  if (fillInk) {
    ctx.fillStyle = '#15120f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  img.draw(ctx, canvas.width, canvas.height);
  return canvas;
}

function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Resizes and compresses a picked image below the server's 300k-char cap.
 * Detects WebP -> PNG fallback (iOS WKWebView) and steps JPEG quality/dimensions down cleanly.
 */
async function shrinkImage(file: File): Promise<string> {
  const decoded = await decodeImage(file);
  try {
    const initialCanvas = renderToCanvas(decoded, MAX_SIDES[0], false);
    let webp: string;
    try {
      webp = initialCanvas.toDataURL('image/webp', 0.82);
    } finally {
      releaseCanvas(initialCanvas);
    }
    if (webp.startsWith('data:image/webp;base64,') && webp.length <= IMAGE_SOFT_MAX) {
      return webp;
    }

    for (const maxSide of MAX_SIDES) {
      const jpegCanvas = renderToCanvas(decoded, maxSide, true);
      try {
        for (const quality of JPEG_QUALITIES) {
          const jpeg = jpegCanvas.toDataURL('image/jpeg', quality);
          if (jpeg.startsWith('data:image/jpeg;base64,') && jpeg.length <= IMAGE_HARD_MAX) {
            return jpeg;
          }
        }
      } finally {
        releaseCanvas(jpegCanvas);
      }
    }

    throw new Error('Image is too big, pick a smaller one');
  } finally {
    decoded.cleanup();
  }
}

function padOptionArts(raw: Array<string | null>, count: number): Array<string | null> {
  return Array.from({ length: count }, (_, i) => raw[i] ?? null);
}

function normalizePick(
  pick: string | null,
  opts: string[],
  allowBoth: boolean,
  allowNeither: boolean
): string | null {
  if (!pick) return null;
  if (pick === 'Both') return allowBoth ? 'Both' : null;
  if (pick === 'Neither') return allowNeither ? 'Neither' : null;
  const trimmedOpts = opts.map((o) => o.trim()).filter(Boolean);
  return trimmedOpts.includes(pick) ? pick : null;
}

export function CreatePage() {
  const {
    ready,
    user,
    friends,
    stances,
    customQuestions,
    myCustomQuestions,
    publishCustomQuestion,
    deleteCustomQuestion,
    isCustomUnsynced,
    setStance,
    shortenChallengeUrl,
  } = useAppStore();
  const nav = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const madeId = searchParams.get('made');
  const urlTab = searchParams.get('tab') === 'mine' ? 'mine' : 'make';

  const initialDraft = useMemo(() => loadCreateDraft(), []);
  const [text, setText] = useState(() => initialDraft?.text ?? '');
  const [opts, setOpts] = useState<string[]>(() =>
    initialDraft?.opts.length ? initialDraft.opts.slice(0, 3) : ['', '']
  );
  const [both, setBoth] = useState(() => initialDraft?.both ?? false);
  const [neither, setNeither] = useState(() => initialDraft?.neither ?? false);
  const [cat, setCat] = useState<QuestionCategory>(() => initialDraft?.cat ?? 'Custom');
  const [heat, setHeat] = useState<HeatLevel>(() => initialDraft?.heat ?? 'Debate');
  const [badge, setBadge] = useState(() => initialDraft?.badge ?? 'obj:fire');
  const [optionArtIds, setOptionArtIds] = useState<Array<string | null>>(() =>
    padOptionArts(initialDraft?.optionArtIds ?? [], initialDraft?.opts.length || 2)
  );
  const [myPick, setMyPick] = useState<string | null>(() => initialDraft?.myPick ?? null);
  const [image, setImage] = useState<string | null>(null);

  const [artTarget, setArtTarget] = useState<ArtTarget>('card');
  const [artGroupId, setArtGroupId] = useState<string>(CREATOR_STICKER_GROUPS[0].id);
  const [showSparks, setShowSparks] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [justMade, setJustMade] = useState<StanceQuestion | null>(null);
  const artSectionRef = useRef<HTMLFieldSetElement | null>(null);

  const tab: CreateTab = myCustomQuestions.length > 0 && urlTab === 'mine' ? 'mine' : 'make';
  const setTab = (next: CreateTab) => {
    setSearchParams(next === 'mine' ? { tab: 'mine' } : {}, { replace: true });
  };

  const made = useMemo(() => {
    if (!madeId) return null;
    return (
      myCustomQuestions.find((q) => q.id === madeId) ??
      customQuestions.find((q) => q.id === madeId) ??
      (justMade?.id === madeId ? justMade : null)
    );
  }, [madeId, myCustomQuestions, customQuestions, justMade]);

  useEffect(() => {
    if (!ready || !madeId || made) return;
    setSearchParams({}, { replace: true });
  }, [ready, madeId, made, setSearchParams]);

  const effectivePick = useMemo(
    () => normalizePick(myPick, opts, both, neither),
    [myPick, opts, both, neither]
  );

  const isBlank =
    !text.trim() &&
    opts.every((o) => !o.trim()) &&
    !image &&
    optionArtIds.every((x) => !x) &&
    resolveArtToken(badge) === resolveArtToken('obj:fire') &&
    cat === 'Custom' &&
    heat === 'Debate' &&
    !both &&
    !neither;

  useEffect(() => {
    if (made) return;
    if (isBlank) {
      clearCreateDraft();
      return;
    }
    saveCreateDraft({
      text,
      opts,
      both,
      neither,
      cat,
      heat,
      badge,
      optionArtIds: padOptionArts(optionArtIds, opts.length),
      myPick: effectivePick,
    });
  }, [made, isBlank, text, opts, both, neither, cat, heat, badge, optionArtIds, effectivePick]);

  const normalizedArts = useMemo(() => {
    const padded = padOptionArts(optionArtIds, opts.length);
    return padded.some(Boolean) ? padded : undefined;
  }, [optionArtIds, opts.length]);

  const previewQuestion = useMemo<StanceQuestion>(
    () => ({
      id: 'preview',
      question: text,
      category: cat,
      audienceRaw: 'Friends',
      audienceTags: ['Friends'],
      heatLevel: heat,
      options: opts,
      allowBoth: both,
      allowNeither: neither,
      visualAssetConcept: '',
      visualBadgeId: badge,
      optionArtIds: normalizedArts,
      customImageUrl: image ?? undefined,
      isCustom: true,
      creatorHandle: user?.handle ?? 'u',
    }),
    [text, cat, heat, opts, both, neither, badge, normalizedArts, image, user]
  );

  const allSidesFilled = opts.every((o) => o.trim().length > 0);
  const acceptedFriends = useMemo(() => friends.filter((f) => f.status === 'accepted'), [friends]);

  const resetComposer = () => {
    setText('');
    setOpts(['', '']);
    setBoth(false);
    setNeither(false);
    setCat('Custom');
    setHeat('Debate');
    setBadge('obj:fire');
    setOptionArtIds([null, null]);
    setMyPick(null);
    setImage(null);
    setArtTarget('card');
    setShowSparks(false);
    setErrors({});
    setJustMade(null);
    clearCreateDraft();
  };

  const applySpark = (spark: CreateSpark) => {
    setText(spark.question);
    setOpts([...spark.options]);
    setBoth(false);
    setNeither(false);
    setCat(spark.category);
    setHeat(spark.heatLevel);
    setBadge('obj:fire');
    setOptionArtIds([...spark.optionArtIds]);
    setImage(null);
    setMyPick(null);
    setArtTarget('card');
    setErrors({});
    setShowSparks(false);
  };

  const jumpToArtTarget = (slot: ArtTarget) => {
    setArtTarget(slot);
    if (typeof slot === 'number') {
      const token = optionArtIds[slot];
      const match = token
        ? CREATOR_STICKER_GROUPS.find((g) => g.items.some((s) => s.token === token))
        : undefined;
      if (match) setArtGroupId(match.id);
    } else {
      const src = resolveArtToken(badge);
      const match = src
        ? CREATOR_STICKER_GROUPS.find((g) => g.items.some((s) => s.src === src))
        : undefined;
      if (match) setArtGroupId(match.id);
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    artSectionRef.current?.scrollIntoView({
      behavior: reduced ? 'auto' : 'smooth',
      block: 'nearest',
    });
  };

  const updateSide = (index: number, nextValue: string) => {
    const clean = nextValue.replace(/[\r\n]+/g, ' ');
    const prevTrimmed = opts[index]?.trim() ?? '';
    const nextTrimmed = clean.trim();
    setOpts((xs) => xs.map((x, j) => (j === index ? clean : x)));
    if (myPick && prevTrimmed && myPick === prevTrimmed) {
      setMyPick(nextTrimmed || null);
    }
    if (errors[`o${index}`]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[`o${index}`];
        return copy;
      });
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const errs: Record<string, string> = {};
    if (text.trim().length < QUESTION_MIN) errs.q = 'Ask something a bit longer';
    const seen = new Set<string>();
    opts.forEach((o, i) => {
      const trimmed = o.trim();
      if (!trimmed) {
        errs[`o${i}`] = 'Fill this side';
        return;
      }
      const key = trimmed.toLowerCase();
      if (seen.has(key)) errs[`o${i}`] = 'Sides need to be different';
      seen.add(key);
    });
    setErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) {
      document.getElementById(first === 'q' ? 'c-q' : `c-${first}`)?.focus();
      return;
    }

    if (image && (!/^data:image\/(png|jpeg|webp);base64,/.test(image) || image.length > IMAGE_SERVER_MAX)) {
      toast.error('Image is too big, pick a smaller one');
      return;
    }

    setSubmitting(true);
    try {
      const q = await publishCustomQuestion(
        {
          question: text.trim(),
          category: cat,
          audienceRaw: 'Friends',
          audienceTags: ['Friends'],
          heatLevel: heat,
          options: opts.map((o) => o.trim()),
          allowBoth: both,
          allowNeither: neither,
          visualAssetConcept: '',
          visualBadgeId: badge,
          optionArtIds: normalizedArts,
          customImageUrl: image ?? undefined,
        },
        effectivePick ?? undefined
      );
      if (!q || !isValidCustomQuestion(q)) {
        toast.error('Could not save that question. Check ur text and image.');
        return;
      }
      resetComposer();
      setJustMade(q);
      setSearchParams({ made: q.id }, { replace: true });
      toast.success('Posted to ur friends');
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Could not post that question');
    } finally {
      setSubmitting(false);
    }
  };

  const madePick = made ? stances[made.id] ?? null : null;
  const madeUrl = useMemo(
    () =>
      made && user && madePick
        ? buildChallengeShareUrl({
            senderName: user.displayName,
            senderHandle: user.handle,
            senderColor: user.monogramColor,
            deckTitle: tone(made.category).short,
            deckId: 'challenge',
            questionIds: [made.id],
            myStances: stances,
            customQuestions: [{ ...made, customImageUrl: undefined }],
          })
        : null,
    [made, user, madePick, stances]
  );
  const madeShareUrl = useShortLink(madeUrl);

  const shareMade = async () => {
    if (!made) return;
    if (!user) {
      nav(`/auth?next=${encodeURIComponent(`/create?made=${made.id}`)}`);
      return;
    }
    if (!madePick) {
      toast.info('Pick ur side before sharing');
      return;
    }
    if (!madeShareUrl) return;
    await shareLink({
      url: madeShareUrl,
      text: `I wanna know where u stand? (${tone(made.category).short})`,
    });
  };

  const copyMade = async () => {
    if (!madeShareUrl || !madePick) return;
    if (await copyTextSafe(madeShareUrl)) {
      toast.success('Link copied');
    } else {
      toast.error('Could not copy link');
    }
  };

  const shareAsked = async (q: StanceQuestion) => {
    if (!user) {
      nav(`/auth?next=${encodeURIComponent('/create?tab=mine')}`);
      return;
    }
    if (!stances[q.id]) {
      toast.info('Pick ur side');
      setSearchParams({ made: q.id }, { replace: true });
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
      customQuestions: [{ ...q, customImageUrl: undefined }],
    });
    const text = `I wanna know where u stand? (${tone(q.category).short})`;

    // Awaiting network shortening before navigator.share loses iOS Safari transient activation.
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

  const remixAsked = (q: StanceQuestion) => {
    setText(q.question);
    setOpts(q.options.slice(0, 3));
    setBoth(q.allowBoth);
    setNeither(q.allowNeither);
    setCat(q.category);
    setHeat(q.heatLevel);
    setBadge(q.visualBadgeId ?? 'obj:fire');
    setOptionArtIds(padOptionArts(q.optionArtIds ?? [], Math.min(3, q.options.length)));
    setImage(q.customImageUrl ?? null);
    setMyPick(null);
    setErrors({});
    setArtTarget('card');
    setShowSparks(false);
    setTab('make');
    toast.success('Loaded into composer');
  };

  const handleDeleteAsked = async (q: StanceQuestion) => {
    if (deletingId) return;
    const confirmed = await confirmDialog('Delete this question and clear ur pick?');
    if (!confirmed) return;
    setDeletingId(q.id);
    try {
      const res = await deleteCustomQuestion(q.id);
      if (!res.ok) {
        toast.error(res.error ?? 'Could not delete question');
        return;
      }
      toast.success('Question deleted');
    } finally {
      setDeletingId(null);
    }
  };

  if (made) {
    return (
      <div className="space-y-4 pb-4">
        <PageHead title="Ask ur own" />

        <DuelPreview
          question={made}
          myPick={madePick}
          onPick={(choice) => void setStance(made.id, choice)}
          hint={madePick ? 'Tap another side to change ur pick' : 'Pick ur side to share this link'}
        />

        {made.customImageUrl && (
          <p className="text-center text-xs text-dust">
            Friends see ur photo. Public links use ur sticker.
          </p>
        )}

        <div className="flex flex-col gap-2.5">
          {!user ? (
            <button type="button" onClick={() => void shareMade()} className="btn btn-volt">
              Join to share
            </button>
          ) : (
            <button
              type="button"
              disabled={!madePick || !madeShareUrl}
              onClick={() => void shareMade()}
              className={`btn btn-volt ${!madePick ? 'opacity-50' : ''}`}
            >
              <Icon icon={TelegramIcon} />
              {madePick ? 'Send to Telegram' : 'Pick ur side'}
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={!user || !madePick || !madeShareUrl}
              onClick={() => void copyMade()}
              className={`btn btn-ghost ${!user || !madePick ? 'opacity-50' : ''}`}
            >
              <Icon icon={Copy01Icon} size={18} /> Copy link
            </button>
            <Link to={`/play/${made.id}`} className="btn btn-ghost">
              <Icon icon={PlayIcon} size={18} /> Play it
            </Link>
          </div>

          <button
            type="button"
            onClick={() => {
              resetComposer();
              setSearchParams({}, { replace: true });
            }}
            className="min-h-11 font-semibold text-dust"
          >
            Make another
          </button>
        </div>
      </div>
    );
  }

  const activeGroup =
    CREATOR_STICKER_GROUPS.find((g) => g.id === artGroupId) ?? CREATOR_STICKER_GROUPS[0];
  const cardArtSrc = resolveArtToken(badge);
  const sparksVisible = isBlank || showSparks;

  return (
    <div className="pb-4 [&>header]:pb-3">
      <PageHead title="Ask ur own" />

      {myCustomQuestions.length > 0 && (
        <div
          className="mb-3 grid grid-cols-2 gap-1.5 rounded-[18px] bg-ink-2 p-1.5"
          role="group"
          aria-label="Create sections"
        >
          <button
            type="button"
            aria-pressed={tab === 'make'}
            onClick={() => setTab('make')}
            className={`flex min-h-11 items-center justify-center rounded-[13px] text-sm font-semibold transition-colors ${
              tab === 'make' ? 'bg-bone text-ink' : 'text-dust'
            }`}
          >
            Make
          </button>
          <button
            type="button"
            aria-pressed={tab === 'mine'}
            onClick={() => setTab('mine')}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-[13px] text-sm font-semibold transition-colors ${
              tab === 'mine' ? 'bg-bone text-ink' : 'text-dust'
            }`}
          >
            Ur asks
            <span className="tnum font-mono text-xs opacity-70">{myCustomQuestions.length}</span>
          </button>
        </div>
      )}

      {tab === 'mine' ? (
        myCustomQuestions.length === 0 ? (
          <Empty
            art={badgeArt('fire')}
            title="No asks yet"
            body="Make ur own duel and send it to friends."
            action={
              <button type="button" onClick={() => setTab('make')} className="btn btn-volt">
                Make one
              </button>
            }
          />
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
                    {art && (
                      <Sticker src={art} size={52} tilt={-4} className="shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <h3
                        dir="auto"
                        className="poster text-[24px] leading-tight [overflow-wrap:anywhere]"
                      >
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
                      onClick={() => void shareAsked(q)}
                      className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                    >
                      <Icon icon={TelegramIcon} size={15} />
                      Share
                    </button>
                    <Link
                      to={`/play/${q.id}`}
                      className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                    >
                      <Icon icon={PlayIcon} size={15} />
                      Play
                    </Link>
                    <button
                      type="button"
                      onClick={() => remixAsked(q)}
                      className="flex min-h-11 items-center justify-center gap-1 rounded-[13px] bg-ink-3 px-2 text-xs font-semibold transition-transform active:scale-95"
                    >
                      <Icon icon={RefreshIcon} size={15} />
                      Remix
                    </button>
                    <button
                      type="button"
                      aria-label="Delete question"
                      disabled={deletingId === q.id}
                      onClick={() => void handleDeleteAsked(q)}
                      className="grid min-h-11 w-11 place-items-center rounded-[13px] bg-ink-3 text-hot transition-transform active:scale-95 disabled:opacity-50"
                    >
                      <Icon icon={Delete02Icon} size={17} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <DuelPreview
            question={previewQuestion}
            compact
            myPick={effectivePick}
            onPick={
              allSidesFilled
                ? (choice) => setMyPick((prev) => (prev === choice ? null : choice))
                : undefined
            }
            hint={
              allSidesFilled
                ? effectivePick
                  ? 'Tap ur pick again to clear it'
                  : 'Tap a side to lock ur pick'
                : undefined
            }
            onArtSlotClick={jumpToArtTarget}
          />

          {sparksVisible && (
            <div aria-label="Starter ideas" className="-mx-4 px-4">
              <div className="flex snap-x gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {CREATE_SPARKS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => applySpark(s)}
                    className="chip shrink-0 snap-start border border-line bg-ink-2 text-xs font-semibold"
                  >
                    <Icon icon={SparklesIcon} size={14} />
                    {s.chip}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={submit} noValidate className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-sm font-semibold text-dust">
                <label htmlFor="c-q">Question</label>
                <div className="flex items-center gap-2.5">
                  {!isBlank && (
                    <button
                      type="button"
                      onClick={() => setShowSparks((v) => !v)}
                      aria-expanded={showSparks}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full bg-ink-2 px-3 text-xs font-semibold text-bone transition-transform active:scale-95"
                    >
                      <Icon icon={SparklesIcon} size={13} />
                      Spark
                    </button>
                  )}
                  <span className="tnum font-mono text-xs">
                    {text.length}/{QUESTION_MAX}
                  </span>
                </div>
              </div>
              <textarea
                id="c-q"
                rows={2}
                maxLength={QUESTION_MAX}
                dir="auto"
                value={text}
                onChange={(e) => {
                  const collapsed = e.target.value.replace(/[\r\n]+/g, ' ');
                  setText(collapsed);
                  if (errors.q && collapsed.trim().length >= QUESTION_MIN) {
                    setErrors((prev) => {
                      const copy = { ...prev };
                      delete copy.q;
                      return copy;
                    });
                  }
                }}
                enterKeyHint="next"
                placeholder="cereal before milk or milk first"
                aria-invalid={Boolean(errors.q)}
                aria-describedby={errors.q ? 'e-q' : undefined}
                className="field min-h-[76px] resize-none py-3 text-base sm:text-lg"
              />
              {errors.q && (
                <p id="e-q" className="mt-1.5 text-sm text-hot">
                  {errors.q}
                </p>
              )}
            </div>

            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-sm font-semibold text-dust">Sides</legend>
              {opts.map((o, i) => {
                const slotSrc = resolveArtToken(optionArtIds[i]);
                const targeted = artTarget === i;
                return (
                  <div key={i}>
                    <label htmlFor={`c-o${i}`} className="sr-only">
                      Side {'ABC'[i]}
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => jumpToArtTarget(i)}
                        aria-label={`Choose art for Side ${'ABC'[i]}`}
                        aria-pressed={targeted}
                        className={`tnum grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-ink-3 font-mono text-sm transition-transform active:scale-95 ${
                          targeted ? 'ring-2 ring-volt' : ''
                        }`}
                      >
                        {slotSrc ? (
                          <img src={slotSrc} alt="" width={28} height={28} className="h-7 w-7 object-contain" />
                        ) : (
                          'ABC'[i]
                        )}
                      </button>
                      <input
                        id={`c-o${i}`}
                        dir="auto"
                        className="field h-11 min-h-11 py-2"
                        maxLength={SIDE_MAX}
                        value={o}
                        onChange={(e) => updateSide(i, e.target.value)}
                        enterKeyHint={i === opts.length - 1 ? 'done' : 'next'}
                        placeholder={`Side ${'ABC'[i]}`}
                        aria-invalid={Boolean(errors[`o${i}`])}
                        aria-describedby={errors[`o${i}`] ? `e-o${i}` : undefined}
                      />
                      {i === 2 && (
                        <button
                          type="button"
                          aria-label="Remove side C"
                          onClick={() => {
                            const removed = opts[2]?.trim();
                            setOpts((xs) => xs.slice(0, 2));
                            setOptionArtIds((prev) => prev.slice(0, 2));
                            if (removed && myPick === removed) setMyPick(null);
                            if (artTarget === 2) setArtTarget('card');
                          }}
                          className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-ink-2 text-dust transition-transform active:scale-95"
                        >
                          <Icon icon={Cancel01Icon} size={18} />
                        </button>
                      )}
                    </div>
                    {errors[`o${i}`] && (
                      <p id={`e-o${i}`} className="mt-1 pl-[52px] text-sm text-hot">
                        {errors[`o${i}`]}
                      </p>
                    )}
                  </div>
                );
              })}
              {opts.length < 3 && (
                <button
                  type="button"
                  onClick={() => {
                    setOpts((xs) => [...xs, '']);
                    setOptionArtIds((prev) => padOptionArts(prev, 3));
                  }}
                  className="chip"
                >
                  <Icon icon={PlusSignIcon} size={16} /> Third side
                </button>
              )}
            </fieldset>

            <div className="grid grid-cols-2 gap-2">
              <Switch id="c-both" label="Allow Both" on={both} set={setBoth} />
              <Switch id="c-neither" label="Allow Neither" on={neither} set={setNeither} />
            </div>

            <fieldset>
              <legend className="mb-1.5 text-sm font-semibold text-dust">Topic</legend>
              <div className="-mx-4 px-4">
                <div className="flex snap-x gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {[...CATEGORY_ORDER, 'Custom' as const].map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={cat === c}
                      onClick={() => setCat(c)}
                      className="chip shrink-0 snap-start"
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-[4px]"
                        style={{ background: TONES[c].bg }}
                        aria-hidden="true"
                      />
                      {TONES[c].short}
                    </button>
                  ))}
                </div>
              </div>
            </fieldset>

            <fieldset>
              <legend className="mb-1.5 text-sm font-semibold text-dust">Heat</legend>
              <div className="grid grid-cols-3 gap-2">
                {HEATS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={heat === h}
                    onClick={() => setHeat(h)}
                    className="chip justify-center px-2"
                  >
                    {h}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset ref={artSectionRef} id="c-art-section" className="space-y-2.5">
              <legend className="text-sm font-semibold text-dust">Art</legend>

              <div
                className={`grid gap-1.5 rounded-[16px] bg-ink-2 p-1 ${
                  opts.length === 3 ? 'grid-cols-4' : 'grid-cols-3'
                }`}
                role="group"
                aria-label="Art target"
              >
                <button
                  type="button"
                  aria-pressed={artTarget === 'card'}
                  onClick={() => setArtTarget('card')}
                  className={`min-h-11 rounded-[12px] px-2 text-xs font-semibold transition-colors ${
                    artTarget === 'card' ? 'bg-bone text-ink' : 'text-dust'
                  }`}
                >
                  Card
                </button>
                {opts.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={artTarget === i}
                    onClick={() => setArtTarget(i)}
                    className={`min-h-11 rounded-[12px] px-2 text-xs font-semibold transition-colors ${
                      artTarget === i ? 'bg-bone text-ink' : 'text-dust'
                    }`}
                  >
                    Side {'ABC'[i]}
                  </button>
                ))}
              </div>

              <div className="-mx-4 px-4">
                <div className="flex snap-x gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {CREATOR_STICKER_GROUPS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={activeGroup.id === g.id}
                      onClick={() => setArtGroupId(g.id)}
                      className={`min-h-11 shrink-0 snap-start rounded-full px-3.5 text-xs font-semibold transition-colors ${
                        activeGroup.id === g.id ? 'bg-ink-3 text-bone' : 'text-dust'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                {artTarget === 'card' ? (
                  <label
                    htmlFor="c-file"
                    className={`relative grid aspect-square min-h-11 cursor-pointer place-items-center overflow-hidden rounded-[16px] transition-transform active:scale-95 focus-within:ring-[3px] focus-within:ring-volt focus-within:ring-offset-2 focus-within:ring-offset-ink ${
                      image ? 'bg-bone text-ink' : 'border-[1.5px] border-dashed border-line text-dust'
                    }`}
                  >
                    {image ? (
                      <img src={image} alt="Uploaded card preview" className="h-full w-full object-cover" />
                    ) : (
                      <Icon icon={Image01Icon} />
                    )}
                    <span className="sr-only">{image ? 'Change uploaded picture' : 'Upload a picture'}</span>
                    <input
                      id="c-file"
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={async (e) => {
                        const input = e.currentTarget;
                        const f = input.files?.[0];
                        if (!f) return;
                        try {
                          setImage(await shrinkImage(f));
                        } catch (err) {
                          toast.error(err instanceof Error && err.message ? err.message : 'That image did not load');
                        } finally {
                          input.value = '';
                        }
                      }}
                    />
                  </label>
                ) : (
                  <button
                    type="button"
                    aria-label="Clear side sticker"
                    aria-pressed={!optionArtIds[artTarget]}
                    onClick={() =>
                      setOptionArtIds((prev) =>
                        padOptionArts(prev, opts.length).map((v, j) => (j === artTarget ? null : v))
                      )
                    }
                    className={`grid aspect-square min-h-11 place-items-center rounded-[16px] text-xs font-semibold transition-transform active:scale-95 ${
                      !optionArtIds[artTarget] ? 'bg-bone text-ink' : 'bg-ink-2 text-dust'
                    }`}
                  >
                    None
                  </button>
                )}

                {activeGroup.items.map((item) => {
                  const selected =
                    artTarget === 'card'
                      ? !image && cardArtSrc === item.src
                      : optionArtIds[artTarget] === item.token;
                  return (
                    <button
                      key={item.token}
                      type="button"
                      aria-label={item.label}
                      aria-pressed={selected}
                      onClick={() => {
                        if (artTarget === 'card') {
                          setBadge(item.token);
                          setImage(null);
                        } else {
                          setOptionArtIds((prev) =>
                            padOptionArts(prev, opts.length).map((v, j) =>
                              j === artTarget ? (v === item.token ? null : item.token) : v
                            )
                          );
                        }
                      }}
                      className={`grid aspect-square min-h-11 place-items-center rounded-[16px] transition-transform active:scale-95 ${
                        selected ? 'bg-bone text-ink' : 'bg-ink-2'
                      }`}
                    >
                      <img
                        src={item.src}
                        alt=""
                        width={40}
                        height={40}
                        loading="lazy"
                        className="h-10 w-10 object-contain"
                      />
                    </button>
                  );
                })}
              </div>

              {image && (
                <div className="flex items-center justify-between gap-2 rounded-[14px] bg-ink-2 px-3 py-2">
                  <p className="text-xs text-dust">Friends see ur photo. Public links use ur sticker.</p>
                  <button
                    type="button"
                    onClick={() => setImage(null)}
                    className="min-h-11 shrink-0 px-2 text-xs font-semibold text-hot"
                  >
                    Remove
                  </button>
                </div>
              )}
            </fieldset>

            <button type="submit" disabled={submitting} className="btn btn-volt w-full text-lg">
              {submitting ? 'Posting' : 'Post it'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
