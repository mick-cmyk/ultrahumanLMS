-- Activity tracking and the Impact report (28 Dec 2026).
--
-- Answers, watching, quizzes, drills and quick checks were already recorded.
-- This adds what the site didn't keep: visits and time.
--
--   page_views     one row per page opened: the kind of page only
--                  ('/lessons/[id]', plus the id), never a query string, a
--                  search or anything typed; phone or computer.
--   activity_days  one row per person per day (Sydney): pages opened, active
--                  seconds (page in view and in use, counted in 30-second
--                  beats), first and last time seen.
--   video_days     one row per person, lesson and day: seconds of video
--                  actually played (rewatching counts here; the watch % that
--                  unlocks the quiz still counts each second once).
--
-- Everything goes in through track_activity, as the signed-in person, rate
-- limited. Nobody reads the tables directly: the impact_* functions return
-- figures for the people in the caller's scope (admins everyone; managers
-- and viewers their branch), like skills_report. Staff get nothing back.
-- Rows go when the person is deleted (seed:purge clears demo staff).

create table public.page_views (
  id      bigint generated always as identity primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  at      timestamptz not null default now(),
  page    text not null check (page ~ '^/[a-z0-9/_\[\]-]{0,80}$'),
  ref_id  uuid,
  mobile  boolean not null default false
);
create index page_views_user_at on public.page_views (user_id, at);
create index page_views_at on public.page_views (at);

create table public.activity_days (
  user_id        uuid not null references public.users (id) on delete cascade,
  day            date not null,
  page_views     integer not null default 0,
  mobile_views   integer not null default 0,
  active_seconds integer not null default 0,
  first_at       timestamptz not null default now(),
  last_at        timestamptz not null default now(),
  primary key (user_id, day)
);
create index activity_days_day on public.activity_days (day);

create table public.video_days (
  user_id   uuid not null references public.users (id) on delete cascade,
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  day       date not null,
  seconds   integer not null default 0,
  primary key (user_id, lesson_id, day)
);
create index video_days_day on public.video_days (day);

alter table public.page_views enable row level security;
alter table public.activity_days enable row level security;
alter table public.video_days enable row level security;
revoke all on public.page_views, public.activity_days, public.video_days from public, anon, authenticated;

-- Today in Sydney, the day everything is counted against.
create function public._sydney_day(p_at timestamptz default now())
returns date language sql stable set search_path = public as
$$ select (p_at at time zone 'Australia/Sydney')::date $$;
revoke all on function public._sydney_day(timestamptz) from public, anon, authenticated;

-- ------------------------------------------------------------- collecting
--   page   p_page '/lessons/[id]', p_ref the id, p_mobile
--   active p_seconds (1 to 60) of the page in view and in use
--   video  p_ref the lesson, p_seconds (1 to 60) of video played
-- Returns nothing useful; a caller over the limit is quietly ignored.
create function public.track_activity(p_kind text, p_page text default null, p_ref uuid default null,
                                      p_seconds integer default null, p_mobile boolean default false)
returns void language plpgsql security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_day date := public._sydney_day();
  v_secs int := least(greatest(coalesce(p_seconds, 0), 0), 60);
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.users u where u.id = v_user and u.active) then
    return;
  end if;
  if not public.hit_rate_limit('track:' || v_user::text, 120, 60) then
    return;
  end if;

  if p_kind = 'page' then
    if p_page is null or p_page !~ '^/[a-z0-9/_\[\]-]{0,80}$' then
      raise exception 'invalid page';
    end if;
    insert into public.page_views (user_id, page, ref_id, mobile)
    values (v_user, p_page, p_ref, coalesce(p_mobile, false));
    insert into public.activity_days as a (user_id, day, page_views, mobile_views)
    values (v_user, v_day, 1, case when p_mobile then 1 else 0 end)
    on conflict (user_id, day) do update
      set page_views = a.page_views + 1,
          mobile_views = a.mobile_views + case when p_mobile then 1 else 0 end,
          last_at = now();
  elsif p_kind = 'active' then
    if v_secs = 0 then
      return;
    end if;
    insert into public.activity_days as a (user_id, day, active_seconds)
    values (v_user, v_day, v_secs)
    on conflict (user_id, day) do update
      set active_seconds = least(a.active_seconds + v_secs, 86400), last_at = now();
  elsif p_kind = 'video' then
    if v_secs = 0 or p_ref is null or not exists (select 1 from public.lessons l where l.id = p_ref) then
      return;
    end if;
    insert into public.video_days as v (user_id, lesson_id, day, seconds)
    values (v_user, p_ref, v_day, v_secs)
    on conflict (user_id, lesson_id, day) do update
      set seconds = least(v.seconds + v_secs, 86400);
  else
    raise exception 'invalid kind';
  end if;
