-- Quiz practice: one hint and one retry (quiz and drill, never the quick
-- check), only the first answer counts, missed questions come first in the
-- next drill and the quick check, and the first-try report is scoped.
-- Run with `supabase test db` (pgTAP), or `npm run test:db:local`.
begin;
select * from no_plan();

-- ---------------------------------------------------------------- fixtures
insert into public.units (id, parent_id, kind, name) values
 ('a9000000-0000-0000-0000-000000000001', null, 'supplier', 'Sup'),
 ('a9000000-0000-0000-0000-000000000002', 'a9000000-0000-0000-0000-000000000001', 'store', 'T1'),
 ('a9000000-0000-0000-0000-000000000003', 'a9000000-0000-0000-0000-000000000001', 'store', 'T2');
insert into auth.users (id, email) values
 ('b9000000-0000-0000-0000-000000000001', 'admin@qp.test'),
 ('b9000000-0000-0000-0000-000000000002', 'mgr1@qp.test'),
 ('b9000000-0000-0000-0000-000000000003', 'mgr2@qp.test'),
 ('b9000000-0000-0000-0000-000000000004', 'floor1@qp.test');
update public.users set role='admin', unit_id='a9000000-0000-0000-0000-000000000001' where id='b9000000-0000-0000-0000-000000000001';
update public.users set role='manager', unit_id='a9000000-0000-0000-0000-000000000002' where id='b9000000-0000-0000-0000-000000000002';
update public.users set role='manager', unit_id='a9000000-0000-0000-0000-000000000003' where id='b9000000-0000-0000-0000-000000000003';
update public.users set role='learner', unit_id='a9000000-0000-0000-0000-000000000002' where id='b9000000-0000-0000-0000-000000000004';
insert into public.user_scopes (user_id, unit_id) values
 ('b9000000-0000-0000-0000-000000000002', 'a9000000-0000-0000-0000-000000000002'),
 ('b9000000-0000-0000-0000-000000000003', 'a9000000-0000-0000-0000-000000000003');

insert into public.courses (id, title, published) values ('c9000000-0000-0000-0000-000000000001', 'C', true);
insert into public.modules (id, course_id, title, sort_order) values
 ('d9000000-0000-0000-0000-000000000001', 'c9000000-0000-0000-0000-000000000001', 'M1', 1);
insert into public.lessons (id, module_id, title, sort_order) values
 ('e9000000-0000-0000-0000-000000000001', 'd9000000-0000-0000-0000-000000000001', 'L1', 1),
 ('e9000000-0000-0000-0000-000000000002', 'd9000000-0000-0000-0000-000000000001', 'L2', 2);
insert into public.quizzes (lesson_id, pass_mark, questions) values
 ('e9000000-0000-0000-0000-000000000001', 0.6,
  '[{"id":"q1","text":"four, no hint","options":["right","wrong a","wrong b","wrong c"],"correct_index":0,"explanation":"e1"},
    {"id":"q2","text":"three, hint","options":["wrong","right","wrong 2"],"correct_index":1,"explanation":"e2","hint":"Think about safety."},
    {"id":"q3","text":"three, no hint","options":["right","wrong","wrong 2"],"correct_index":0,"explanation":"e3"},
    {"id":"q4","text":"two, hint","options":["right","wrong"],"correct_index":0,"explanation":"e4","hint":"It is the first one."},
    {"id":"q5","text":"four","options":["right","w1","w2","w3"],"correct_index":0,"explanation":"e5"}]'),
 ('e9000000-0000-0000-0000-000000000002', 0.6,
  '[{"id":"q6","text":"four","options":["right","w1","w2","w3"],"correct_index":0,"explanation":"e6"}]');
insert into public.assignments (course_id, rule) values
 ('c9000000-0000-0000-0000-000000000001', '{"unit_ids":["a9000000-0000-0000-0000-000000000002"]}');

-- ------------------------------------------------------------ hint shape
select throws_ok($$update public.quizzes set questions = jsonb_set(questions, '{0,hint}', to_jsonb(repeat('x', 301)))
                   where lesson_id = 'e9000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a hint over 300 characters is refused');
