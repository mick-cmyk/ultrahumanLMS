-- Questions during the video (v3.7, 29 Dec 2026).
--
-- An admin can turn this on for a module ("Ask questions during the video").
-- Then any quiz question given a time (`pop_at`, whole seconds from the start)
-- pops up when the video reaches it: the video pauses, the question slides up
-- from the bottom, with the same one hint and one retry, then the explanation.
-- Skipping past the time brings it up too.
--
-- A pop-up answer is that question's quiz answer: check_quiz_answer stores it
-- against the current attempt like any other, and record_quiz_attempt already
-- counts stored answers, so the quiz after the video asks only the rest.
-- First answers only, as everywhere. After a pass, nothing pops up again.

alter table public.modules add column video_questions boolean not null default false;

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
    if q ? 'pop_at' and jsonb_typeof(q -> 'pop_at') <> 'null' and (
         jsonb_typeof(q -> 'pop_at') <> 'number'
         or (q ->> 'pop_at')::numeric <> floor((q ->> 'pop_at')::numeric)
         or (q ->> 'pop_at')::numeric < 0 or (q ->> 'pop_at')::numeric > 36000) then
      return format('question %s has a pop-up time that is not a whole number of seconds', n);
    end if;
  end loop;
  return null;
end;
$$;

create or replace function public.check_quiz_answer(p_lesson_id uuid, p_question_id text, p_chosen integer, p_hints boolean default false)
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
  left join public.lesson_progress lp on lp.lesson_id = l.id and lp.user_id = v_user
  cross join lateral jsonb_array_elements(qz.questions) as qs(question)
  where l.id = p_lesson_id
    and c.published
    and public.user_sees_course(c.id)
    and question ->> 'id' = p_question_id
    -- After the video any question; during it, only the module's pop-up
    -- questions, and only until the quiz is passed.
    and (lp.watched_at is not null
         or (m.video_questions and jsonb_typeof(question -> 'pop_at') = 'number' and lp.quiz_passed_at is null));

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

-- The quiz after the video: questions already answered during it are marked
-- `during_video`, so the page skips them (they are already counted).
create or replace function public.get_lesson_quiz(p_lesson_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_pass_mark numeric;
  v_questions jsonb;
  v_attempt int;
  v_popups boolean;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;

  select lp.quiz_attempts, m.video_questions into v_attempt, v_popups
  from public.lessons l
  join public.modules m on m.id = l.module_id
  join public.courses c on c.id = m.course_id
  join public.lesson_progress lp on lp.lesson_id = l.id and lp.user_id = v_user
  where l.id = p_lesson_id
    and c.published
    and public.user_sees_course(c.id)
    and lp.watched_at is not null;
  if not found then
    return null;
  end if;

  select q.pass_mark,
         coalesce(jsonb_agg(
           jsonb_build_object('id', question ->> 'id',
                              'text', question ->> 'text',
                              'options', question -> 'options',
                              'during_video', v_popups and jsonb_typeof(question -> 'pop_at') = 'number'
                                and exists (select 1 from public.quiz_answers a
                                             where a.user_id = v_user and a.lesson_id = p_lesson_id
                                               and a.attempt = v_attempt and a.question_id = question ->> 'id'))
           order by ord) filter (where question is not null), '[]'::jsonb)
    into v_pass_mark, v_questions
  from public.quizzes q
  left join lateral jsonb_array_elements(q.questions) with ordinality as qs(question, ord) on true
  where q.lesson_id = p_lesson_id
  group by q.pass_mark;

  if v_pass_mark is null then
    return null;
  end if;
  return jsonb_build_object('pass_mark', v_pass_mark, 'questions', v_questions);
end;
$$;

-- The pop-up questions still to come for the signed-in person, earliest
-- first, answers stripped. Empty when the module doesn't ask during the video
-- or the quiz is already passed.
create function public.get_video_questions(p_lesson_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as
$$
declare
  v_user uuid := auth.uid();
  v_attempt int;
  v_out jsonb;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  select coalesce(lp.quiz_attempts, 0) into v_attempt
  from public.lessons l
  join public.modules m on m.id = l.module_id
  join public.courses c on c.id = m.course_id
  left join public.lesson_progress lp on lp.lesson_id = l.id and lp.user_id = v_user
  where l.id = p_lesson_id
    and c.published
    and public.user_sees_course(c.id)
    and m.video_questions
    and lp.quiz_passed_at is null;
  if not found then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', question ->> 'id', 'text', question ->> 'text',
                                               'options', question -> 'options',
                                               'pop_at', (question ->> 'pop_at')::int)
                            order by (question ->> 'pop_at')::int, ord), '[]'::jsonb)
    into v_out
  from public.quizzes qz
  cross join lateral jsonb_array_elements(qz.questions) with ordinality as qs(question, ord)
  where qz.lesson_id = p_lesson_id
    and jsonb_typeof(question -> 'pop_at') = 'number'
    and not exists (select 1 from public.quiz_answers a
                     where a.user_id = v_user and a.lesson_id = p_lesson_id
                       and a.attempt = v_attempt and a.question_id = question ->> 'id');
  return v_out;
end;
$$;

revoke execute on function public.quiz_questions_problem(jsonb) from public, anon, authenticated;
grant execute on function public.quiz_questions_problem(jsonb) to service_role;
revoke all on function public.check_quiz_answer(uuid, text, integer, boolean) from public, anon;
grant execute on function public.check_quiz_answer(uuid, text, integer, boolean) to authenticated;
revoke all on function public.get_lesson_quiz(uuid) from public, anon;
grant execute on function public.get_lesson_quiz(uuid) to authenticated;
revoke all on function public.get_video_questions(uuid) from public, anon;
grant execute on function public.get_video_questions(uuid) to authenticated;
