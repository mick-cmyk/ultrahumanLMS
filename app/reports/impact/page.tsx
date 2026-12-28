import Link from 'next/link';
import { requireRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { getBrand } from '@/brands';
import { LEVELS, levelOf, type Level } from '@/lib/mastery';
import {
  PERIODS,
  hours,
  inGroup,
  loadImpact,
  pct,
  periodOf,
  totalsOf,
  type HourRow,
  type PersonRow,
  type WeekRow,
} from '@/lib/impact';
import { PrintButton } from './print-button';

export const metadata = { title: 'Impact' };

const check = getBrand().voice.checkName;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LEVEL_ORDER: Level[] = ['learning', 'getting_there', 'confident', 'mastered'];

// The case that the training works, for the people who pay for it. Reach (who
// uses it, how often, how long), learning (first-try answers, passes) and the
// proof that it sticks (quick checks days later, mistakes put right). The
// database scopes everything to the viewer; this page adds it up and draws it.
export default async function ImpactPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; group?: string }>;
}) {
  const profile = await requireRole(['admin', 'viewer', 'manager']);
  const sp = await searchParams;
  const period = periodOf(sp.period);
  const supabase = await createClient();
  const [data, { data: summary }, { data: skillRows }] = await Promise.all([
    loadImpact(supabase, period),
    supabase.rpc('report_courses_summary'),
    supabase.rpc('skills_report'),
  ]);

  // Group filter: any unit above the people in this report.
  const groupNames = new Map<string, string>();
  for (const p of data.people) for (const a of p.ancestors ?? []) if (a.depth > 0) groupNames.set(a.id, a.name);
  const group = sp.group && groupNames.has(sp.group) ? sp.group : undefined;
  const people = data.people.filter((p) => inGroup(p, group));
  const t = totalsOf(people);

  const courses = ((summary ?? []) as { assigned: number; completed: number; retention_verified: number }[]).reduce(
    (s, r) => ({ assigned: s.assigned + r.assigned, completed: s.completed + r.completed, verified: s.verified + r.retention_verified }),
    { assigned: 0, completed: 0, verified: 0 }
  );
  const inScope = new Set(people.map((p) => p.user_id));
  const levels = Object.fromEntries(LEVEL_ORDER.map((l) => [l, 0])) as Record<Level, number>;
  for (const r of (skillRows ?? []) as { user_id: string; level: string }[]) {
    const l = levelOf(r.level);
    if (inScope.has(r.user_id) && l !== 'not_enough') levels[l] += 1;
  }
  const levelTotal = LEVEL_ORDER.reduce((s, l) => s + levels[l], 0);

  const quizFirst = pct(t.quizCorrect, t.quizAnswers);
  const checkRight = pct(t.checkCorrect, t.checkAnswers);
  const answers = t.quizAnswers + t.drillAnswers + t.checkAnswers;
  const right = t.quizCorrect + t.drillCorrect + t.checkCorrect;
  const groups = byGroup(people);
  const lessons = data.lessons.filter((l) => l.viewers > 0 || l.watched > 0).sort((a, b) => b.viewers - a.viewers);
  const qs = (o: Record<string, string | undefined>) =>
    '?' + new URLSearchParams(Object.entries({ period, group, ...o }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Link href="/reports" className="text-sm text-gray-500 underline print:hidden">
          &larr; Reporting
        </Link>
        <h1 className="text-xl font-semibold">Impact</h1>
        <p className="text-gray-600">
          Is the training being used, are people learning, and does it stick? {PERIODS[period]} ({fmtDate(data.from)} to{' '}
          {fmtDate(data.to)}), for {group ? groupNames.get(group) : profile.role === 'admin' ? 'everyone' : 'the people you look after'}.
        </p>
      </div>

      <form className="flex flex-wrap items-end gap-3 print:hidden">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Period</span>
          <select name="period" defaultValue={period} className={select}>
            {Object.entries(PERIODS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {groupNames.size > 0 && (
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Group</span>
            <select name="group" defaultValue={group ?? ''} className={select}>
              <option value="">Everyone</option>
              {[...groupNames.entries()]
                .sort((a, b) => a[1].localeCompare(b[1]))
                .map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <button type="submit" className={button}>
          Show
        </button>
        <a href={`/reports/impact/export${qs({})}`} className={button}>
          Download CSV
        </a>
        <PrintButton className={button} />
      </form>

      {/* ------------------------------------------------ the headline case */}
      <section aria-labelledby="proof" className="space-y-3 rounded-xl border border-gray-200 bg-brand-soft p-5">
        <h2 id="proof" className="text-lg font-semibold text-brand-ink">
          Does it work?
        </h2>
        <ul className="space-y-2 text-gray-800">
          <li>
            <strong>{t.active}</strong> of {t.people} staff ({pct(t.active, t.people) ?? 0}%) used the training in this
            period, on <strong>{t.activeDays.toLocaleString('en-AU')}</strong> separate days, for{' '}
            <strong>{hours(t.activeSeconds)} hours</strong> of active learning.
          </li>
          {quizFirst !== null && (
            <li>
              Straight after a video, people got <strong>{quizFirst}%</strong> of questions right first time.
              {checkRight !== null && (
                <>
                  {' '}
                  Days later, in the {check}, they got <strong>{checkRight}%</strong> right
                  {quizFirst !== null && checkRight >= quizFirst - 10
                    ? ': the learning is sticking.'
                    : '. Some of it is fading, so drills and refreshers are worth a push.'}
                </>
              )}
            </li>
          )}
          {t.missed > 0 && (
            <li>
              Of <strong>{t.missed}</strong> questions people got wrong the first time, <strong>{t.recovered}</strong> (
              {pct(t.recovered, t.missed)}%) were answered right later in a drill or {check}. Mistakes are being put right.
            </li>
          )}
          {courses.assigned > 0 && (
            <li>
              <strong>{pct(courses.completed, courses.assigned)}%</strong> of assigned training is complete, and{' '}
              <strong>{pct(courses.verified, courses.assigned)}%</strong> is proven remembered by a {check} (all time).
            </li>
          )}
        </ul>
      </section>

      {/* ----------------------------------------------------- the numbers */}
      <section aria-labelledby="numbers" className="space-y-3">
        <h2 id="numbers" className="text-lg font-semibold">
          At a glance
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Card label="Staff using it" value={`${t.active}`} note={`of ${t.people} (${pct(t.active, t.people) ?? 0}%)`} />
          <Card label="Active learning" value={`${hours(t.activeSeconds)} h`} note={t.active ? `${Math.round(t.activeSeconds / 60 / t.active)} min a person` : 'no activity yet'} />
          <Card label="Video watched" value={`${hours(t.videoSeconds)} h`} note={`${t.lessonsWatched} videos finished`} />
          <Card label="Questions answered" value={answers.toLocaleString('en-AU')} note={`${pct(right, answers) ?? 0}% right`} />
          <Card label="Quizzes passed" value={`${t.quizzesPassed}`} note={quizFirst === null ? 'no answers yet' : `${quizFirst}% right first try`} />
          <Card label={`${cap(check)}s passed`} value={`${t.checksPassed}`} note={t.checksPassed ? `${pct(t.checksPassedFirst, t.checksPassed)}% first time` : `${t.checksTaken} taken`} />
          <Card label="60-second drills" value={`${t.drills}`} note={`${pct(t.drillCorrect, t.drillAnswers) ?? 0}% right`} />
          <Card label="Pages opened" value={t.pageViews.toLocaleString('en-AU')} note={`${pct(t.mobileViews, t.pageViews) ?? 0}% on a phone`} />
          <Card label="Ever signed in" value={`${t.everSeen}`} note={`of ${t.people} (${pct(t.everSeen, t.people) ?? 0}%)`} />
        </div>
      </section>

      {/* ------------------------------------------------------- the trend */}
      <section aria-labelledby="trend" className="space-y-3">
        <h2 id="trend" className="text-lg font-semibold">
          Week by week
        </h2>
        <p className="text-sm text-gray-600">Weeks start on Monday. Trends cover everyone you can see.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <WeekChart title="People active" weeks={data.weeks} value={(w) => w.active_people} format={(v) => `${v}`} />
          <WeekChart title="Hours of active learning" weeks={data.weeks} value={(w) => w.active_seconds / 3600} format={(v) => v.toFixed(1)} />
          <WeekChart title="Questions answered" weeks={data.weeks} value={(w) => w.answers} format={(v) => `${v}`} />
          <WeekChart
            title="Right first time (%)"
            weeks={data.weeks}
            value={(w) => (w.answers ? (w.correct / w.answers) * 100 : 0)}
            format={(v) => `${Math.round(v)}%`}
            max={100}
            has={(w) => w.answers > 0}
          />
        </div>
      </section>

      {/* ------------------------------------------------------ when and how */}
      <section aria-labelledby="when" className="space-y-3">
        <h2 id="when" className="text-lg font-semibold">
          When people learn
        </h2>
        <Heatmap rows={data.hours} />
        <p className="text-sm text-gray-600">
          Pages opened by day and hour (Sydney time). {pct(t.mobileViews, t.pageViews) ?? 0}% of pages were opened on a phone
          or tablet.
        </p>
      </section>

      {/* ------------------------------------------------------- skill levels */}
      {levelTotal > 0 && (
        <section aria-labelledby="skills" className="space-y-3">
          <h2 id="skills" className="text-lg font-semibold">
            Skill levels now
          </h2>
          <div className="flex h-6 w-full overflow-hidden rounded-full" role="img" aria-label={LEVEL_ORDER.map((l) => `${LEVELS[l].label} ${levels[l]}`).join(', ')}>
            {LEVEL_ORDER.map((l) => (
              <div key={l} className={LEVELS[l].bar} style={{ width: `${(levels[l] / levelTotal) * 100}%` }} />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {LEVEL_ORDER.map((l) => (
              <li key={l} className="flex items-center gap-1.5">
                <span aria-hidden="true" className={`inline-block h-3 w-3 rounded-full ${LEVELS[l].bar}`} />
                {LEVELS[l].label}: {levels[l]} ({pct(levels[l], levelTotal)}%)
              </li>
            ))}
          </ul>
          <p className="text-sm text-gray-600">Each person and skill with enough answers for a level. More on the <Link href="/reports/skills" className="underline">Skills report</Link>.</p>
        </section>
      )}

      {/* ---------------------------------------------------------- by group */}
      {groups.rows.length > 1 && (
        <section aria-labelledby="groups" className="space-y-3">
          <h2 id="groups" className="text-lg font-semibold">
            By {groups.label}
          </h2>
          <Table
            head={['', 'Staff', 'Using it', 'Active hours', 'Video hours', 'Right first time', `${cap(check)}s passed`]}
            rows={groups.rows.map((g) => [
              g.name,
              g.t.people,
              `${pct(g.t.active, g.t.people) ?? 0}%`,
              hours(g.t.activeSeconds),
              hours(g.t.videoSeconds),
              fmtPct(pct(g.t.quizCorrect, g.t.quizAnswers)),
              g.t.checksPassed,
            ])}
          />
        </section>
      )}

      {/* ----------------------------------------------------------- lessons */}
      {lessons.length > 0 && (
        <section aria-labelledby="lessons" className="space-y-3">
          <h2 id="lessons" className="text-lg font-semibold">
            Lessons
          </h2>
          <Table
            head={['Lesson', 'People', 'Videos finished', 'Video hours', 'Right first time']}
            rows={lessons.slice(0, 25).map((l) => [
              `${l.lesson_title} (${l.course_title})`,
              l.viewers,
              l.watched,
              hours(l.video_seconds),
              fmtPct(pct(l.correct, l.answers)),
            ])}
          />
          {profile.role === 'admin' && (
            <p className="text-sm text-gray-600">
              Questions people find hard are on the <Link href="/reports/questions" className="underline">Questions report</Link>.
            </p>
          )}
        </section>
      )}

      {/* ------------------------------------------------------------ people */}
      <section aria-labelledby="people" className="space-y-3">
        <h2 id="people" className="text-lg font-semibold">
          People
        </h2>
        <details className="rounded-xl border border-gray-200 p-3 print:hidden" open={people.length <= 15}>
          <summary className="cursor-pointer text-sm font-medium">
            {people.length} people ({people.filter((p) => !p.first_seen).length} never signed in)
          </summary>
          <div className="mt-3">
            <PeopleTable people={people} />
          </div>
        </details>
      </section>

      <p className="text-xs text-gray-500">
        How this is measured: active time counts 30-second spells with the site open and in use (a tap, a scroll or a video
        playing), so time left idle doesn&apos;t count. Video hours are time actually played. Right first time uses each
        person&apos;s first answer to each question only. Visits and time are counted from the day this report was added
        to the site; answers and passes go back further.
      </p>
    </div>
  );
}

const select = 'min-h-11 rounded border border-gray-300 bg-surface px-3 py-2';
const button = 'inline-flex min-h-11 items-center rounded border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50';

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function fmtPct(v: number | null) {
  return v === null ? '–' : `${v}%`;
}
function fmtDate(d: string) {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function Card({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border border-gray-200 p-4">
      <p className="text-sm text-gray-600">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-gray-500">{note}</p>
    </div>
  );
}

function WeekChart({
  title,
  weeks,
  value,
  format,
  max,
  has = () => true,
}: {
  title: string;
  weeks: WeekRow[];
  value: (w: WeekRow) => number;
  format: (v: number) => string;
  max?: number;
  has?: (w: WeekRow) => boolean;
}) {
  const vals = weeks.map(value);
  const top = max ?? Math.max(1, ...vals);
  const label = (w: WeekRow) => new Date(`${w.week_start}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return (
    <figure className="rounded-xl border border-gray-200 p-4">
      <figcaption className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{title}</span>
        <span className="text-gray-600">
          This week: {weeks.length > 0 && has(weeks[weeks.length - 1]) ? format(vals[vals.length - 1]) : 'none yet'}
        </span>
      </figcaption>
      <div className="mt-3 flex h-28 items-end gap-1" aria-hidden="true">
        {weeks.map((w, i) => (
          <div key={w.week_start} className="flex h-full flex-1 flex-col justify-end" title={`Week of ${label(w)}: ${format(vals[i])}`}>
            <div className="rounded-t bg-brand" style={{ height: `${Math.max(vals[i] > 0 ? 3 : 0, (vals[i] / top) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-gray-500" aria-hidden="true">
        <span>{weeks[0] && label(weeks[0])}</span>
        <span>{weeks.length > 0 && label(weeks[weeks.length - 1])}</span>
      </div>
      <table className="sr-only">
        <caption>{title}, by week</caption>
        <tbody>
          {weeks.map((w, i) => (
            <tr key={w.week_start}>
              <th scope="row">Week of {label(w)}</th>
              <td>{has(w) ? format(vals[i]) : 'none'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Heatmap({ rows }: { rows: HourRow[] }) {
  const grid = new Map(rows.map((r) => [`${r.dow}:${r.hour}`, r.views]));
  const top = Math.max(1, ...rows.map((r) => r.views));
  const busiest = [...rows].sort((a, b) => b.views - a.views)[0];
  const hourName = (h: number) => (h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`);
  if (rows.length === 0) return <p className="rounded-xl border border-gray-200 p-4 text-sm text-gray-600">No visits recorded in this period yet.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 p-3">
      <p className="mb-2 text-sm">
        Busiest: <strong>{DAYS[busiest.dow - 1]} around {hourName(busiest.hour)}</strong>
      </p>
      <div className="grid min-w-[36rem] grid-cols-[2.5rem_repeat(24,1fr)] gap-0.5 text-[10px]" aria-hidden="true">
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h} className="text-center text-gray-500">
            {h % 3 === 0 ? hourName(h) : ''}
          </span>
        ))}
        {DAYS.map((d, i) => (
          <Row key={d} day={d}>
            {Array.from({ length: 24 }, (_, h) => {
              const v = grid.get(`${i + 1}:${h}`) ?? 0;
              return (
                <span
                  key={h}
                  title={`${d} ${hourName(h)}: ${v} pages`}
                  className={`h-5 rounded-sm ${v ? 'bg-brand' : 'bg-gray-100'}`}
                  style={v ? { opacity: 0.2 + 0.8 * (v / top) } : undefined}
                />
              );
            })}
          </Row>
        ))}
      </div>
    </div>
  );
}

function Row({ day, children }: { day: string; children: React.ReactNode }) {
  return (
    <>
      <span className="pr-1 text-right text-gray-600">{day}</span>
      {children}
    </>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200">
      <table className="w-full min-w-[36rem] text-left text-sm">
        <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className={`p-3 ${i ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) =>
                j === 0 ? (
                  <th key={j} scope="row" className="p-3 font-medium">
                    {c}
                  </th>
                ) : (
                  <td key={j} className="p-3 text-right tabular-nums">
                    {c}
                  </td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PeopleTable({ people }: { people: PersonRow[] }) {
  const sorted = [...people].sort((a, b) => b.active_seconds - a.active_seconds || (a.full_name ?? a.email).localeCompare(b.full_name ?? b.email));
  return (
    <Table
      head={['Name', 'Last seen', 'Days active', 'Active minutes', 'Videos finished', 'Right first time', `${cap(check)}s passed`]}
      rows={sorted.map((p) => [
        `${p.full_name || p.email}${p.unit_name ? ` (${p.unit_name})` : ''}`,
        p.last_seen ? fmtDate(p.last_seen) : 'Never',
        p.active_days,
        Math.round(p.active_seconds / 60),
        p.lessons_watched,
        fmtPct(pct(p.quiz_correct, p.quiz_answers)),
        p.checks_passed,
      ])}
    />
  );
}

// Groups one level down from the top of the people shown: the first level of
// the tree where they split into more than one group.
function byGroup(people: PersonRow[]) {
  for (let depth = 1; depth <= 6; depth++) {
    const map = new Map<string, { name: string; kind: string; list: PersonRow[] }>();
    for (const p of people) {
      const a = (p.ancestors ?? []).find((x) => x.depth === depth);
      if (!a) continue;
      const g = map.get(a.id) ?? { name: a.name, kind: a.kind, list: [] };
      g.list.push(p);
      map.set(a.id, g);
    }
    if (map.size > 1) {
      const kinds = new Set([...map.values()].map((g) => g.kind));
      return {
        label: kinds.size === 1 ? kindLabel([...kinds][0]) : 'group',
        rows: [...map.values()]
          .map((g) => ({ name: g.name, t: totalsOf(g.list) }))
          .sort((a, b) => b.t.activeSeconds - a.t.activeSeconds),
      };
    }
  }
  return { label: 'group', rows: [] };
}

function kindLabel(kind: string) {
  const labels = getBrand().levelLabels as Record<string, string> | undefined;
  return (labels?.[kind] ?? kind).toLowerCase();
}
