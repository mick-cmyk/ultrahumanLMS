-- Quiz practice (handover 9 Dec 2026): bring missed questions back, one hint
-- and one retry, and a first-try score for every question.
--
--   1. An optional hand-written `hint` on each question (up to 300 characters).
--   2. The quiz after a video and the 60-second drill: a wrong first answer
--      gets one hint and one more try before the answer is shown. The hint is
--      the written one if there is one, otherwise one wrong answer they didn't
--      pick is crossed out. A retry is only offered when it still leaves a
--      real choice (at least two answers to pick from): a written hint needs 3
--      or more answers, a cross-out 4 or more. Otherwise the answer is shown
--      straight away, as before. The quick check stays one try: it is the
--      proof that it was remembered.
--      Only the first answer counts, as before. The retry is kept beside it
--      (retry_chosen, retry_correct) for reporting and counts for nothing.
--   3. Missed questions come back: first in the next drill (within its skill)
--      and first in the quick check for that module.
--   4. question_first_try_report: each question's first-try % across the
--      people in the caller's scope, like skills_report.

-- ------------------------------------------------------------ 1. hint
create or replace function public.quiz_questions_problem(p_questions jsonb)
returns text language plpgsql immutable set search_path = public as
$$
declare
  q jsonb;
  n int := 0;
  v_opts int;
  v_idx int;
  v_ids text[] := '{}';
