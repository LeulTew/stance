import { Cancel01Icon, Image01Icon, PlusSignIcon, TelegramIcon } from '@hugeicons/core-free-icons';
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Icon, PageHead, Sticker } from '../components/kit';
import { BADGE_CHOICES, badgeArt } from '../lib/art';
import { buildChallengeShareUrl } from '../lib/challenge';
import { shareLink } from '../lib/share';
import { useShortLink } from '../lib/useShortLink';
import { useAppStore } from '../store/useAppStore';
import { CATEGORY_ORDER, tone, TONES } from '../theme/palette';
import type { HeatLevel, QuestionCategory, StanceQuestion } from '../types/stance';

const HEATS: HeatLevel[] = ['Chill', 'Debate', 'War Zone'];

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

async function shrinkImage(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 360 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.82);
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
  const [made, setMade] = useState<StanceQuestion | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const t = tone(cat);
  const art = image ?? badgeArt(badge);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (text.trim().length < 6) errs.q = 'Ask something a bit longer';
    opts.forEach((o, i) => {
      if (!o.trim()) errs[`o${i}`] = 'Fill this side';
    });
    if (new Set(opts.map((o) => o.trim().toLowerCase())).size < opts.length) errs.o1 = 'Sides need to be different';
    setErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) {
      document.getElementById(first === 'q' ? 'c-q' : `c-${first}`)?.focus();
      return;
    }
    const q = await publishCustomQuestion({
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
    setMade(q);
    toast.success('Posted to ur friends');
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

  const share = async (_q: StanceQuestion) => {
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
          <button type="button" onClick={() => share(made)} className="btn btn-ghost">
            <Icon icon={TelegramIcon} /> Send to Telegram
          </button>
          <button
            type="button"
            onClick={() => {
              setMade(null);
              setText('');
              setOpts(['', '']);
              setImage(null);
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
                className={`grid aspect-square place-items-center rounded-[16px] transition-transform active:scale-95 ${!image && badge === b ? 'bg-bone' : 'bg-ink-2'}`}
              >
                <img src={badgeArt(b)} alt="" width={40} height={40} className="h-10 w-10" />
              </button>
            ))}
            <button
              type="button"
              aria-label="Upload a picture"
              aria-pressed={Boolean(image)}
              onClick={() => fileRef.current?.click()}
              className={`grid aspect-square place-items-center rounded-[16px] ${image ? 'bg-bone text-ink' : 'border-[1.5px] border-dashed border-line'}`}
            >
              <Icon icon={Image01Icon} />
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="sr-only"
            tabIndex={-1}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                setImage(await shrinkImage(f));
              } catch {
                toast.error('That image did not load');
              }
            }}
          />
        </fieldset>

        <button type="submit" className="btn btn-volt w-full text-lg">
          Post it
        </button>
      </form>
    </div>
  );
}