end;
$$;
revoke all on function public.track_activity(text, text, uuid, integer, boolean) from public, anon;
grant execute on function public.track_activity(text, text, uuid, integer, boolean) to authenticated;

-- --------------------------------------------------------------- reporting
-- The people the caller may report on, or an error for staff. Internal.
create function public._impact_scope()
returns table (id uuid, full_name text, email text, unit_id uuid, unit_name text, ancestors jsonb)
language plpgsql stable security definer set search_path = public as
$$
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;
  if public.app_role() not in ('manager', 'viewer', 'admin') then
    raise exception 'not allowed';
  end if;
  return query
    select s.id, s.full_name, s.email, s.unit_id, s.unit_name, s.ancestors
    from public.users_in_scope_of(auth.uid()) s;
end;
$$;
revoke all on function public._impact_scope() from public, anon, authenticated;

-- One row per person in scope, for the period p_from to p_to (Sydney dates,
-- both included). Learning figures use first answers only, as everywhere.
--   recovered = questions they got wrong first time in a quiz, then got
--   right later in a drill or quick check (in the period): learning that stuck.
create function public.impact_people(p_from date, p_to date)
returns table (user_id uuid, full_name text, email text, unit_name text, ancestors jsonb,
               first_seen date, last_seen date, active_days integer, page_views integer,
               mobile_views integer, active_seconds integer, video_seconds integer,
               lessons_watched integer, quizzes_passed integer,
               quiz_answers integer, quiz_correct integer,
               drill_answers integer, drill_correct integer, drills integer,
               check_answers integer, check_correct integer,
               checks_taken integer, checks_passed integer, checks_passed_first integer,
               missed integer, recovered integer)
language sql stable security definer set search_path = public as
$$
  with sc as (select * from public._impact_scope()),
  win as (select p_from as d0, p_to as d1,
                 (p_from::timestamp at time zone 'Australia/Sydney') as t0,
                 ((p_to + 1)::timestamp at time zone 'Australia/Sydney') as t1),
  ad as (
    select a.user_id, count(*)::int as days, sum(a.page_views)::int as pv, sum(a.mobile_views)::int as mv,
           sum(a.active_seconds)::int as secs
    from public.activity_days a, win
    where a.day between win.d0 and win.d1
    group by a.user_id
  ),
  seen as (
    select a.user_id, min(a.day) as first_day, max(a.day) as last_day
    from public.activity_days a group by a.user_id
  ),
  vd as (
    select v.user_id, sum(v.seconds)::int as secs
    from public.video_days v, win where v.day between win.d0 and win.d1
    group by v.user_id
  ),
  lp as (
    select p.user_id,
           count(*) filter (where p.watched_at >= win.t0 and p.watched_at < win.t1)::int as watched,
           count(*) filter (where p.quiz_passed_at >= win.t0 and p.quiz_passed_at < win.t1)::int as passed
    from public.lesson_progress p, win
    group by p.user_id
  ),
  qf as (
    select distinct on (qa.user_id, qa.lesson_id, qa.question_id)
           qa.user_id, qa.lesson_id, qa.question_id, qa.correct, qa.answered_at
    from public.quiz_answers qa
    order by qa.user_id, qa.lesson_id, qa.question_id, qa.answered_at, qa.attempt
  ),
  qa as (
    select qf.user_id, count(*)::int as n, count(*) filter (where qf.correct)::int as ok
    from qf, win where qf.answered_at >= win.t0 and qf.answered_at < win.t1
    group by qf.user_id
  ),
  da as (
    select d.user_id, count(*)::int as n, count(*) filter (where x.correct)::int as ok,
           count(distinct d.id)::int as drills
    from public.drill_answers x join public.drills d on d.id = x.drill_id, win
    where x.answered_at >= win.t0 and x.answered_at < win.t1
    group by d.user_id
  ),
  ca as (
    select r.user_id, count(*)::int as n, count(*) filter (where x.correct)::int as ok,
           count(distinct (x.retest_id, x.attempt))::int as taken
    from public.retest_answers x join public.retests r on r.id = x.retest_id, win
    where x.answered_at >= win.t0 and x.answered_at < win.t1 and x.correct is not null
    group by r.user_id
  ),
  rt as (
    select r.user_id,
           count(*) filter (where r.passed_at >= win.t0 and r.passed_at < win.t1)::int as passed,
           count(*) filter (where r.passed_at >= win.t0 and r.passed_at < win.t1 and r.attempts <= 1)::int as passed_first
    from public.retests r, win
    group by r.user_id
  ),
  later as (
    select d.user_id, x.lesson_id, x.question_id, x.answered_at
    from public.drill_answers x join public.drills d on d.id = x.drill_id where x.correct
    union all
    select r.user_id, x.lesson_id, x.question_id, x.answered_at
    from public.retest_answers x join public.retests r on r.id = x.retest_id
    where x.correct and x.lesson_id is not null
  ),
  rec as (
    select qf.user_id,
           count(*)::int as missed,
           count(*) filter (where exists (
             select 1 from later l, win
             where l.user_id = qf.user_id and l.lesson_id = qf.lesson_id and l.question_id = qf.question_id
               and l.answered_at > qf.answered_at and l.answered_at >= win.t0 and l.answered_at < win.t1))::int as recovered
    from qf
    where not qf.correct
    group by qf.user_id
  )
  select sc.id, sc.full_name, sc.email, sc.unit_name, sc.ancestors,
         seen.first_day, seen.last_day,
         coalesce(ad.days, 0), coalesce(ad.pv, 0), coalesce(ad.mv, 0), coalesce(ad.secs, 0),
         coalesce(vd.secs, 0),
         coalesce(lp.watched, 0), coalesce(lp.passed, 0),
         coalesce(qa.n, 0), coalesce(qa.ok, 0),
         coalesce(da.n, 0), coalesce(da.ok, 0), coalesce(da.drills, 0),
         coalesce(ca.n, 0), coalesce(ca.ok, 0),
         coalesce(ca.taken, 0), coalesce(rt.passed, 0), coalesce(rt.passed_first, 0),
         coalesce(rec.missed, 0), coalesce(rec.recovered, 0)
  from sc
  left join ad on ad.user_id = sc.id
  left join seen on seen.user_id = sc.id
  left join vd on vd.user_id = sc.id
  left join lp on lp.user_id = sc.id
  left join qa on qa.user_id = sc.id
  left join da on da.user_id = sc.id
  left join ca on ca.user_id = sc.id
  left join rt on rt.user_id = sc.id
  left join rec on rec.user_id = sc.id