begin
  if p_questions is null or jsonb_typeof(p_questions) <> 'array' then
    return 'questions must be a list';
  end if;
  for q in select * from jsonb_array_elements(p_questions) loop
    n := n + 1;
    if jsonb_typeof(q) is distinct from 'object' then
      return format('question %s is not an object', n);
    end if;
    if jsonb_typeof(q -> 'id') is distinct from 'string' or length(trim(q ->> 'id')) = 0 then
      return format('question %s has no id', n);
    end if;
    if (q ->> 'id') = any (v_ids) then
      return format('question %s repeats the id %s', n, q ->> 'id');
    end if;
    v_ids := v_ids || (q ->> 'id');
    if jsonb_typeof(q -> 'text') is distinct from 'string' or length(trim(q ->> 'text')) = 0 then
      return format('question %s has no text', n);
    end if;
    if jsonb_typeof(q -> 'options') is distinct from 'array' then
      return format('question %s has no answers', n);
    end if;
    v_opts := jsonb_array_length(q -> 'options');
    if v_opts < 2 or v_opts > 6 then
      return format('question %s needs 2 to 6 answers', n);
    end if;
    if exists (select 1 from jsonb_array_elements(q -> 'options') o
               where jsonb_typeof(o) is distinct from 'string' or length(trim(o #>> '{}')) = 0) then
      return format('question %s has a blank answer', n);
    end if;
    if jsonb_typeof(q -> 'correct_index') is distinct from 'number' then
      return format('question %s has no correct answer', n);
    end if;
    v_idx := (q ->> 'correct_index')::numeric::int;
    if (q ->> 'correct_index')::numeric <> v_idx or v_idx < 0 or v_idx >= v_opts then
      return format('question %s points at an answer that does not exist', n);
    end if;
    if q ? 'explanation' and jsonb_typeof(q -> 'explanation') not in ('string', 'null') then
      return format('question %s has an explanation that is not text', n);
    end if;
    if q ? 'hint' and jsonb_typeof(q -> 'hint') not in ('string', 'null') then
      return format('question %s has a hint that is not text', n);
    end if;
    if length(q ->> 'hint') > 300 then
      return format('question %s has a hint over 300 characters', n);
    end if;
  end loop;
  return null;
end;
$$;

-- ------------------------------------------------- 2. one hint, one retry
alter table public.quiz_answers
  add column retry_chosen integer check (retry_chosen >= 0),
  add column retry_correct boolean;
alter table public.drill_answers
  add column retry_chosen integer check (retry_chosen >= 0),
  add column retry_correct boolean;

-- The retry on offer after a wrong first answer, or null when there is none:
-- { hint, crossed_out }. The crossed-out answer is wrong, not the one they
-- picked, and the same every time for the same person and question (p_salt),
-- so a reload doesn't change it. Internal.
create function public._retry_offer(q jsonb, p_first integer, p_salt text)
returns jsonb language plpgsql immutable set search_path = public as
$$
declare
  v_opts int := jsonb_array_length(q -> 'options');
  v_correct int := (q ->> 'correct_index')::int;
  v_hint text := nullif(trim(q ->> 'hint'), '');
  v_cross int;
begin
  if p_first is null or p_first = v_correct then
    return null;
  end if;
  if v_hint is not null then
    if v_opts >= 3 then
      return jsonb_build_object('hint', v_hint, 'crossed_out', null);
    end if;
    return null;
  end if;
  if v_opts < 4 then
    return null;
  end if;
  select i into v_cross
  from generate_series(0, v_opts - 1) as i
  where i <> v_correct and i <> p_first
  order by md5(p_salt || ':' || i)
  limit 1;
  return jsonb_build_object('hint', null, 'crossed_out', v_cross);
end;
$$;

-- What the learner sees for one question, given the stored answers. With
-- hints on and a wrong first answer that has a retry on offer: the retry
-- step (no right answer, no explanation). Otherwise the reveal, as before,
-- with the retry alongside. `correct` is always the first answer, the one
-- that counts. Internal.
create function public._answer_feedback(q jsonb, p_first integer, p_retry integer, p_hints boolean, p_salt text)
returns jsonb language plpgsql immutable set search_path = public as
$$
declare
  v_correct int := (q ->> 'correct_index')::int;
  v_offer jsonb := public._retry_offer(q, p_first, p_salt);
begin
  if p_hints and p_retry is null and v_offer is not null then
    return jsonb_build_object('id', q ->> 'id', 'stage', 'retry', 'chosen', p_first, 'correct', false,
                              'hint', v_offer -> 'hint', 'crossed_out', v_offer -> 'crossed_out');
  end if;
  return jsonb_build_object(
    'id', q ->> 'id',
    'stage', 'reveal',
    'chosen', p_first,
    'correct', p_first = v_correct,
    'correct_index', v_correct,
    'explanation', q ->> 'explanation',
    'retry_chosen', p_retry,
    'retry_correct', case when p_retry is null then null else p_retry = v_correct end);
end;
$$;

revoke all on function public._retry_offer(jsonb, integer, text) from public, anon, authenticated;
revoke all on function public._answer_feedback(jsonb, integer, integer, boolean, text) from public, anon, authenticated;

-- The quiz: as before, plus p_hints. A first call stores the first answer.
-- When it was wrong and a retry is on offer, the next call with a different,
-- not crossed-out answer is the retry. p_hints defaults to off, so a page
-- loaded before this release keeps the old behaviour.
drop function public.check_quiz_answer(uuid, text, integer);
create function public.check_quiz_answer(p_lesson_id uuid, p_question_id text, p_chosen integer, p_hints boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  q jsonb;
  v_attempt int;
  v_first int;
  v_retry int;
  v_salt text;
  v_offer jsonb;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if not exists (select 1 from public.users u where u.id = v_user and u.active) then
    raise exception 'user is not active';
  end if;

  select question, coalesce(lp.quiz_attempts, 0) into q, v_attempt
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
  v_salt := v_user::text || ':' || p_lesson_id::text || ':' || p_question_id || ':' || v_attempt;

  select a.chosen, a.retry_chosen into v_first, v_retry
  from public.quiz_answers a
  where a.user_id = v_user and a.lesson_id = p_lesson_id and a.attempt = v_attempt and a.question_id = p_question_id;

  if v_first is null then
    insert into public.quiz_answers (user_id, lesson_id, attempt, question_id, chosen, correct)
    values (v_user, p_lesson_id, v_attempt, p_question_id, p_chosen, p_chosen = (q ->> 'correct_index')::int)
    on conflict (user_id, lesson_id, attempt, question_id) do nothing;
    select a.chosen, a.retry_chosen into v_first, v_retry
    from public.quiz_answers a
    where a.user_id = v_user and a.lesson_id = p_lesson_id and a.attempt = v_attempt and a.question_id = p_question_id;
  elsif p_hints and v_retry is null then
    v_offer := public._retry_offer(q, v_first, v_salt);
    if v_offer is not null and p_chosen <> v_first
       and p_chosen is distinct from (v_offer ->> 'crossed_out')::int then
      update public.quiz_answers a
         set retry_chosen = p_chosen, retry_correct = p_chosen = (q ->> 'correct_index')::int
       where a.user_id = v_user and a.lesson_id = p_lesson_id and a.attempt = v_attempt
         and a.question_id = p_question_id and a.retry_chosen is null;
      v_retry := p_chosen;
    end if;
  end if;

  return public._answer_feedback(q, v_first, v_retry, p_hints, v_salt);
end;
$$;
revoke all on function public.check_quiz_answer(uuid, text, integer, boolean) from public, anon;
grant execute on function public.check_quiz_answer(uuid, text, integer, boolean) to authenticated;

-- The drill: the same hint and retry.
drop function public.check_drill_answer(uuid, text, integer);
create function public.check_drill_answer(p_drill_id uuid, p_question_id text, p_chosen integer, p_hints boolean default false)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_drill public.drills;
  v_lesson uuid;
  q jsonb;
  v_first int;
  v_retry int;
  v_salt text;
  v_offer jsonb;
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
  v_salt := v_user::text || ':' || p_drill_id::text || ':' || p_question_id;

  select a.chosen, a.retry_chosen into v_first, v_retry
  from public.drill_answers a where a.drill_id = p_drill_id and a.question_id = p_question_id;

  if v_first is null then
    insert into public.drill_answers (drill_id, question_id, lesson_id, chosen, correct)
    values (p_drill_id, p_question_id, v_lesson, p_chosen, p_chosen = (q ->> 'correct_index')::int)
    on conflict (drill_id, question_id) do nothing;
    select a.chosen, a.retry_chosen into v_first, v_retry
    from public.drill_answers a where a.drill_id = p_drill_id and a.question_id = p_question_id;
  elsif p_hints and v_retry is null then
    v_offer := public._retry_offer(q, v_first, v_salt);
    if v_offer is not null and p_chosen <> v_first
       and p_chosen is distinct from (v_offer ->> 'crossed_out')::int then
      update public.drill_answers a
         set retry_chosen = p_chosen, retry_correct = p_chosen = (q ->> 'correct_index')::int
       where a.drill_id = p_drill_id and a.question_id = p_question_id and a.retry_chosen is null;
      v_retry := p_chosen;
    end if;
  end if;

  return public._answer_feedback(q, v_first, v_retry, p_hints, v_salt);
end;
$$;
revoke all on function public.check_drill_answer(uuid, text, integer, boolean) from public, anon;
grant execute on function public.check_drill_answer(uuid, text, integer, boolean) to authenticated;

-- --------------------------------------------- 3. missed questions come back
-- Questions this person has recently got wrong: the latest counted answer
-- (first quiz answer, drill answer or quick check answer) was wrong and was
-- in the last 30 days. Internal.
create function public._recent_misses(p_user uuid)
returns table (lesson_id uuid, question_id text, missed_at timestamptz)
language sql stable security definer set search_path = public as
$$
  with ev as (
    select x.lesson_id, x.question_id, x.correct, x.answered_at
    from (select distinct on (qa.lesson_id, qa.question_id) qa.lesson_id, qa.question_id, qa.correct, qa.answered_at
          from public.quiz_answers qa
          where qa.user_id = p_user
          order by qa.lesson_id, qa.question_id, qa.answered_at, qa.attempt) x
    union all
    select da.lesson_id, da.question_id, da.correct, da.answered_at
    from public.drill_answers da join public.drills d on d.id = da.drill_id
    where d.user_id = p_user
    union all
    select ra.lesson_id, ra.question_id, ra.correct, ra.answered_at
    from public.retest_answers ra join public.retests r on r.id = ra.retest_id
    where r.user_id = p_user and ra.lesson_id is not null and ra.correct is not null
  ), latest as (
    select distinct on (ev.lesson_id, ev.question_id) ev.lesson_id, ev.question_id, ev.correct, ev.answered_at
    from ev
    order by ev.lesson_id, ev.question_id, ev.answered_at desc
  )
  select l.lesson_id, l.question_id, l.answered_at
  from latest l
  where not l.correct and l.answered_at > now() - interval '30 days'
$$;
revoke all on function public._recent_misses(uuid) from public, anon, authenticated;

-- The drill: as in 20261201000200_drill_fix.sql, but within the chosen skill
-- recently missed questions come first, most recent miss first.
create or replace function public.build_my_drill(p_per_day integer default 3)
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

    select coalesce(jsonb_agg(x.q order by x.ord), '[]'::jsonb) into v_questions
    from (select p.q, row_number() over (order by rm.missed_at desc nulls last, random()) as ord
          from _drill_pool p
          left join public._recent_misses(v_user) rm
            on rm.lesson_id = (p.q ->> 'lesson_id')::uuid and rm.question_id = p.q ->> 'id'
          where p.skill_id = v_skill
          order by rm.missed_at desc nulls last, random()
          limit 3) x;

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

-- The quick check: as in 20261017000600_learning_engine.sql, but questions
-- this person got wrong first time in the module's quizzes come first, then
-- the rest at random. Same count, same timing, same interleaved question.
create or replace function public.build_my_retest(
  p_retest_id uuid,
  p_count integer default 4,
  p_max_cycles integer default 3
)
returns jsonb language plpgsql security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_module_id uuid;
  v_status text;
  v_due timestamptz;
  v_attempts int;
  v_module_sort int;
  v_course_id uuid;
  v_module_title text;
  v_course_title text;
  v_questions jsonb;
  v_interleaved jsonb;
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

  if v_module_id is null then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;
  if v_status = 'passed' then
    return jsonb_build_object('valid', false, 'reason', 'already_passed');
  end if;
  if v_attempts >= p_max_cycles then
    return jsonb_build_object('valid', false, 'reason', 'capped');
  end if;
  if v_due > now() then
    return jsonb_build_object('valid', false, 'reason', 'not_due');
  end if;

  select m.sort_order, m.course_id, m.title, c.title
    into v_module_sort, v_course_id, v_module_title, v_course_title
  from public.modules m
  join public.courses c on c.id = m.course_id
  where m.id = v_module_id;

  select coalesce(jsonb_agg(q order by missed desc, q_rand), '[]'::jsonb)
    into v_questions
  from (
    select jsonb_build_object('id', question ->> 'id', 'text', question ->> 'text',
                              'options', question -> 'options', 'lesson_id', l.id) as q,
           exists (
             select 1
             from (select distinct on (qa.question_id) qa.correct
                   from public.quiz_answers qa
                   where qa.user_id = v_user and qa.lesson_id = l.id and qa.question_id = question ->> 'id'
                   order by qa.question_id, qa.answered_at, qa.attempt) first_try
             where not first_try.correct
           ) as missed,
           random() as q_rand
    from public.lessons l
    join public.quizzes qz on qz.lesson_id = l.id
    cross join lateral jsonb_array_elements(qz.questions) as question
    where l.module_id = v_module_id
    order by missed desc, q_rand
    limit greatest(p_count, 1)
  ) sampled;

  -- Interleave: one random question from an older module this user has passed.
  select jsonb_build_object('id', question ->> 'id', 'text', question ->> 'text',
                            'options', question -> 'options', 'lesson_id', l.id)
    into v_interleaved
  from public.lessons l
  join public.quizzes qz on qz.lesson_id = l.id
  cross join lateral jsonb_array_elements(qz.questions) as question
  join public.modules m on m.id = l.module_id
  join public.retests r2 on r2.module_id = m.id and r2.user_id = v_user
  where m.course_id = v_course_id
    and m.id <> v_module_id
    and m.sort_order < v_module_sort
    and r2.status = 'passed'
  order by random()
  limit 1;

  if v_interleaved is not null and jsonb_array_length(v_questions) > 1 then
    v_questions := jsonb_set(v_questions,
                             array[(jsonb_array_length(v_questions) - 1)::text],
                             v_interleaved);
  end if;

  return jsonb_build_object('valid', true, 'retest_id', p_retest_id,
                            'module_title', v_module_title,
                            'course_title', v_course_title,
                            'questions', v_questions);
end;
$$;

-- ------------------------------------------- 4. first-try score per question
-- One row per question in every course, with the first answers of the people
-- in the caller's scope (admins: everyone; managers and viewers: their branch).
-- Quiz first try is each person's first ever answer to the question; the
-- quick check figure is their first quick check answer to it.
create function public.question_first_try_report()
returns table (course_id uuid, course_title text, course_published boolean,
               module_title text, lesson_id uuid, lesson_title text,
               question_id text, question_text text, question_no integer,
               has_explanation boolean, has_hint boolean,
               first_answers integer, first_correct integer,
               top_wrong_text text, top_wrong_count integer,
               check_answers integer, check_correct integer)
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
    with scope as (select s.id from public.users_in_scope_of(auth.uid()) s),
    qs as (
      select c.id as c_id, c.title as c_title, c.published as c_pub, m.title as m_title,
             l.id as l_id, l.title as l_title, question, ord::int as pos,
             m.sort_order as m_sort, l.sort_order as l_sort
      from public.courses c
      join public.modules m on m.course_id = c.id
      join public.lessons l on l.module_id = m.id
      join public.quizzes qz on qz.lesson_id = l.id
      cross join lateral jsonb_array_elements(qz.questions) with ordinality as x(question, ord)
    ),
    quiz_first as (
      select distinct on (qa.user_id, qa.lesson_id, qa.question_id)
             qa.lesson_id, qa.question_id, qa.chosen, qa.correct
      from public.quiz_answers qa
      join scope on scope.id = qa.user_id
      order by qa.user_id, qa.lesson_id, qa.question_id, qa.answered_at, qa.attempt
    ),
    check_first as (
      select distinct on (r.user_id, ra.lesson_id, ra.question_id)
             ra.lesson_id, ra.question_id, ra.correct
      from public.retest_answers ra
      join public.retests r on r.id = ra.retest_id
      join scope on scope.id = r.user_id
      where ra.lesson_id is not null and ra.correct is not null
      order by r.user_id, ra.lesson_id, ra.question_id, ra.answered_at
    ),
    quiz_agg as (
      select f.lesson_id, f.question_id, count(*)::int as n, count(*) filter (where f.correct)::int as ok
      from quiz_first f group by f.lesson_id, f.question_id
    ),
    wrong_pick as (
      select distinct on (f.lesson_id, f.question_id) f.lesson_id, f.question_id, f.chosen, count(*)::int as n
      from quiz_first f
      where not f.correct
      group by f.lesson_id, f.question_id, f.chosen
      order by f.lesson_id, f.question_id, count(*) desc, f.chosen
    ),
    check_agg as (
      select f.lesson_id, f.question_id, count(*)::int as n, count(*) filter (where f.correct)::int as ok
      from check_first f group by f.lesson_id, f.question_id
    )
    select qs.c_id, qs.c_title, qs.c_pub, qs.m_title, qs.l_id, qs.l_title,
           qs.question ->> 'id', qs.question ->> 'text', qs.pos,
           coalesce(nullif(trim(qs.question ->> 'explanation'), ''), null) is not null,
           coalesce(nullif(trim(qs.question ->> 'hint'), ''), null) is not null,
           coalesce(qa.n, 0), coalesce(qa.ok, 0),
           qs.question -> 'options' ->> wp.chosen, wp.n,
           coalesce(ca.n, 0), coalesce(ca.ok, 0)
    from qs
    left join quiz_agg qa on qa.lesson_id = qs.l_id and qa.question_id = qs.question ->> 'id'
    left join wrong_pick wp on wp.lesson_id = qs.l_id and wp.question_id = qs.question ->> 'id'
    left join check_agg ca on ca.lesson_id = qs.l_id and ca.question_id = qs.question ->> 'id'
    order by qs.c_title, qs.m_sort, qs.l_sort, qs.pos;
end;
$$;
revoke all on function public.question_first_try_report() from public, anon;
grant execute on function public.question_first_try_report() to authenticated;
