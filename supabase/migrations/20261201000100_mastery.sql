-- Mastery: a level for each skill, built from every answer someone gives.
--
-- One set of skills per site (skills). Each quiz question is tagged with one
-- skill (question_skills), from the question maker's lesson file or in the
-- course builder. Evidence is every first answer, with its date:
--   * the quiz after a video (quiz_answers, new here): weight 1, and only the
--     first time someone answers that question, so redoing a quiz you've just
--     seen the answers to can't pump a skill up;
--   * a 60-second drill (drill_answers, new here): weight 2;
--   * the quick check a few days later (retest_answers): weight 3, because
--     that proves it was remembered.
-- Older answers count for less (they halve in weight about every two months).
--
-- Levels: fewer than 3 answers is "not enough yet"; under 50% Learning; under
-- 80% Getting there; 80% or more Confident; Mastered once a quick check has
-- confirmed it in the last 90 days and it isn't fading. A skill is fading when
-- it hasn't been answered for 30 days, or the last 5 answers average under 60%.
--
-- Staff see levels only (my_mastery). Managers, viewers and admins see the
-- percentages for the people in their scope (skills_report).

-- --------------------------------------------------------------- skills
create table public.skills (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 80),
  description text check (description is null or length(description) <= 500),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);
create unique index skills_name_key on public.skills (lower(trim(name)));
alter table public.skills enable row level security;
create policy skills_select on public.skills for select to authenticated using (true);
create policy skills_write_admin on public.skills for all to authenticated
  using (public.app_role() = 'admin') with check (public.app_role() = 'admin');
grant select, insert, update, delete on public.skills to authenticated;

-- Which skill each question tests. Kept beside the quiz rather than inside it,
-- so an admin can re-tag a question without it going through question review.
create table public.question_skills (
  lesson_id   uuid not null references public.lessons (id) on delete cascade,
  question_id text not null check (length(question_id) between 1 and 100),
  skill_id    uuid not null references public.skills (id) on delete cascade,
  primary key (lesson_id, question_id)
);
create index question_skills_skill on public.question_skills (skill_id);
alter table public.question_skills enable row level security;
create policy question_skills_admin on public.question_skills for all to authenticated
  using (public.app_role() = 'admin') with check (public.app_role() = 'admin');
grant select, insert, update, delete on public.question_skills to authenticated;

-- ------------------------------------------------------- answer evidence
-- Quiz answers, first answer per question per attempt (attempt is
-- lesson_progress.quiz_attempts when the answer was given).
create table public.quiz_answers (
  user_id     uuid not null references public.users (id) on delete cascade,
  lesson_id   uuid not null references public.lessons (id) on delete cascade,
  attempt     integer not null check (attempt >= 0),
  question_id text not null check (length(question_id) between 1 and 100),
  chosen      integer not null check (chosen >= 0),
  correct     boolean not null,
  answered_at timestamptz not null default now(),
  primary key (user_id, lesson_id, attempt, question_id)
);
alter table public.quiz_answers enable row level security;
revoke all on public.quiz_answers from public, anon, authenticated;

-- Quick check answers gain the lesson and whether they were right, recorded at
-- the time (so a later edit to a question never rewrites history).
alter table public.retest_answers
  add column lesson_id uuid references public.lessons (id) on delete cascade,
  add column correct boolean;

update public.retest_answers a
   set lesson_id = x.lesson_id, correct = (a.chosen = x.correct_index)
  from (
    select ra.retest_id, ra.attempt, ra.question_id, l.id as lesson_id,
           (question ->> 'correct_index')::int as correct_index
    from public.retest_answers ra
    join public.retests r on r.id = ra.retest_id
    join public.modules rm on rm.id = r.module_id
    join public.modules m on m.course_id = rm.course_id
    join public.lessons l on l.module_id = m.id
    join public.quizzes qz on qz.lesson_id = l.id
    cross join lateral jsonb_array_elements(qz.questions) as question
    where question ->> 'id' = ra.question_id
  ) x
 where a.retest_id = x.retest_id and a.attempt = x.attempt and a.question_id = x.question_id;

