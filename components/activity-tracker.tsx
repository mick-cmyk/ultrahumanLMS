'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { PLAYING_EVENT, isMobile, pageOf, track } from '@/lib/track';

const BEAT = 30_000;
const IDLE = 60_000;
const lastPage = { path: '', at: 0 };

// Records which kind of page each signed-in person opens, and their active
// time: every 30 seconds the page is on screen and in use (a tap, a key, a
// scroll in the last minute, or a video playing) counts as 30 seconds. Time
// with the tab hidden or left alone doesn't count. Nothing typed is sent.
export function ActivityTracker() {
  const pathname = usePathname();
  const lastInput = useRef(0);

  useEffect(() => {
    if (!pathname) return;
    // Once per page opened (React can run this twice for the same page).
    const now = Date.now();
    if (lastPage.path === pathname && now - lastPage.at < 2000) return;
    lastPage.path = pathname;
    lastPage.at = now;
    const { page, ref } = pageOf(pathname);
    track({ kind: 'page', page, ref, mobile: isMobile() });
  }, [pathname]);

  useEffect(() => {
    lastInput.current = Date.now();
    const mark = () => {
      lastInput.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart', PLAYING_EVENT] as const;
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && Date.now() - lastInput.current < IDLE) {
        track({ kind: 'active', seconds: BEAT / 1000 });
      }
    }, BEAT);
    return () => {
      events.forEach((e) => window.removeEventListener(e, mark));
      clearInterval(timer);
    };
  }, []);

  return null;
}
