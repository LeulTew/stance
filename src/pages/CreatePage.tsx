import { Cancel01Icon, Image01Icon, PlusSignIcon, TelegramIcon } from '@hugeicons/core-free-icons';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Icon, PageHead, Sticker } from '../components/kit';
import { BADGE_CHOICES, badgeArt } from '../lib/art';
import { buildChallengeShareUrl } from '../lib/challenge';
import { shareLink } from '../lib/share';
import { useShortLink } from '../lib/useShortLink';
import { isValidCustomQuestion } from '../lib/validate';
import { useAppStore } from '../store/useAppStore';
import { CATEGORY_ORDER, tone, TONES } from '../theme/palette';
import type { HeatLevel, QuestionCategory, StanceQuestion } from '../types/stance';

const HEATS: HeatLevel[] = ['Chill', 'Debate', 'War Zone'];
const IMAGE_SOFT_MAX = 250_000;
const IMAGE_HARD_MAX = 260_000;
const IMAGE_SERVER_MAX = 300_000;
const JPEG_QUALITIES = [0.82, 0.7, 0.58, 0.45] as const;
const MAX_SIDES = [360, 270, 200, 144] as const;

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
      className="flex min-h-14 w-full items-center justify-between rounded-[16px] bg-ink-2 px-4 font-semibold"
    >
      {label}
      <span className={`relative h-7 w-12 rounded-full transition-colors duration-150 ${on ? 'bg-volt' : 'bg-line'}`}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-ink transition-transform duration-200 [transition-timing-function:var(--ease-out)] ${on ? 'translate-x-6' : 'translate-x-1'}`} />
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

export function CreatePage() {
  const { user, stances, publishCustomQuestion } = useAppStore();
  const nav = useNavigate();
  const [text, setText] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [both, setBoth] = useState(false);
  const [neither, setNeither] = useState(false);
  const [cat, setCat] = useState<QuestionCategory>('Custom');
  const [heat, setHeat] = useState<HeatLevel>('Debate');
  const [badge, setBadge] = useState('fire');
  const [image, setImage] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [made, setMade] = useState<StanceQuestion | null>(null);
  const t = tone(cat);
  const art = image ?? badgeArt(badge);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const errs: Record<string, string> = {};
    if (text.trim().length < 6) errs.q = 'Ask something a bit longer';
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
      const q: StanceQuestion | null | undefined = await publishCustomQuestion({
        question: text.trim(),
        category: cat,
        audienceRaw: 'Friends',
        audienceTags: ['Friends'],
        heatLevel: heat,
        options: opts.map((o) => o.trim()),
        allowBoth: both,
        allowNeither: neither,
        visualAssetConcept: '',
        visualBadgeId: image ? undefined : badge,
        customImageUrl: image ?? undefined,
      });
      if (!q || !isValidCustomQuestion(q)) {
        toast.error('Could not save that question. Check ur text and image.');
        return;
      }
      setMade(q);
      toast.success('Posted to ur friends');
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Could not post that question');
    } finally {
      setSubmitting(false);
    }
  };

  // Built (and shortened) as soon as the question is made, so Share opens the sheet at once.
  const madeUrl = useMemo(
    () =>
      made && user
        ? buildChallengeShareUrl({
            senderName: user.displayName,
            senderHandle: user.handle,
            senderColor: user.monogramColor,
            deckTitle: 'Custom',
            deckId: 'challenge',
            questionIds: [made.id],
            myStances: stances,
            customQuestions: [{ ...made, customImageUrl: undefined }],
          })
        : null,
    [made, user, stances]
  );
  const madeShareUrl = useShortLink(madeUrl);

  const share = async () => {
    if (!user || !madeShareUrl) {
      nav('/auth?next=/create');
      return;
    }
    await shareLink({ url: madeShareUrl, text: 'I wanna know where u stand? (Custom)' });
  };

  if (made) {
    return (
      <div className="flex min-h-[75svh] flex-col justify-center">
        <div className="relative overflow-hidden rounded-[30px] p-6 text-ink" style={{ background: t.bg }}>
          <Sticker src={art} size={96} tilt={-8} eager />
          <h1 className="poster mt-4 text-[44px] [overflow-wrap:anywhere]">{made.question}</h1>
          <p className="mt-2 font-semibold">{made.options.join('  /  ')}</p>
        </div>
        <div className="mt-5 flex flex-col gap-3">
          <Link to={`/play/${made.id}`} className="btn btn-volt">
            Answer it first
          </Link>
          <button type="button" onClick={() => void share()} className="btn btn-ghost">
            <Icon icon={TelegramIcon} /> Send to Telegram
          </button>
          <button
            type="button"
            onClick={() => {
              setMade(null);
              setText('');
              setOpts(['', '']);
              setImage(null);
              setErrors({});
            }}
            className="min-h-11 font-semibold text-dust"
          >
            Make another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHead title="Ask ur own" />

      <div className="relative mb-7 flex min-h-[150px] items-end overflow-hidden rounded-[28px] p-5 pr-28 text-ink transition-colors duration-300" style={{ background: t.bg }} aria-hidden="true">
        <p className="poster text-[30px] [overflow-wrap:anywhere]">{text.trim() || 'Ur question shows up here'}</p>
        <span className="absolute right-2 top-3">
          <Sticker src={art} size={100} tilt={8} eager />
        </span>
      </div>

      <form onSubmit={submit} noValidate className="space-y-7">
        <div>
          <label htmlFor="c-q" className="mb-2 flex justify-between text-sm font-semibold text-dust">
            Question <span className="tnum font-mono text-xs">{text.length}/90</span>
          </label>
          <textarea
            id="c-q"
            rows={2}
            maxLength={90}
            value={text}
            onChange={(e) => setText(e.target.value)}
            enterKeyHint="next"
            placeholder="cereal before milk or milk first"
            aria-invalid={Boolean(errors.q)}
            aria-describedby={errors.q ? 'e-q' : undefined}
            className="field min-h-[96px] resize-none py-3.5 text-lg"
          />
          {errors.q && <p id="e-q" className="mt-2 text-sm text-hot">{errors.q}</p>}
        </div>

        <fieldset className="space-y-2.5">
          <legend className="mb-2 text-sm font-semibold text-dust">Sides</legend>
          {opts.map((o, i) => (
            <div key={i}>
              <label htmlFor={`c-o${i}`} className="sr-only">
                Side {'ABC'[i]}
              </label>
              <div className="flex gap-2">
                <span className="tnum grid h-[54px] w-11 shrink-0 place-items-center rounded-[14px] bg-ink-3 font-mono text-sm">{'ABC'[i]}</span>
                <input
                  id={`c-o${i}`}
                  className="field"
                  maxLength={28}
                  value={o}
                  onChange={(e) => setOpts((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
                  enterKeyHint="next"
                  aria-invalid={Boolean(errors[`o${i}`])}
                  aria-describedby={errors[`o${i}`] ? `e-o${i}` : undefined}
                />
                {i === 2 && (
                  <button type="button" aria-label="Remove side C" onClick={() => setOpts((xs) => xs.slice(0, 2))} className="grid h-[54px] w-12 shrink-0 place-items-center rounded-[14px] bg-ink-2">
                    <Icon icon={Cancel01Icon} size={18} />
                  </button>
                )}
              </div>
              {errors[`o${i}`] && <p id={`e-o${i}`} className="mt-1.5 pl-[52px] text-sm text-hot">{errors[`o${i}`]}</p>}
            </div>
          ))}
          {opts.length < 3 && (
            <button type="button" onClick={() => setOpts((xs) => [...xs, ''])} className="chip">
              <Icon icon={PlusSignIcon} size={16} /> Third side
            </button>
          )}
        </fieldset>

        <div className="space-y-2">
          <Switch id="c-both" label="Allow Both" on={both} set={setBoth} />
          <Switch id="c-neither" label="Allow Neither" on={neither} set={setNeither} />
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-dust">Topic</legend>
          <div className="flex flex-wrap gap-2">
            {[...CATEGORY_ORDER, 'Custom' as const].map((c) => (
              <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className="chip">
                <span className="h-3 w-3 rounded-[4px]" style={{ background: TONES[c].bg }} aria-hidden="true" />
                {TONES[c].short}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-dust">Heat</legend>
          <div className="flex gap-2">
            {HEATS.map((h) => (
              <button key={h} type="button" aria-pressed={heat === h} onClick={() => setHeat(h)} className="chip flex-1 justify-center">
                {h}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-dust">Sticker</legend>
          <div className="grid grid-cols-5 gap-2">
            {BADGE_CHOICES.map((b) => (
              <button
                key={b}
                type="button"
                aria-label={b}
                aria-pressed={!image && badge === b}
                onClick={() => {
                  setBadge(b);
                  setImage(null);
                }}
                className={`grid aspect-square min-h-11 place-items-center rounded-[16px] transition-transform active:scale-95 ${!image && badge === b ? 'bg-bone' : 'bg-ink-2'}`}
              >
                <img src={badgeArt(b)} alt="" width={40} height={40} className="h-10 w-10" />
              </button>
            ))}
            <label
              htmlFor="c-file"
              className={`relative grid aspect-square min-h-11 cursor-pointer place-items-center rounded-[16px] transition-transform active:scale-95 focus-within:ring-[3px] focus-within:ring-volt focus-within:ring-offset-2 focus-within:ring-offset-ink ${image ? 'bg-bone text-ink' : 'border-[1.5px] border-dashed border-line'}`}
            >
              <Icon icon={Image01Icon} />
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
          </div>
        </fieldset>

        <button type="submit" disabled={submitting} className="btn btn-volt w-full text-lg">
          {submitting ? 'Posting' : 'Post it'}
        </button>
      </form>
    </div>
  );
}