-- 60-second drills: three questions on one skill.
create table public.drills (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users (id) on delete cascade,
  skill_id    uuid references public.skills (id) on delete set null,
  questions   jsonb not null,
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index drills_user on public.drills (user_id, created_at desc);
alter table public.drills enable row level security;
revoke all on public.drills from public, anon, authenticated;

create table public.drill_answers (
  drill_id    uuid not null references public.drills (id) on delete cascade,
  question_id text not null,
  lesson_id   uuid not null references public.lessons (id) on delete cascade,
  chosen      integer not null check (chosen >= 0),
  correct     boolean not null,
  answered_at timestamptz not null default now(),
  primary key (drill_id, question_id)
);
alter table public.drill_answers enable row level security;
revoke all on public.drill_answers from public, anon, authenticated;

-- --------------------------------------------- the quiz keeps first answers
create or replace function public.check_quiz_answer(p_lesson_id uuid, p_question_id text, p_chosen integer)
returns jsonb language plpgsql volatile security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  q jsonb;
  v_attempt int;
  v_correct_index int;
  v_stored int;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.users u where u.id = v_user and u.active) then
    raise exception 'user is not active';
  end if;

  select question, lp.quiz_attempts into q, v_attempt
  from public.lessons l
  join public.modules m on m.id = l.module_id
  join public.courses c on c.id = m.course_id
  join public.quizzes qz on qz.lesson_id = l.id
  join public.lesson_progress lp on lp.lesson_id = l.id and lp.user_id = v_user
  cross join lateral jsonb_array_elements(qz.questions) as qs(question)
  where l.id = p_lesson_id
    and c.published
    and public.user_sees_course(c.id)
    and lp.watched_at is not null
    and question ->> 'id' = p_question_id;

  if q is null then
    raise exception 'quiz not available: watch the lesson first';
  end if;
  if p_chosen is null or p_chosen < 0 or p_chosen >= jsonb_array_length(q -> 'options') then
    raise exception 'pick one of the answers';
  end if;

  v_correct_index := (q ->> 'correct_index')::int;
  insert into public.quiz_answers (user_id, lesson_id, attempt, question_id, chosen, correct)
  values (v_user, p_lesson_id, coalesce(v_attempt, 0), p_question_id, p_chosen, p_chosen = v_correct_index)
  on conflict (user_id, lesson_id, attempt, question_id) do nothing;

  select a.chosen into v_stored
  from public.quiz_answers a
  where a.user_id = v_user and a.lesson_id = p_lesson_id
    and a.attempt = coalesce(v_attempt, 0) and a.question_id = p_question_id;

  return jsonb_build_object(
    'id', q ->> 'id',
    'chosen', v_stored,
    'correct', v_stored = v_correct_index,
    'correct_index', v_correct_index,
    'explanation', q ->> 'explanation');
end;
$$;

