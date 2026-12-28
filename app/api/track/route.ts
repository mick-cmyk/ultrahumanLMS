import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// POST /api/track  (from lib/track.ts, usually by sendBeacon)
//   { kind: 'page', page, ref, mobile } | { kind: 'active', seconds } | { kind: 'video', ref, seconds }
// Recorded by track_activity as the signed-in person: it checks the page
// shape, caps the seconds and rate limits. Always answers 204 so a tracking
// hiccup never shows up for staff.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(await request.text());
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  if (b.kind !== 'page' && b.kind !== 'active' && b.kind !== 'video') return new NextResponse(null, { status: 204 });
  const supabase = await createClient();
  await supabase.rpc('track_activity', {
    p_kind: b.kind,
    p_page: typeof b.page === 'string' ? b.page.slice(0, 80) : null,
    p_ref: typeof b.ref === 'string' && UUID.test(b.ref) ? b.ref : null,
    p_seconds: typeof b.seconds === 'number' && Number.isFinite(b.seconds) ? Math.round(b.seconds) : null,
    p_mobile: b.mobile === true,
  });
  return new NextResponse(null, { status: 204 });
}