$$;

-- Week by week (Monday starts, Sydney), the last p_weeks weeks including this
-- one, for the people in scope.
create function public.impact_weeks(p_weeks integer default 12)
returns table (week_start date, active_people integer, page_views integer, active_seconds integer,
               video_seconds integer, lessons_watched integer, answers integer, correct integer,
               checks_passed integer, drills integer)
language sql stable security definer set search_path = public as
$$
  with sc as (select id from public._impact_scope()),
  weeks as (
    select (date_trunc('week', public._sydney_day()::timestamp)::date - 7 * g)::date as w
    from generate_series(0, least(greatest(coalesce(p_weeks, 12), 1), 104) - 1) g
  ),
  ad as (
    select date_trunc('week', a.day::timestamp)::date as w, count(distinct a.user_id)::int as people,
           sum(a.page_views)::int as pv, sum(a.active_seconds)::int as secs
    from public.activity_days a join sc on sc.id = a.user_id group by 1
  ),
  vd as (
    select date_trunc('week', v.day::timestamp)::date as w, sum(v.seconds)::int as secs
    from public.video_days v join sc on sc.id = v.user_id group by 1
  ),
  lw as (
    select date_trunc('week', public._sydney_day(p.watched_at)::timestamp)::date as w, count(*)::int as n
    from public.lesson_progress p join sc on sc.id = p.user_id where p.watched_at is not null group by 1
  ),
  ans as (
    select date_trunc('week', public._sydney_day(x.answered_at)::timestamp)::date as w,
           count(*)::int as n, count(*) filter (where x.correct)::int as ok
    from (
      select distinct on (qa.user_id, qa.lesson_id, qa.question_id) qa.user_id, qa.answered_at, qa.correct
      from public.quiz_answers qa join sc on sc.id = qa.user_id
      order by qa.user_id, qa.lesson_id, qa.question_id, qa.answered_at, qa.attempt
    ) x group by 1
  ),
  oth as (
    select date_trunc('week', public._sydney_day(x.answered_at)::timestamp)::date as w,
           count(*)::int as n, count(*) filter (where x.correct)::int as ok
    from (
      select da.answered_at, da.correct from public.drill_answers da join public.drills d on d.id = da.drill_id join sc on sc.id = d.user_id
      union all
      select ra.answered_at, ra.correct from public.retest_answers ra join public.retests r on r.id = ra.retest_id join sc on sc.id = r.user_id
      where ra.correct is not null
    ) x group by 1
  ),
  cp as (
    select date_trunc('week', public._sydney_day(r.passed_at)::timestamp)::date as w, count(*)::int as n
    from public.retests r join sc on sc.id = r.user_id where r.passed_at is not null group by 1
  ),
  dr as (
    select date_trunc('week', public._sydney_day(d.finished_at)::timestamp)::date as w, count(*)::int as n
    from public.drills d join sc on sc.id = d.user_id where d.finished_at is not null group by 1
  )
  select weeks.w, coalesce(ad.people, 0), coalesce(ad.pv, 0), coalesce(ad.secs, 0), coalesce(vd.secs, 0),
         coalesce(lw.n, 0), coalesce(ans.n, 0) + coalesce(oth.n, 0), coalesce(ans.ok, 0) + coalesce(oth.ok, 0),
         coalesce(cp.n, 0), coalesce(dr.n, 0)
  from weeks
  left join ad on ad.w = weeks.w
  left join vd on vd.w = weeks.w
  left join lw on lw.w = weeks.w
  left join ans on ans.w = weeks.w
  left join oth on oth.w = weeks.w
  left join cp on cp.w = weeks.w
  left join dr on dr.w = weeks.w
  order by weeks.w
