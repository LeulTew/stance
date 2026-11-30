import { ArrowLeft01Icon, ArrowRight01Icon, Download04Icon, Share08Icon, TelegramIcon } from '@hugeicons/core-free-icons';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { BottomSheet } from '../components/BottomSheet';
import { CircleCardView, heat, RANKING_PREVIEW_MAX } from '../components/CircleCardView';
import { Avatar, BackButton, Empty, Icon } from '../components/kit';
import { downloadBlob, renderCardPng, shareCardImage } from '../lib/cardCanvas';
import { getRuntime } from '../lib/runtime';
import { shareLink } from '../lib/share';
import { useCircle } from '../lib/useCircle';

/** One circle card, full screen, ready to screenshot or send to the group chat. */
export function CardPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { all: deck, friendDuos, questionsById } = useCircle();
  const isTma = getRuntime().isTma;
  const duo = friendDuos.find((c) => c.id === id);
  const all = duo ? [duo] : deck;
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const [cleanView, setCleanView] = useState(false);
  const [showAllRanked, setShowAllRanked] = useState(false);
  const index = all.findIndex((c) => c.id === id);
  const card = all[index];
  const [png, setPng] = useState<{ sig: string; blob: Blob } | null>(null);
  const sig = useMemo(() => (card ? JSON.stringify(card) : ''), [card]);

  useEffect(() => {
    setShowAllRanked(false);
  }, [id]);

  useEffect(() => {
    if (!cleanView) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setCleanView(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cleanView]);

  useEffect(() => {
    if (isTma || !card || png?.sig === sig) return;
    let live = true;
    renderCardPng(card, questionsById)
      .then((blob) => live && setPng({ sig, blob }))
      .catch(() => live && setPng(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, isTma]);

  if (!card) {
    return (
      <div className="px-4 pt-6">
        <BackButton to="/discover" />
        <Empty art="/assets/obj/ghost.png" title="Card moved on" body="Picks changed since this card was made. Fresh ones are waiting." action={<Link to="/discover" className="btn btn-volt">See the circle</Link>} />
      </div>
    );
  }

  const ready = png?.sig === sig ? png.blob : null;
  const name = `stance-${card.id}.png`;

  const exportCard = async (mode: 'share' | 'save') => {
    if (isTma) {
      const targetUrl =
        card.kind === 'split'
          ? `${window.location.origin}/play/${card.question.id}`
          : window.location.origin;
      await shareLink({ url: targetUrl, text: `${card.title}. Where do u stand?` });
      return;
    }
    setBusy(mode);
    let blob = ready;
    try {
      blob ??= await renderCardPng(card, questionsById);
      if (mode === 'share') {
        const res = await shareCardImage(blob, name, `${card.title} · where-u-stand.vercel.app`);
        if (res === 'downloaded') toast.success('Saved. Drop it in the group chat.');
      } else {
        downloadBlob(blob, name);
        toast.success('Image saved');
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      if (blob) {
        downloadBlob(blob, name);
        toast.success('Saved instead. Drop it in the group chat.');
      } else toast.error('Could not make the image. Take a screenshot instead.');
    } finally {
      setBusy(null);
    }
  };

  const go = (d: number) => {
    const next = all[(index + d + all.length) % all.length];
    nav(`/card/${next.id}`, { replace: true });
  };

  const hasMoreRanked = card.kind === 'ranking' && card.rows.length > RANKING_PREVIEW_MAX;

  if (cleanView) {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label="Exit clean view"
        onClick={() => setCleanView(false)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setCleanView(false)}
        className="mx-auto flex min-h-[var(--app-vh)] w-full max-w-[560px] flex-col items-center justify-center px-4 pb-6"
        style={{ paddingTop: 'max(12px, var(--safe-top))', paddingBottom: 'max(16px, var(--safe-bottom))' }}
      >
        <div className="mx-auto w-full" style={{ maxWidth: 'min(100%, calc((var(--app-vh) - 110px) * 0.8))' }}>
          <CircleCardView card={card} questionsById={questionsById} />
        </div>
        <p className="mt-4 font-mono text-xs text-dust">Tap to close</p>
      </div>
    );
  }

  return (
    <div
      className="mx-auto flex min-h-[var(--app-vh)] w-full max-w-[560px] flex-col px-4 pb-6"
      style={{ paddingTop: 'max(12px, var(--safe-top))', paddingBottom: 'max(20px, var(--safe-bottom))' }}
    >
      <div className="flex items-center justify-between pb-3">
        <BackButton to={duo ? undefined : '/discover'} />
        <span className="tnum font-mono text-xs text-dust">
          {index + 1} / {all.length}
        </span>
        <span className="w-11" />
      </div>

      <div className="mx-auto w-full" style={{ maxWidth: 'min(100%, calc((var(--app-vh) - 210px) * 0.8))' }}>
        <CircleCardView
          card={card}
          questionsById={questionsById}
          interactive
          onMore={hasMoreRanked ? () => setShowAllRanked(true) : undefined}
        />
      </div>

      <button type="button" onClick={() => void exportCard('share')} disabled={busy !== null} className="btn btn-volt mt-4 w-full text-lg">
        <Icon icon={isTma ? TelegramIcon : Share08Icon} size={20} /> {isTma ? 'Share link' : busy === 'share' ? 'Making the image' : 'Send to group'}
      </button>
      <div className={`mt-2 grid gap-2 ${all.length > 1 ? 'grid-cols-[48px_1fr_48px]' : 'grid-cols-1'}`}>
        {all.length > 1 && (
          <button type="button" aria-label="Previous card" onClick={() => go(-1)} className="grid h-12 place-items-center rounded-full bg-ink-2 active:scale-95">
            <Icon icon={ArrowLeft01Icon} />
          </button>
        )}
        {isTma ? (
          <button type="button" onClick={() => setCleanView(true)} className="btn btn-ghost">
            Clean view
          </button>
        ) : (
          <button type="button" onClick={() => void exportCard('save')} disabled={busy !== null} className="btn btn-ghost">
            <Icon icon={Download04Icon} size={20} /> {busy === 'save' ? 'Saving' : 'Save image'}
          </button>
        )}
        {all.length > 1 && (
          <button type="button" aria-label="Next card" onClick={() => go(1)} className="grid h-12 place-items-center rounded-full bg-ink-2 active:scale-95">
            <Icon icon={ArrowRight01Icon} />
          </button>
        )}
      </div>
      {hasMoreRanked && (
        <button type="button" onClick={() => setShowAllRanked(true)} className="btn btn-ghost mt-2 w-full">
          See all {card.rows.length} ranked
        </button>
      )}
      {card.kind === 'split' && (
        <Link to={`/play/${card.question.id}`} className="mx-auto mt-2 flex min-h-11 items-center text-sm font-semibold text-bone underline underline-offset-4">
          {card.sides.some((side) => side.people.some((p) => p.isMe)) ? 'Change ur pick on this one' : 'Add ur pick on this one'}
        </Link>
      )}

      {card.kind === 'ranking' && (
        <BottomSheet
          open={showAllRanked}
          onClose={() => setShowAllRanked(false)}
          title={`All ${card.rows.length} ranked`}
          right={<span className="tnum font-mono text-xs text-dust">Match %</span>}
        >
          <ol className="space-y-2 pb-2">
            {card.rows.map((r, i) => {
              const barColor = heat(r.pct);
              return (
                <li key={r.person.id}>
                  <Link
                    to={`/friends/${encodeURIComponent(r.person.handle)}`}
                    onClick={() => setShowAllRanked(false)}
                    className="flex min-h-[64px] items-center gap-3 rounded-[20px] bg-ink-2 px-3.5 py-2.5 transition-transform active:scale-[0.98]"
                  >
                    <span className="poster tnum w-6 shrink-0 text-center text-2xl text-dust">{i + 1}</span>
                    <Avatar
                      name={r.person.name}
                      handle={r.person.handle}
                      color={r.person.color}
                      avatar={r.person.avatar}
                      size={40}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-bone">{r.person.name}</span>
                        <span className="tnum shrink-0 font-mono text-[11px] text-dust">{r.shared} shared</span>
                      </span>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-ink-3">
                        <span
                          className="block h-full rounded-full"
                          style={{ width: `${Math.max(r.pct, 3)}%`, background: barColor }}
                        />
                      </span>
                    </span>
                    <span className="poster tnum w-14 shrink-0 text-right text-3xl" style={{ color: barColor }}>
                      {r.pct}%
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </BottomSheet>
      )}
    </div>
  );
}