-- record_quiz_attempt as before, plus: answers already checked one at a time
-- are the ones that count.
create or replace function public.record_quiz_attempt(
  p_lesson_id uuid,
  p_answers jsonb,
  p_retest_delay_days integer default 5
)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_module_id uuid;
  v_pass_mark numeric;
  v_questions jsonb;
  v_attempt int;
  v_total int;
  v_correct int := 0;
  v_score double precision;
  v_passed boolean;
  v_results jsonb := '[]'::jsonb;
  q jsonb;
  v_chosen int;
  v_correct_index int;
  v_is_correct boolean;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.users u where u.id = v_user and u.active) then
    raise exception 'user is not active';
  end if;

  select m.id, qz.pass_mark, qz.questions, lp.quiz_attempts
    into v_module_id, v_pass_mark, v_questions, v_attempt
  from public.lessons l
  join public.modules m on m.id = l.module_id
  join public.courses c on c.id = m.course_id
  join public.quizzes qz on qz.lesson_id = l.id
  join public.lesson_progress lp on lp.lesson_id = l.id and lp.user_id = v_user
  where l.id = p_lesson_id
    and c.published
    and public.user_sees_course(c.id)
    and lp.watched_at is not null;

  if v_module_id is null then
    raise exception 'quiz not available: watch the lesson first';
  end if;

  v_total := jsonb_array_length(v_questions);
  if v_total = 0 then
    raise exception 'quiz has no questions';
  end if;

  p_answers := coalesce(p_answers, '{}'::jsonb) || coalesce(
    (select jsonb_object_agg(a.question_id, a.chosen)
       from public.quiz_answers a
      where a.user_id = v_user and a.lesson_id = p_lesson_id and a.attempt = coalesce(v_attempt, 0)),
    '{}'::jsonb);

  for q in select * from jsonb_array_elements(v_questions)
  loop
    v_correct_index := (q ->> 'correct_index')::int;
    v_chosen := nullif(p_answers ->> (q ->> 'id'), '')::int;
    v_is_correct := v_chosen is not null and v_chosen = v_correct_index;
    if v_is_correct then
      v_correct := v_correct + 1;
    end if;
    v_results := v_results || jsonb_build_object(
      'id', q ->> 'id', 'chosen', v_chosen, 'correct_index', v_correct_index,
      'correct', v_is_correct, 'explanation', q ->> 'explanation');
  end loop;

  v_score := v_correct::double precision / v_total;
  v_passed := v_score >= v_pass_mark;

  insert into public.lesson_progress as lp (user_id, lesson_id, watch_pct,
                                            quiz_score, quiz_attempts, quiz_passed_at)
  values (v_user, p_lesson_id, 0, v_score, 1, case when v_passed then now() end)
  on conflict (user_id, lesson_id) do update
    set quiz_score     = greatest(coalesce(lp.quiz_score, 0), excluded.quiz_score),
        quiz_attempts  = lp.quiz_attempts + 1,
        quiz_passed_at = coalesce(lp.quiz_passed_at, case when v_passed then now() end);

  if v_passed and public.module_is_complete(v_user, v_module_id) then
    insert into public.retests (user_id, module_id, due_at, status)
    values (v_user, v_module_id, now() + make_interval(days => p_retest_delay_days), 'pending')
    on conflict (user_id, module_id) do nothing;
  end if;

  return jsonb_build_object('score', v_score, 'correct_count', v_correct, 'total', v_total,
                            'pass_mark', v_pass_mark, 'passed', v_passed, 'results', v_results);
end;
$$;

-- ------------------------------ the quick check records lesson and result
create or replace function public.check_retest_answer(
  p_retest_id uuid,
  p_question_id text,
  p_chosen integer,
  p_max_cycles integer default 3
)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_module_id uuid;
  v_course_id uuid;
  v_status text;
  v_due timestamptz;
  v_attempts int;
  v_stored int;
  rec record;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.users u where u.id = v_user and u.active) then
    raise exception 'user is not active';
  end if;

  select r.module_id, r.status, r.due_at, r.attempts
    into v_module_id, v_status, v_due, v_attempts
  from public.retests r
  where r.id = p_retest_id and r.user_id = v_user;

  if v_module_id is null or v_status = 'passed' or v_attempts >= p_max_cycles or v_due > now() then
    raise exception 'this check is not available';
  end if;

  select m.course_id into v_course_id from public.modules m where m.id = v_module_id;

  select question -> 'options' as options,
         (question ->> 'correct_index')::int as correct_index,
         question ->> 'explanation' as explanation,
         l.id as lesson_id,
         l.title as lesson_title
    into rec
  from public.lessons l
  join public.quizzes qz on qz.lesson_id = l.id
  join public.modules m on m.id = l.module_id
  cross join lateral jsonb_array_elements(qz.questions) as question
  where m.course_id = v_course_id
    and question ->> 'id' = p_question_id
  limit 1;

  if rec.lesson_id is null then
    raise exception 'question not found';
  end if;
  if p_chosen is null or p_chosen < 0 or p_chosen >= jsonb_array_length(rec.options) then
    raise exception 'pick one of the answers';
  end if;

  insert into public.retest_answers (retest_id, attempt, question_id, chosen, lesson_id, correct)
  values (p_retest_id, v_attempts, p_question_id, p_chosen, rec.lesson_id, p_chosen = rec.correct_index)
  on conflict (retest_id, attempt, question_id) do nothing;

  select a.chosen into v_stored
  from public.retest_answers a
  where a.retest_id = p_retest_id and a.attempt = v_attempts and a.question_id = p_question_id;

  return jsonb_build_object(
    'id', p_question_id,
    'chosen', v_stored,
    'correct', v_stored = rec.correct_index,
    'correct_index', rec.correct_index,
    'explanation', rec.explanation,
    'lesson_id', rec.lesson_id,
    'lesson_title', rec.lesson_title);