$$;

-- When people use it: pages opened by day of week (1 Monday to 7 Sunday) and
-- hour (Sydney), for the people in scope.
create function public.impact_hours(p_from date, p_to date)
returns table (dow integer, hour integer, views integer)
language sql stable security definer set search_path = public as
$$
  with sc as (select id from public._impact_scope())
  select extract(isodow from v.at at time zone 'Australia/Sydney')::int,
         extract(hour from v.at at time zone 'Australia/Sydney')::int,
         count(*)::int
  from public.page_views v join sc on sc.id = v.user_id
  where public._sydney_day(v.at) between p_from and p_to
  group by 1, 2
$$;

-- Each lesson: how many people opened it, finished the video, minutes of
-- video played, and first-try % on its questions, for the people in scope.
create function public.impact_lessons(p_from date, p_to date)
returns table (course_title text, lesson_id uuid, lesson_title text, viewers integer, views integer,
               watched integer, video_seconds integer, answers integer, correct integer)
language sql stable security definer set search_path = public as
$$
  with sc as (select id from public._impact_scope()),
  win as (select (p_from::timestamp at time zone 'Australia/Sydney') as t0,
                 ((p_to + 1)::timestamp at time zone 'Australia/Sydney') as t1),
  pv as (
    select v.ref_id as lesson_id, count(distinct v.user_id)::int as viewers, count(*)::int as views
    from public.page_views v join sc on sc.id = v.user_id, win
    where v.page = '/lessons/[id]' and v.at >= win.t0 and v.at < win.t1
    group by v.ref_id
  ),
  wt as (
    select p.lesson_id, count(*)::int as n
    from public.lesson_progress p join sc on sc.id = p.user_id, win
    where p.watched_at >= win.t0 and p.watched_at < win.t1
    group by p.lesson_id
  ),
  vd as (
    select v.lesson_id, sum(v.seconds)::int as secs
    from public.video_days v join sc on sc.id = v.user_id
    where v.day between p_from and p_to
    group by v.lesson_id
  ),
  qf as (
    select distinct on (qa.user_id, qa.lesson_id, qa.question_id) qa.lesson_id, qa.correct, qa.answered_at
    from public.quiz_answers qa join sc on sc.id = qa.user_id
    order by qa.user_id, qa.lesson_id, qa.question_id, qa.answered_at, qa.attempt
  ),
  qs as (
    select qf.lesson_id, count(*)::int as n, count(*) filter (where qf.correct)::int as ok
    from qf, win where qf.answered_at >= win.t0 and qf.answered_at < win.t1
    group by qf.lesson_id
  )
  select c.title, l.id, l.title, coalesce(pv.viewers, 0), coalesce(pv.views, 0), coalesce(wt.n, 0),
         coalesce(vd.secs, 0), coalesce(qs.n, 0), coalesce(qs.ok, 0)
  from public.lessons l
  join public.modules m on m.id = l.module_id
  join public.courses c on c.id = m.course_id
  left join pv on pv.lesson_id = l.id
  left join wt on wt.lesson_id = l.id
  left join vd on vd.lesson_id = l.id
  left join qs on qs.lesson_id = l.id
  where c.published
  order by c.title, m.sort_order, l.sort_order
$$;

revoke all on function public.impact_people(date, date) from public, anon;
revoke all on function public.impact_weeks(integer) from public, anon;
revoke all on function public.impact_hours(date, date) from public, anon;
revoke all on function public.impact_lessons(date, date) from public, anon;
grant execute on function public.impact_people(date, date) to authenticated;
grant execute on function public.impact_weeks(integer) to authenticated;
grant execute on function public.impact_hours(date, date) to authenticated;
grant execute on function public.impact_lessons(date, date) to authenticated;

-- The demo seed (npm run seed:activity) writes history with the service role.
grant all on public.page_views, public.activity_days, public.video_days to service_role;
