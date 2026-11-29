import { Copy01Icon, PlayIcon, TelegramIcon } from '@hugeicons/core-free-icons';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { CardBuilderCanvas } from '../components/CardBuilderCanvas';
import { DuelPreview } from '../components/DuelPreview';
import { Icon, PageHead } from '../components/kit';
import { buildChallengeShareUrl } from '../lib/challenge';
import { clearCreateDraft } from '../lib/createDraft';
import { copyTextSafe, shareLink } from '../lib/share';
import { useShortLink } from '../lib/useShortLink';
import { useAppStore } from '../store/useAppStore';
import { tone } from '../theme/palette';
import type { StanceQuestion } from '../types/stance';

export function CreateOnePage() {
  const { ready, user, stances, customQuestions, myCustomQuestions, setStance } = useAppStore();
  const nav = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [justMade, setJustMade] = useState<StanceQuestion | null>(null);
  const [builderKey, setBuilderKey] = useState(0);

  const madeId = searchParams.get('made');
  const remixId = searchParams.get('remix');

  const made = useMemo(() => {
    if (!madeId) return null;
    return (
      myCustomQuestions.find((q) => q.id === madeId) ??
      customQuestions.find((q) => q.id === madeId) ??
      (justMade?.id === madeId ? justMade : null)
    );
  }, [madeId, myCustomQuestions, customQuestions, justMade]);

  const remixQuestion = useMemo(() => {
    if (!remixId) return null;
    return (
      myCustomQuestions.find((q) => q.id === remixId) ??
      customQuestions.find((q) => q.id === remixId) ??
      null
    );
  }, [remixId, myCustomQuestions, customQuestions]);

  useEffect(() => {
    if (!ready || !madeId || made) return;
    setSearchParams({}, { replace: true });
  }, [ready, madeId, made, setSearchParams]);

  const madePick = made ? stances[made.id] ?? null : null;
  const madeUrl = useMemo(
    () =>
      made && user && madePick
        ? buildChallengeShareUrl({
            senderName: user.displayName,
            senderHandle: user.handle,
            senderColor: user.monogramColor,
            senderAvatar: user.avatar,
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
      nav(`/auth?next=${encodeURIComponent(`/create/one?made=${made.id}`)}`);
      return;
    }
    if (!madePick) {
      toast.info('Pick ur side');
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

  if (made) {
    const hasPhoto = Boolean(made.customImageUrl || made.optionImages?.some(Boolean));
    return (
      <div
        className="mx-auto w-full max-w-[640px] space-y-4 px-4 pb-6"
        style={{ paddingTop: 'max(12px, var(--safe-top))' }}
      >
        <PageHead title="Ask ur own" back="/create" />

        <DuelPreview
          question={made}
          myPick={madePick}
          onPick={(choice) => void setStance(made.id, choice)}
          hint={madePick ? 'Tap another side to change ur pick' : 'Pick ur side to share this link'}
        />

        {hasPhoto && (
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
              clearCreateDraft();
              setJustMade(null);
              setBuilderKey((k) => k + 1);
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

  return (
    <div className="mx-auto w-full max-w-[640px] px-4">
      <CardBuilderCanvas
        key={`${remixId ?? 'new'}:${builderKey}`}
        mode="standalone"
        initialQuestion={remixQuestion}
        onSaved={(created) => {
          setJustMade(created);
          setSearchParams({ made: created.id }, { replace: true });
          toast.success('Posted to ur friends');
        }}
      />
    </div>
  );
}