end;
$$;

-- ------------------------------------------------------------- scoring
-- Every tagged answer for one person, with its weight. Internal.
create function public._skill_evidence(p_user uuid)
returns table (skill_id uuid, correct boolean, weight double precision, answered_at timestamptz, source text)
language sql stable security definer set search_path = public as
$$
  with ev as (
    -- Quiz: only the first time this person answered each question.
    select distinct on (qa.lesson_id, qa.question_id)
           qa.lesson_id, qa.question_id, qa.correct, qa.answered_at, 1.0::double precision as w, 'quiz'::text as src
    from public.quiz_answers qa
    where qa.user_id = p_user
    order by qa.lesson_id, qa.question_id, qa.answered_at
  ), all_ev as (
    select * from ev
    union all
    select da.lesson_id, da.question_id, da.correct, da.answered_at, 2.0, 'drill'
    from public.drill_answers da
    join public.drills d on d.id = da.drill_id
    where d.user_id = p_user
    union all
    select ra.lesson_id, ra.question_id, ra.correct, ra.answered_at, 3.0, 'check'
    from public.retest_answers ra
    join public.retests r on r.id = ra.retest_id
    where r.user_id = p_user and ra.lesson_id is not null and ra.correct is not null
  )
  select qs.skill_id, e.correct,
         e.w * power(0.5, greatest(extract(epoch from (now() - e.answered_at)) / 86400.0, 0) / 60.0),
         e.answered_at, e.src
  from all_ev e
  join public.question_skills qs on qs.lesson_id = e.lesson_id and qs.question_id = e.question_id
$$;

-- One row per skill this person has answered. Internal.
create function public._skill_mastery(p_user uuid)
returns table (skill_id uuid, skill_name text, sort_order integer, answers integer, pct integer,
               recent_pct integer, last_at timestamptz, confirmed boolean, level text, fading boolean)
language sql stable security definer set search_path = public as
$$
  with e as (select * from public._skill_evidence(p_user)),
  agg as (
    select e.skill_id, count(*)::int as n,
           sum(e.weight * e.correct::int) / nullif(sum(e.weight), 0) as score,
           max(e.answered_at) as last_at,
           bool_or(e.source = 'check' and e.correct and e.answered_at > now() - interval '90 days') as confirmed
    from e group by e.skill_id
  ),
  recent as (
    select x.skill_id, avg(x.correct::int) as r
    from (select e.skill_id, e.correct,
                 row_number() over (partition by e.skill_id order by e.answered_at desc) as rn
          from e) x
    where x.rn <= 5
    group by x.skill_id
  ),
  scored as (
    select s.id, s.name, s.sort_order, a.n, a.score, rc.r, a.last_at, coalesce(a.confirmed, false) as confirmed,
           a.n >= 3 and (a.last_at < now() - interval '30 days' or rc.r < 0.6) as fading
    from public.skills s
    join agg a on a.skill_id = s.id
    left join recent rc on rc.skill_id = s.id
  )
  select id, name, sort_order, n, round((score * 100)::numeric)::int, round((r * 100)::numeric)::int, last_at, confirmed,
         case
           when n < 3 then 'not_enough'
           when score < 0.5 then 'learning'
           when score < 0.8 then 'getting_there'
           when confirmed and not fading then 'mastered'
           else 'confident'
         end,
         fading
  from scored
$$;

revoke all on function public._skill_evidence(uuid) from public, anon, authenticated;
revoke all on function public._skill_mastery(uuid) from public, anon, authenticated;

-- The level name for a score, shared by the overall level.
create function public._mastery_level(p_score double precision, p_answers integer, p_confirmed boolean)
returns text language sql immutable set search_path = public as
$$
  select case
    when p_answers is null or p_answers < 3 or p_score is null then 'not_enough'
    when p_score < 0.5 then 'learning'
    when p_score < 0.8 then 'getting_there'
    when p_confirmed then 'mastered'
    else 'confident'
  end
$$;
revoke all on function public._mastery_level(double precision, integer, boolean) from public, anon, authenticated;

