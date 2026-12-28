// Turns an address into the kind of page it is, for activity tracking. Only
// the shape of the address is kept: '/lessons/6f1c...' becomes '/lessons/[id]'
// with the id kept separately, and anything that could be a token, an email
// or typed text becomes '[x]'. Query strings and #fragments are dropped. The
// database refuses anything that doesn't look like this (track_activity).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAIN = /^[a-z][a-z-]{0,30}$/;

export function pageOf(pathname: string): { page: string; ref: string | null } {
  const path = pathname.split(/[?#]/)[0] ?? '/';
  let ref: string | null = null;
  const parts = path
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      if (UUID.test(seg)) {
        ref ??= seg.toLowerCase();
        return '[id]';
      }
      const s = seg.toLowerCase();
      return PLAIN.test(s) ? s : '[x]';
    });
  return { page: ('/' + parts.join('/')).slice(0, 80), ref };
}

/** Phones and tablets, as best the browser can tell. */
export function isMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const hint = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile;
  return hint ?? /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
}

export type TrackEvent =
  | { kind: 'page'; page: string; ref: string | null; mobile: boolean }
  | { kind: 'active'; seconds: number }
  | { kind: 'video'; ref: string; seconds: number };

/** Fire and forget; survives the page closing. */
export function track(e: TrackEvent) {
  const body = JSON.stringify(e);
  try {
    if (navigator.sendBeacon?.('/api/track', body)) return;
  } catch {
    /* fall through */
  }
  fetch('/api/track', { method: 'POST', body, keepalive: true }).catch(() => {});
}

/** The video player says it is playing (counts as active time). */
export const PLAYING_EVENT = 'lms:playing';
