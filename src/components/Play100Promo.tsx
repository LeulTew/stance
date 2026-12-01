import { Cancel01Icon } from '@hugeicons/core-free-icons';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './kit';

export const PLAY100_URL = 'https://play-100-collection.vercel.app/';
export const PLAY100_SIGNUP_URL = 'https://play-100-collection.vercel.app/?signup=quick&from=stance';

const MID_VOLUME = 0.55;

interface PromoClip {
  id: 'compare' | 'the100';
  label: string;
  caption: string;
  src: string;
  poster: string;
}

const PROMO_CLIPS: readonly PromoClip[] = [
  {
    id: 'compare',
    label: 'Rank & compare',
    caption: 'Pin favorites, build ur own /10 list & compare rankings with friends.',
    src: '/media/play100-compare.mp4',
    poster: '/media/play100-compare.jpg',
  },
  {
    id: 'the100',
    label: 'The 100',
    caption: 'Explore 100 ranked games from #01 Red Dead Redemption 2 down to #100.',
    src: '/media/play100-the100.mp4',
    poster: '/media/play100-the100.jpg',
  },
];

let audioCtx: AudioContext | null = null;

/** Soft UI tone for explicit promo interactions without harsh loudness. */
export function playSoftUiChime() {
  if (typeof window === 'undefined') return;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  try {
    audioCtx ??= new Ctx();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    const now = audioCtx.currentTime;
    const notes = [392, 493.88, 587.33]; // G4 B4 D5 warm arcade triad
    notes.forEach((freq, i) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      gain.gain.setValueAtTime(0.0001, now + i * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.045, now + i * 0.045 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.045 + 0.24);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.26);
    });
  } catch {
    // AudioContext is optional UI polish; video audio stays the main track.
  }
}

function PromoVideoStage({
  clip,
  volume,
  muted,
  autoplayWithSound,
  onVolumeChange,
  onMutedChange,
}: {
  clip: PromoClip;
  volume: number;
  muted: boolean;
  autoplayWithSound: boolean;
  onVolumeChange: (v: number) => void;
  onMutedChange: (m: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = volume;
    el.muted = muted;
  }, [volume, muted]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = volume;
    el.muted = !autoplayWithSound && muted;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Fallback to muted playback if browser autoplay policy requires an unmute click first.
        el.muted = true;
        onMutedChange(true);
        void el.play().catch(() => {});
      });
    }
  }, [clip.id, autoplayWithSound]);

  return (
    <div className="relative overflow-hidden rounded-[20px] border border-white/15 bg-black">
      <video
        key={clip.id}
        ref={videoRef}
        src={clip.src}
        poster={clip.poster}
        playsInline
        loop
        controls
        preload="metadata"
        muted={muted}
        aria-label={`Play 100 site video: ${clip.label}`}
        className="aspect-video w-full bg-black object-cover"
        onVolumeChange={(e) => {
          const target = e.currentTarget;
          if (target.muted !== muted) onMutedChange(target.muted);
          if (Math.abs(target.volume - volume) > 0.03) onVolumeChange(target.volume);
        }}
      >
        <track kind="captions" src="/media/play100-captions.vtt" srcLang="en" label="English" />
      </video>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#141712] px-3 py-2 text-xs text-bone">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const nextMuted = !muted;
              if (!nextMuted && volume < 0.15) onVolumeChange(MID_VOLUME);
              onMutedChange(nextMuted);
              if (!nextMuted) playSoftUiChime();
            }}
            className={`rounded-full px-2.5 py-1 font-semibold transition-colors ${
              muted ? 'bg-white/15 text-bone' : 'bg-[#d3f36b] text-[#20231e]'
            }`}
          >
            {muted ? 'Unmute sound' : `Sound ${Math.round(volume * 100)}%`}
          </button>
          <button
            type="button"
            onClick={() => {
              onMutedChange(false);
              onVolumeChange(MID_VOLUME);
              playSoftUiChime();
            }}
            className={`rounded-full px-2 py-1 font-mono text-[11px] ${
              !muted && Math.abs(volume - MID_VOLUME) <= 0.08 ? 'bg-white/20 text-bone' : 'text-dust hover:text-bone'
            }`}
          >
            Mid 55%
          </button>
          <button
            type="button"
            onClick={() => {
              onMutedChange(false);
              onVolumeChange(1);
            }}
            className={`rounded-full px-2 py-1 font-mono text-[11px] ${
              !muted && volume > 0.9 ? 'bg-white/20 text-bone' : 'text-dust hover:text-bone'
            }`}
          >
            Full
          </button>
        </div>
        <span className="font-mono text-[11px] text-dust">Original synth audio</span>
      </div>
    </div>
  );
}