-- Staff: my levels (no percentages).
create function public.my_mastery()
returns jsonb language plpgsql stable security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_skills jsonb;
  v_overall text;
  v_drills_today int;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'skill_id', m.skill_id, 'name', m.skill_name, 'level', m.level, 'fading', m.fading)
           order by m.sort_order, m.skill_name), '[]'::jsonb),
         public._mastery_level(
           avg(m.pct / 100.0) filter (where m.level <> 'not_enough'),
           count(*) filter (where m.level <> 'not_enough')::int * 3,
           coalesce(bool_and(m.level = 'mastered') filter (where m.level <> 'not_enough'), false))
    into v_skills, v_overall
  from public._skill_mastery(v_user) m;

  select count(*)::int into v_drills_today
  from public.drills d
  where d.user_id = v_user
    and (d.created_at at time zone 'Australia/Sydney')::date = (now() at time zone 'Australia/Sydney')::date;

  return jsonb_build_object('overall', v_overall, 'skills', v_skills, 'drills_today', v_drills_today);
end;
$$;

-- Managers, viewers and admins: percentages for everyone in their scope.
create function public.skills_report()
returns table (user_id uuid, full_name text, email text, unit_id uuid, unit_name text, ancestors jsonb,
               skill_id uuid, skill_name text, answers integer, pct integer, level text, fading boolean)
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
    select u.id, u.full_name, u.email, u.unit_id, u.unit_name, u.ancestors,
           m.skill_id, m.skill_name, m.answers, m.pct, m.level, m.fading
    from public.users_in_scope_of(auth.uid()) u
    cross join lateral public._skill_mastery(u.id) m;
end;
$$;

-- --------------------------------------------------------------- drills
-- Three questions on the skill that most needs it, from lessons this person
-- has already done. Up to three drills a day; an unfinished one is picked up
-- again rather than starting a fresh one.
create function public.build_my_drill(p_per_day integer default 3)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_drill public.drills;
  v_skill uuid;
  v_skill_name text;
  v_questions jsonb;
  v_answered jsonb;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.users u where u.id = v_user and u.active) then
    raise exception 'user is not active';
  end if;

  -- Carry on with today's unfinished drill.
  select * into v_drill from public.drills d
  where d.user_id = v_user and d.finished_at is null and d.created_at > now() - interval '12 hours'
  order by d.created_at desc limit 1;

  if v_drill.id is null then
    if (select count(*) from public.drills d
        where d.user_id = v_user
          and (d.created_at at time zone 'Australia/Sydney')::date = (now() at time zone 'Australia/Sydney')::date)
       >= greatest(p_per_day, 1) then
      return jsonb_build_object('valid', false, 'reason', 'daily_limit');
    end if;

    -- Questions this person can be drilled on: tagged, from lessons they have
    -- watched or passed, in courses still published and assigned to them.
    create temporary table if not exists _drill_pool (skill_id uuid, q jsonb) on commit drop;
    truncate _drill_pool;
    insert into _drill_pool
    select qs.skill_id,
           jsonb_build_object('id', question ->> 'id', 'text', question ->> 'text',
                              'options', question -> 'options', 'lesson_id', l.id)
    from public.lesson_progress lp
    join public.lessons l on l.id = lp.lesson_id
    join public.modules m on m.id = l.module_id
    join public.courses c on c.id = m.course_id
    join public.quizzes qz on qz.lesson_id = l.id
    cross join lateral jsonb_array_elements(qz.questions) as question
    join public.question_skills qs on qs.lesson_id = l.id and qs.question_id = question ->> 'id'
    where lp.user_id = v_user
      and (lp.watched_at is not null or lp.quiz_passed_at is not null)
      and c.published
      and public.user_sees_course(c.id);

    if not exists (select 1 from _drill_pool) then
      return jsonb_build_object('valid', false, 'reason', 'nothing_yet');
    end if;

    -- The skill that most needs it: fading first, then the lowest score, then
    -- skills not answered yet.
    select p.skill_id into v_skill
    from (select distinct skill_id from _drill_pool) p
    left join public._skill_mastery(v_user) sm on sm.skill_id = p.skill_id
    order by coalesce(sm.fading, false) desc, coalesce(sm.pct, -1) asc, random()
    limit 1;

    select coalesce(jsonb_agg(x.q), '[]'::jsonb) into v_questions
    from (select q from _drill_pool where skill_id = v_skill order by random() limit 3) x;

    insert into public.drills (user_id, skill_id, questions)
    values (v_user, v_skill, v_questions)
    returning * into v_drill;
  end if;

  select s.name into v_skill_name from public.skills s where s.id = v_drill.skill_id;
  select coalesce(jsonb_object_agg(a.question_id, jsonb_build_object(
           'chosen', a.chosen, 'correct', a.correct)), '{}'::jsonb)
    into v_answered
  from public.drill_answers a where a.drill_id = v_drill.id;

  return jsonb_build_object('valid', true, 'drill_id', v_drill.id, 'skill_name', v_skill_name,
                            'questions', v_drill.questions, 'answered', v_answered);
