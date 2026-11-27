import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Empty } from '../components/kit';
import { useAppStore } from '../store/useAppStore';
import { VerdictPage } from './VerdictPage';

/** `/v/<code>`: a short challenge link. Looks up the challenge, then shows the usual verdict page. */
export function ShortLinkPage() {
  const { code = '' } = useParams();
  const { resolveShortLink } = useAppStore();
  const [state, setState] = useState<{ code: string; payload: string | null; failed: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    resolveShortLink(code)
      .then((payload) => live && setState({ code, payload, failed: false }))
      .catch(() => live && setState({ code, payload: null, failed: true }));
    return () => {
      live = false;
    };
  }, [code, resolveShortLink]);

  if (!state || state.code !== code) {
    return <div className="flex min-h-[60svh] items-center justify-center text-dust" aria-busy="true">Opening the challenge</div>;
  }
  if (state.failed) {
    return (
      <Empty
        art="/assets/obj/satellite.png"
        title="Could not open it"
        body={navigator.onLine ? 'The server did not answer. Try again in a moment.' : 'U are offline. Connect and try again.'}
        action={
          <button type="button" onClick={() => window.location.reload()} className="btn btn-volt">
            Try again
          </button>
        }
      />
    );
  }
  if (!state.payload) {
    return <Empty art="/assets/obj/ghost.png" title="Link broke" body="This link doesn't exist. Ask them to send it again." action={<Link to="/" className="btn btn-volt">Go home</Link>} />;
  }
  return <VerdictPage payloadOverride={state.payload} backPath={`/v/${code}`} />;
}

/** `/i/<handle>`: a short invite link. Opens Add with their handle filled in. */
export function InvitePage() {
  const { handle = '' } = useParams();
  return <Navigate to={`/friends?add=${encodeURIComponent(handle)}`} replace />;
}
