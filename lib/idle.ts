// How long a login lasts without being used. Supabase renews a session for as
// long as the browser keeps it, so the site keeps its own "last seen" time and
// signs out anyone who has been away longer than this (see proxy.ts).
export const IDLE_DAYS = 28;
export const SEEN_COOKIE = 'last-seen';

const HOUR = 3600_000;

/**
 * What to do with a signed-in visit, from the last-seen cookie:
 * 'expired' = sign out, 'stamp' = write a new time, 'ok' = nothing (it was
 * written within the hour). No cookie, or a nonsense one, starts the clock.
 */
export function idleState(seen: string | undefined, now: number): 'ok' | 'stamp' | 'expired' {
  const at = Number(seen);
  if (!seen || !Number.isFinite(at) || at <= 0 || at > now + HOUR) return 'stamp';
  if (now - at > IDLE_DAYS * 24 * HOUR) return 'expired';
  return now - at > HOUR ? 'stamp' : 'ok';
}
