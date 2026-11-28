import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';

/**
 * Makes the short link as soon as the server session is ready, so tapping Share opens the share
 * sheet straight away (Safari refuses a share that follows a slow network call). Retries when
 * auth or online state becomes ready and never caches an unshortened fallback permanently.
 */
export function useShortLink(longUrl: string | null) {
  const { shortenChallengeUrl, canMutateServer, sync } = useAppStore();
  const [short, setShort] = useState<{ from: string; url: string } | null>(null);
  useEffect(() => {
    if (!longUrl || !canMutateServer || !sync.online) return;
    if (short?.from === longUrl && short.url !== longUrl) return;
    let live = true;
    void shortenChallengeUrl(longUrl).then((url) => {
      if (live && url !== longUrl) setShort({ from: longUrl, url });
    });
    return () => {
      live = false;
    };
  }, [longUrl, canMutateServer, sync.online, shortenChallengeUrl, short?.from, short?.url]);
  return longUrl && short?.from === longUrl ? short.url : longUrl;
}