select throws_ok($$update public.quizzes set questions = jsonb_set(questions, '{0,hint}', '5')
                   where lesson_id = 'e9000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a hint must be text');

-- Admin tags q1, q2, q3 and q5 with one skill (for the drill).
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000001', true);
set local role authenticated;
insert into public.skills (id, name) values ('59000000-0000-0000-0000-00000000000a', 'Safety');
insert into public.question_skills (lesson_id, question_id, skill_id) values
  ('e9000000-0000-0000-0000-000000000001', 'q1', '59000000-0000-0000-0000-00000000000a'),
  ('e9000000-0000-0000-0000-000000000001', 'q2', '59000000-0000-0000-0000-00000000000a'),
  ('e9000000-0000-0000-0000-000000000001', 'q3', '59000000-0000-0000-0000-00000000000a'),
  ('e9000000-0000-0000-0000-000000000001', 'q5', '59000000-0000-0000-0000-00000000000a');
reset role;

-- ------------------------------------------------- quiz: hint and retry
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000004', true);
set local role authenticated;
select ok((public.record_watch_progress('e9000000-0000-0000-0000-000000000001', 0.95)).watched_at is not null, 'L1 watched');

create temp table a1 as select public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q1', 1, true) as j;
select is((select j ->> 'stage' from a1), 'retry', 'a wrong first answer gets a retry');
select ok((select not (j ? 'correct_index') and not (j ? 'explanation') from a1), 'the retry gives nothing away');
select ok((select (j ->> 'crossed_out')::int not in (0, 1) from a1), 'the crossed-out answer is wrong and not the one picked');
select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q1', 1, true)) ->> 'crossed_out',
  (select j ->> 'crossed_out' from a1), 'the same answer is crossed out every time');
select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q1', (select (j ->> 'crossed_out')::int from a1), true)) ->> 'stage',
  'retry', 'picking the crossed-out answer is not taken as the retry');
create temp table a2 as select public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q1', 0, true) as j;
select is((select j ->> 'stage' from a2), 'reveal', 'after the retry the answer is shown');
select is((select j ->> 'correct' from a2), 'false', 'the first answer is still the one that counts');
select is((select j ->> 'retry_correct' from a2), 'true', 'the retry is marked');
select is((select j ->> 'explanation' from a2), 'e1', 'with the explanation');
select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q1', 2, true)) ->> 'retry_chosen', '0', 'only one retry');

select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q2', 0, true)) ->> 'hint', 'Think about safety.',
  'a written hint is used when there is one');
select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q2', 0, true)) -> 'crossed_out', 'null'::jsonb,
  'and nothing is crossed out then');
select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q3', 1, true)) ->> 'stage', 'reveal',
  'three answers and no written hint: straight to the answer (a cross-out would leave only the right one)');
select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q4', 1, true)) ->> 'stage', 'reveal',
  'two answers: straight to the answer, even with a hint');
select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q5', 0, true)) ->> 'correct', 'true',
  'a right first answer is right');

select is((public.record_quiz_attempt('e9000000-0000-0000-0000-000000000001', '{}')) ->> 'correct_count', '1',
  'the score uses first answers only (the q1 retry does not count)');

-- Without p_hints (a page loaded before this release) nothing changes.
select ok((public.record_watch_progress('e9000000-0000-0000-0000-000000000002', 0.95)).watched_at is not null, 'L2 watched');
select is((public.check_quiz_answer('e9000000-0000-0000-0000-000000000002', 'q6', 1)) ->> 'correct_index', '0',
  'hints off: a wrong answer shows the right one straight away');
reset role;

select is((select count(*)::int from public.quiz_answers where retry_chosen is not null), 1, 'the retry is stored beside the first answer');

-- ------------------------------------------------- the drill: misses first
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000004', true);
set local role authenticated;
create temp table d as select public.build_my_drill(3) as j;
select is((select (j ->> 'valid')::boolean from d), true, 'a drill is built');
select is((select string_agg(x ->> 'id', ',' order by x ->> 'id') from d, jsonb_array_elements(j -> 'questions') x),
  'q1,q2,q3', 'the questions missed in the quiz come first (q5, answered right, is left out)');

