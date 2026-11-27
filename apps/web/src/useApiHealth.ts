import { useEffect, useState } from 'react';

export type ApiHealth = 'checking' | 'ok' | 'error';

const POLL_MS = 10_000;
const TIMEOUT_MS = 5_000;

/**
 * Polls `/api/health` (proxied to the NestJS API). One request at a time: each one times out after
 * 5 s, the next starts 10 s after the previous finished, and unmount aborts the one in flight.
 */
export function useApiHealth(): ApiHealth {
  const [health, setHealth] = useState<ApiHealth>('checking');
  useEffect(() => {
    const unmount = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        const res = await fetch('/api/health', {
          signal: AbortSignal.any([unmount.signal, AbortSignal.timeout(TIMEOUT_MS)]),
        });
        setHealth(res.ok ? 'ok' : 'error');
      } catch {
        if (unmount.signal.aborted) return;
        setHealth('error');
      }
      if (!unmount.signal.aborted) timer = setTimeout(check, POLL_MS);
    };
    void check();
    return () => {
      unmount.abort();
      clearTimeout(timer);
    };
  }, []);
  return health;
}
