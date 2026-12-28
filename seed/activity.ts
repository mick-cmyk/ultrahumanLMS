// Demo only: visits, active time and video minutes for demo staff, so the
// Impact report has history to show. Built around what each person has
// actually done (the days they watched and passed lessons), plus return
// visits; keener people (by email, steady every run) come back more often.
//
//   npm run seed:activity
//
// Refuses unless the database is in demo mode. Skips anyone who already has
// activity, so it is safe to run again. The rows belong to demo users, so
// `npm run seed:purge` removes them with the users.

import { adminClient, die, getEnvironment, must } from '../scripts/db';

const DAYS_BACK = 120;
const DAY = 86400_000;

function chance(seed: string): number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return (h % 10000) / 10000;
}
const sydneyDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(new Date(t));

// Retail hours: before a shift, lunch, and the evening on the couch.
function hourFor(seed: string): number {
  const r = chance(seed);
  if (r < 0.3) return 7 + Math.floor(chance(seed + 'h') * 3);
  if (r < 0.55) return 12 + Math.floor(chance(seed + 'h') * 2);
  if (r < 0.75) return 15 + Math.floor(chance(seed + 'h') * 3);
  return 19 + Math.floor(chance(seed + 'h') * 3);
}
// A time on Sydney day `day` (YYYY-MM-DD) at `hour`, as an ISO string. Sydney
// is UTC+10 or +11; +11 in summer is close enough for demo history.
function at(day: string, hour: number, minute: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) + (hour - 11) * 3600_000 + minute * 60_000;
  return new Date(Math.min(t, Date.now() - 60_000)).toISOString();
}

async function main() {
  const db = adminClient();
  if ((await getEnvironment(db)) !== 'demo') die('This only runs on a demo database.');

  const people = (await must(
    db.from('users').select('id, email').not('demo_tag', 'is', null).eq('active', true).range(0, 9999),
    'Reading demo staff'
  )) as { id: string; email: string }[];
  const done = new Set(
    ((await must(db.from('activity_days').select('user_id').range(0, 99999), 'Reading activity')) as { user_id: string }[]).map((r) => r.user_id)
  );
  const progress = (await must(
    db.from('lesson_progress').select('user_id, lesson_id, watched_at, quiz_passed_at').range(0, 99999),
    'Reading progress'
  )) as { user_id: string; lesson_id: string; watched_at: string | null; quiz_passed_at: string | null }[];
  const lessons = ((await must(db.from('lessons').select('id').range(0, 9999), 'Reading lessons')) as { id: string }[]).map((l) => l.id);

  const byUser = new Map<string, typeof progress>();
  for (const p of progress) byUser.set(p.user_id, [...(byUser.get(p.user_id) ?? []), p]);

  const now = Date.now();
  const views: Record<string, unknown>[] = [];
  const days = new Map<string, { user_id: string; day: string; page_views: number; mobile_views: number; active_seconds: number; first_at: string; last_at: string }>();
  const video = new Map<string, { user_id: string; lesson_id: string; day: string; seconds: number }>();
  let added = 0;

  for (const u of people) {
    if (done.has(u.id)) continue;
    const keen = 0.15 + chance(u.email) * 0.85; // how often they come back
    if (chance(u.email + ':never') < 0.06) continue; // a few never sign in
    const phone = chance(u.email + ':phone') < 0.7; // mostly on their phone
    added += 1;

    // Days they came: the days they watched or passed something, then return visits.
    const visit = new Map<string, string[]>(); // day -> lesson ids worked on
    for (const p of byUser.get(u.id) ?? []) {
      for (const ts of [p.watched_at, p.quiz_passed_at]) {
        if (!ts) continue;
        const d = sydneyDay(Date.parse(ts));
        visit.set(d, [...(visit.get(d) ?? []), p.lesson_id]);
      }
    }
    // Activity grows over time: more visits in recent weeks.
    for (let back = 0; back < DAYS_BACK; back++) {
      const ramp = 1 - (back / DAYS_BACK) * 0.6;
      if (chance(`${u.email}:${back}`) < keen * 0.16 * ramp) {
        const d = sydneyDay(now - back * DAY);
        if (!visit.has(d)) visit.set(d, []);
      }
    }

    for (const [day, worked] of visit) {
      const hour = hourFor(`${u.email}:${day}`);
      const pages = 3 + Math.floor(chance(`${u.email}:${day}:p`) * 6) + worked.length * 4;
      const mobile = phone ? chance(`${u.email}:${day}:m`) < 0.85 : chance(`${u.email}:${day}:m`) < 0.2;
      let minute = Math.floor(chance(`${u.email}:${day}:min`) * 40);
      const first = at(day, hour, minute);
      const list = ['/', '/courses/[id]', ...worked.flatMap((l) => ['/lessons/[id]:' + l, '/lessons/[id]:' + l]), '/drill', '/skills', '/messages'];
      for (let i = 0; i < pages; i++) {
        const pick = list[Math.floor(chance(`${u.email}:${day}:${i}`) * list.length)];
        const [page, ref] = pick.split(':');
        const lessonRef = ref ?? (page === '/lessons/[id]' ? lessons[0] : null);
        views.push({ user_id: u.id, at: at(day, hour, minute), page, ref_id: lessonRef ?? null, mobile });
        minute += 1 + Math.floor(chance(`${u.email}:${day}:${i}:t`) * 3);
      }
      const videoSecs = worked.length * (150 + Math.floor(chance(`${u.email}:${day}:v`) * 240));
      const active = Math.min(5400, pages * 45 + videoSecs + Math.floor(chance(`${u.email}:${day}:a`) * 300));
      days.set(`${u.id}:${day}`, {
        user_id: u.id,
        day,
        page_views: pages,
        mobile_views: mobile ? pages : 0,
        active_seconds: Math.round(active / 30) * 30,
        first_at: first,
        last_at: at(day, hour, minute),
      });
      for (const l of new Set(worked)) {
        const k = `${u.id}:${l}:${day}`;
        video.set(k, { user_id: u.id, lesson_id: l, day, seconds: 150 + Math.floor(chance(k) * 240) });
      }
    }
  }

  const chunks = async (rows: Record<string, unknown>[], table: string, label: string) => {
    for (let i = 0; i < rows.length; i += 1000) await must(db.from(table).insert(rows.slice(i, i + 1000)), label);
  };
  await chunks([...days.values()], 'activity_days', 'Adding active days');
  await chunks(views, 'page_views', 'Adding page views');
  await chunks([...video.values()], 'video_days', 'Adding video minutes');
  console.log(`Added activity for ${added} demo staff: ${days.size} active days, ${views.length} page views, ${video.size} lesson video days.`);
}

main().catch((e) => die(String(e)));
