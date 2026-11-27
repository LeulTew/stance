import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';

/**
 * Makes the short link as soon as a share screen appears, so tapping Share opens the share
 * sheet straight away (Safari refuses a share that follows a slow network call). Until the
 * short link is ready, or if it can't be made, the long link is used.
 */
export function useShortLink(longUrl: string | null) {
  const { shortenChallengeUrl } = useAppStore();
  const [short, setShort] = useState<{ from: string; url: string } | null>(null);
  useEffect(() => {
    if (!longUrl) return;
    let live = true;
    void shortenChallengeUrl(longUrl).then((url) => live && setShort({ from: longUrl, url }));
    return () => {
      live = false;
    };
  }, [longUrl, shortenChallengeUrl]);
  return longUrl && short?.from === longUrl ? short.url : longUrl;
}
