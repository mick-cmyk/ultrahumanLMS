-- Fix for 20261201000100_mastery.sql: Supabase refuses a DELETE without a
-- WHERE clause (safe-update guard), so build_my_drill empties its scratch
-- table with TRUNCATE instead. Otherwise unchanged.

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