create temp table dq as select (j ->> 'drill_id')::uuid as id from d;
select is((public.check_drill_answer((select id from dq), 'q1', 2, true)) ->> 'stage', 'retry', 'drills get the retry too');
select is((public.check_drill_answer((select id from dq), 'q1', 0, true)) ->> 'retry_correct', 'true', 'and the drill retry is marked');
select is((public.check_drill_answer((select id from dq), 'q3', 0, true)) ->> 'correct', 'true', 'a right drill answer');
select is((public.finish_my_drill((select id from dq))) ->> 'correct_count', '1', 'the drill counts first answers only');
reset role;

-- ------------------------------------------- the quick check: misses first
insert into public.retests (id, user_id, module_id, due_at, status) values
 ('f9000000-0000-0000-0000-000000000001', 'b9000000-0000-0000-0000-000000000004', 'd9000000-0000-0000-0000-000000000001', now() - interval '1 hour', 'sent')
on conflict (user_id, module_id) do update set due_at = excluded.due_at, status = 'sent', id = excluded.id;
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000004', true);
set local role authenticated;
create temp table r as select public.build_my_retest((select id from public.retests where user_id = 'b9000000-0000-0000-0000-000000000004'), 3) as j;
select is((select jsonb_array_length(j -> 'questions') from r), 3, 'the quick check keeps its count');
select ok((select bool_and(x ->> 'id' in ('q1', 'q2', 'q3', 'q4', 'q6')) from r, jsonb_array_elements(j -> 'questions') x),
  'questions missed first time in the quiz come first (q5 was right)');
select is((public.check_retest_answer((select id from public.retests where user_id = 'b9000000-0000-0000-0000-000000000004'), 'q1', 0)) ->> 'correct_index', '0',
  'the quick check stays one try: the answer is shown straight away');
reset role;

-- ------------------------------------------------- the first-try report
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000004', true);
set local role authenticated;
select throws_ok($$select * from public.question_first_try_report()$$, 'P0001', 'not allowed', 'staff cannot see the report');
reset role;

select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select is((select first_answers from public.question_first_try_report() where question_id = 'q1'), 1, 'the manager above sees the first answer');
select is((select first_correct from public.question_first_try_report() where question_id = 'q1'), 0, 'first try only: the retry does not count');
select is((select top_wrong_text from public.question_first_try_report() where question_id = 'q1'), 'wrong a', 'the most-picked wrong answer');
select is((select check_answers || '/' || check_correct from public.question_first_try_report() where question_id = 'q1'), '1/1', 'the quick check first try');
select is((select has_hint from public.question_first_try_report() where question_id = 'q2'), true, 'whether there is a written hint');
select is((select count(*)::int from public.question_first_try_report()), 6, 'one row per question');
reset role;

select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select is((select first_answers from public.question_first_try_report() where question_id = 'q1'), 0, 'a manager elsewhere sees no answers');
reset role;

select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select is((select first_answers from public.question_first_try_report() where question_id = 'q1'), 1, 'an admin sees everyone');
reset role;

-- A second go at the quiz does not change the first try.
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000004', true);
set local role authenticated;
select public.check_quiz_answer('e9000000-0000-0000-0000-000000000001', 'q1', 0, true);
reset role;
select set_config('request.jwt.claim.sub', 'b9000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select is((select first_correct from public.question_first_try_report() where question_id = 'q1'), 0, 'redoing the quiz does not change the first try');
reset role;

-- ------------------------------------------------------------- grants
select ok(not has_function_privilege('anon', 'public.question_first_try_report()', 'execute'), 'anon cannot run the report');
select ok(not has_function_privilege('anon', 'public.check_drill_answer(uuid, text, integer, boolean)', 'execute'), 'anon cannot check drill answers');
select ok(not has_function_privilege('authenticated', 'public._recent_misses(uuid)', 'execute'), 'missed questions are internal');
select ok(not has_function_privilege('authenticated', 'public._retry_offer(jsonb, integer, text)', 'execute'), 'the retry rule is internal');
select ok(not has_function_privilege('authenticated', 'public._answer_feedback(jsonb, integer, integer, boolean, text)', 'execute'), 'the feedback rule is internal');

select * from finish();
rollback;