/** Compact inline promo bar shown while answering a Gaming question. */
export function Play100InlineAd({
  onWatch,
  onDismiss,
}: {
  onWatch: () => void;
  onDismiss: () => void;
}) {
  return (
    <aside
      aria-label="Play 100 game ranking spotlight"
      className="mx-auto mb-2 flex w-full items-center gap-2.5 rounded-[18px] bg-[#15120f] p-2 pr-2 text-[#f4eee4] ring-1 ring-white/15 shadow-[0_6px_18px_rgb(0_0_0/0.25)]"
    >
      <button
        type="button"
        onClick={() => {
          playSoftUiChime();
          onWatch();
        }}
        className="group relative h-11 w-[74px] shrink-0 overflow-hidden rounded-[10px] bg-black active:scale-95"
        aria-label="Watch Play 100 promo video with sound"
      >
        <img src="/media/play100-compare.jpg" alt="" className="h-full w-full object-cover opacity-90" />
        <span className="absolute inset-0 grid place-items-center bg-black/30 transition-colors group-hover:bg-black/15">
          <span className="grid h-6 w-6 place-items-center rounded-full bg-[#d3f36b] pl-[1px] text-[10px] font-black text-[#20231e]">
            ▶
          </span>
        </span>
      </button>

      <div className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-1.5">
          <span className="rounded bg-[#d3f36b] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#20231e]">
            Play 100
          </span>
          <span className="truncate text-xs font-bold text-[#f4eee4]">Did u know u can rank ur games?</span>
        </div>
        <p className="mt-0.5 truncate text-[11px] text-[#c7beaf]">
          Score /10, reorder ur list &amp; compare with friends
        </p>
      </div>

      <a
        href={PLAY100_SIGNUP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="shrink-0 rounded-full bg-[#d3f36b] px-3 py-1.5 text-xs font-extrabold text-[#20231e] transition-transform active:scale-95"
      >
        Rank free ↗
      </a>

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Hide Play 100 promo"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#b7ae9f] hover:bg-white/10 hover:text-white active:scale-95"
      >
        <Icon icon={Cancel01Icon} size={15} />
      </button>
    </aside>
  );
}

/** Mid-deck playable spotlight card with Play 100 showcase video, mid-level audio, and quick signup CTA. */
export function Play100MidDeckCard({ onContinue }: { onContinue: () => void }) {
  const [clipId, setClipId] = useState<'compare' | 'the100'>('compare');
  const [volume, setVolume] = useState(MID_VOLUME);
  const [muted, setMuted] = useState(true);
  const clip = PROMO_CLIPS.find((c) => c.id === clipId) ?? PROMO_CLIPS[0];

  return (
    <section
      aria-label="Did you know you can rank your games on Play 100?"
      className="my-auto flex w-full flex-col gap-3 rounded-[26px] bg-[#15120f] p-4 text-[#f4eee4] ring-1 ring-white/15 shadow-[0_14px_40px_rgb(0_0_0/0.4)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="inline-block rounded-full bg-[#d3f36b] px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#20231e]">
            Play 100 · Mid break
          </span>
          <h2 className="poster mt-1.5 text-[34px] leading-[0.96] text-[#f4eee4]">
            Did u know u can rank ur games?
          </h2>
        </div>
      </div>

      <p className="text-sm text-[#cfc6b6]">{clip.caption}</p>

      <div className="flex gap-1.5">
        {PROMO_CLIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setClipId(c.id);
              setMuted(false);
              playSoftUiChime();
            }}
            className={`flex-1 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
              clip.id === c.id ? 'bg-[#d3f36b] text-[#20231e]' : 'bg-white/10 text-[#f4eee4]'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      <PromoVideoStage
        clip={clip}
        volume={volume}
        muted={muted}
        autoplayWithSound={false}
        onVolumeChange={setVolume}
        onMutedChange={setMuted}
      />

      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
        <a
          href={PLAY100_SIGNUP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="btn flex-1 bg-[#d3f36b] text-[#20231e] shadow-[0_3px_0_rgb(0_0_0/0.35)]"
        >
          Quick sign up &amp; rank ↗
        </a>
        <button
          type="button"
          onClick={onContinue}
          className="btn border border-white/25 bg-white/10 text-[#f4eee4]"
        >
          Back to deck →
        </button>
      </div>
    </section>
  );
}

/** Full-screen / bottom sheet opened when tapping "Watch" on the inline gaming promo bar. */
export function Play100PromoModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [clipId, setClipId] = useState<'compare' | 'the100'>('compare');
  const [volume, setVolume] = useState(MID_VOLUME);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    if (!open) return;
    setVolume(MID_VOLUME);
    setMuted(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const clip = PROMO_CLIPS.find((c) => c.id === clipId) ?? PROMO_CLIPS[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Play 100 promo video and quick sign up"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[520px] rounded-[26px] bg-[#15120f] p-4 text-[#f4eee4] ring-1 ring-white/15 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-block rounded-full bg-[#d3f36b] px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#20231e]">
              Play 100
            </span>
            <h2 className="poster mt-1.5 text-[32px] leading-[0.95] text-[#f4eee4]">
              Did u know u can rank ur games?
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video promo"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-[#f4eee4] active:scale-95"
          >
            <Icon icon={Cancel01Icon} size={18} />
          </button>
        </div>

        <p className="mt-1.5 text-sm text-[#cfc6b6]">{clip.caption}</p>

        <div className="mt-3 flex gap-1.5">
          {PROMO_CLIPS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setClipId(c.id);
                setMuted(false);
                setVolume(MID_VOLUME);
                playSoftUiChime();
              }}
              className={`flex-1 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                clip.id === c.id ? 'bg-[#d3f36b] text-[#20231e]' : 'bg-white/10 text-[#f4eee4]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="mt-3">
          <PromoVideoStage
            clip={clip}
            volume={volume}
            muted={muted}
            autoplayWithSound
            onVolumeChange={setVolume}
            onMutedChange={setMuted}
          />
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <a
            href={PLAY100_SIGNUP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn flex-1 bg-[#d3f36b] text-[#20231e] shadow-[0_3px_0_rgb(0_0_0/0.35)]"
          >
            Quick sign up &amp; rank ↗
          </a>
          <button type="button" onClick={onClose} className="btn border border-white/25 bg-white/10 text-[#f4eee4]">
            Back to Stance
          </button>
        </div>
      </div>
    </div>
  );
}