end;
$$;

create function public.check_drill_answer(p_drill_id uuid, p_question_id text, p_chosen integer)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_drill public.drills;
  v_lesson uuid;
  q jsonb;
  v_correct_index int;
  v_stored int;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  select * into v_drill from public.drills d where d.id = p_drill_id and d.user_id = v_user;
  if v_drill.id is null or v_drill.finished_at is not null then
    raise exception 'this drill is not available';
  end if;

  select (x ->> 'lesson_id')::uuid into v_lesson
  from jsonb_array_elements(v_drill.questions) x
  where x ->> 'id' = p_question_id
  limit 1;
  if v_lesson is null then
    raise exception 'question not found';
  end if;

  select question into q
  from public.quizzes qz
  cross join lateral jsonb_array_elements(qz.questions) as question
  where qz.lesson_id = v_lesson and question ->> 'id' = p_question_id
  limit 1;
  if q is null then
    raise exception 'question not found';
  end if;
  if p_chosen is null or p_chosen < 0 or p_chosen >= jsonb_array_length(q -> 'options') then
    raise exception 'pick one of the answers';
  end if;

  v_correct_index := (q ->> 'correct_index')::int;
  insert into public.drill_answers (drill_id, question_id, lesson_id, chosen, correct)
  values (p_drill_id, p_question_id, v_lesson, p_chosen, p_chosen = v_correct_index)
  on conflict (drill_id, question_id) do nothing;

  select a.chosen into v_stored from public.drill_answers a
  where a.drill_id = p_drill_id and a.question_id = p_question_id;

  return jsonb_build_object('id', p_question_id, 'chosen', v_stored, 'correct', v_stored = v_correct_index,
                            'correct_index', v_correct_index, 'explanation', q ->> 'explanation');
end;
$$;

create function public.finish_my_drill(p_drill_id uuid)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_drill public.drills;
  v_right int;
  v_total int;
  v_level text;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  select * into v_drill from public.drills d where d.id = p_drill_id and d.user_id = v_user for update;
  if v_drill.id is null then
    raise exception 'this drill is not available';
  end if;
  update public.drills set finished_at = coalesce(finished_at, now()) where id = p_drill_id;

  select count(*) filter (where correct)::int, count(*)::int into v_right, v_total
  from public.drill_answers where drill_id = p_drill_id;
  select m.level into v_level from public._skill_mastery(v_user) m where m.skill_id = v_drill.skill_id;

  return jsonb_build_object('correct_count', v_right, 'total', v_total,
                            'skill_name', (select name from public.skills where id = v_drill.skill_id),
                            'level', coalesce(v_level, 'not_enough'));
end;
$$;

revoke all on function public.my_mastery() from public, anon;
revoke all on function public.skills_report() from public, anon;
revoke all on function public.build_my_drill(integer) from public, anon;
revoke all on function public.check_drill_answer(uuid, text, integer) from public, anon;
revoke all on function public.finish_my_drill(uuid) from public, anon;
grant execute on function public.my_mastery() to authenticated;
grant execute on function public.skills_report() to authenticated;
grant execute on function public.build_my_drill(integer) to authenticated;
grant execute on function public.check_drill_answer(uuid, text, integer) to authenticated;
grant execute on function public.finish_my_drill(uuid) to authenticated;
