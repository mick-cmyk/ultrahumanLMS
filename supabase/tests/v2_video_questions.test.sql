-- Questions during the video: only on modules that turn it on, only timed
-- questions, before the video is watched; the answer counts as the quiz
-- answer, the quiz after skips it, and nothing pops up after a pass.
-- Run with `supabase test db` (pgTAP), or `npm run test:db:local`.
begin;
select * from no_plan();

-- ---------------------------------------------------------------- fixtures
insert into public.units (id, parent_id, kind, name) values
 ('a7000000-0000-0000-0000-000000000001', null, 'supplier', 'Sup'),
 ('a7000000-0000-0000-0000-000000000002', 'a7000000-0000-0000-0000-000000000001', 'store', 'T1');
insert into auth.users (id, email) values
 ('b7000000-0000-0000-0000-000000000004', 'floor1@vq.test'),
 ('b7000000-0000-0000-0000-000000000005', 'floor2@vq.test');
update public.users set role='learner', unit_id='a7000000-0000-0000-0000-000000000002'
 where id in ('b7000000-0000-0000-0000-000000000004', 'b7000000-0000-0000-0000-000000000005');

insert into public.courses (id, title, published) values
 ('c7000000-0000-0000-0000-000000000001', 'C', true),
 ('c7000000-0000-0000-0000-000000000002', 'Not assigned', true);
insert into public.modules (id, course_id, title, sort_order, video_questions) values
 ('d7000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001', 'On', 1, true),
 ('d7000000-0000-0000-0000-000000000002', 'c7000000-0000-0000-0000-000000000001', 'Off', 2, false),
 ('d7000000-0000-0000-0000-000000000003', 'c7000000-0000-0000-0000-000000000002', 'Elsewhere', 1, true);
insert into public.lessons (id, module_id, title, sort_order) values
 ('e7000000-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-000000000001', 'L1', 1),
 ('e7000000-0000-0000-0000-000000000002', 'd7000000-0000-0000-0000-000000000002', 'L2', 1),
 ('e7000000-0000-0000-0000-000000000003', 'd7000000-0000-0000-0000-000000000003', 'L3', 1);
insert into public.quizzes (lesson_id, pass_mark, questions) values
 ('e7000000-0000-0000-0000-000000000001', 0.6,
  '[{"id":"q1","text":"at 80","options":["right","w1","w2","w3"],"correct_index":0,"explanation":"e1","pop_at":80},
    {"id":"q2","text":"at 20","options":["right","w1","w2"],"correct_index":0,"explanation":"e2","pop_at":20,"hint":"First."},
    {"id":"q3","text":"after","options":["right","wrong"],"correct_index":0,"explanation":"e3"}]'),
 ('e7000000-0000-0000-0000-000000000002', 0.6,
  '[{"id":"q4","text":"timed, module off","options":["right","wrong"],"correct_index":0,"explanation":"e4","pop_at":10}]'),
 ('e7000000-0000-0000-0000-000000000003', 0.6,
  '[{"id":"q5","text":"not assigned","options":["right","wrong"],"correct_index":0,"explanation":"e5","pop_at":10}]');
insert into public.assignments (course_id, rule) values
 ('c7000000-0000-0000-0000-000000000001', '{"unit_ids":["a7000000-0000-0000-0000-000000000002"]}');

-- ----------------------------------------------------------- the time rule
select throws_ok($$update public.quizzes set questions = jsonb_set(questions, '{2,pop_at}', '1.5')
                   where lesson_id = 'e7000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a pop-up time must be whole seconds');
select throws_ok($$update public.quizzes set questions = jsonb_set(questions, '{2,pop_at}', '"1:20"')
                   where lesson_id = 'e7000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a pop-up time is stored as seconds, not text');
select throws_ok($$update public.quizzes set questions = jsonb_set(questions, '{2,pop_at}', '-1')
                   where lesson_id = 'e7000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'a pop-up time cannot be negative');
select lives_ok($$update public.quizzes set questions = jsonb_set(questions, '{2,pop_at}', 'null')
                   where lesson_id = 'e7000000-0000-0000-0000-000000000001'$$,
  'no time is fine');

-- ------------------------------------------------------------ during video
select set_config('request.jwt.claim.sub', 'b7000000-0000-0000-0000-000000000004', true);
set local role authenticated;

select is((select jsonb_agg(x ->> 'id') from jsonb_array_elements(public.get_video_questions('e7000000-0000-0000-0000-000000000001')) x),
  '["q2", "q1"]'::jsonb, 'timed questions only, earliest first, before any watching');
select ok((select bool_and(not (x ? 'correct_index') and not (x ? 'explanation'))
           from jsonb_array_elements(public.get_video_questions('e7000000-0000-0000-0000-000000000001')) x),
  'nothing is given away');
select is(public.get_video_questions('e7000000-0000-0000-0000-000000000002'), '[]'::jsonb, 'nothing pops up when the module has it off');
select is(public.get_video_questions('e7000000-0000-0000-0000-000000000003'), '[]'::jsonb, 'nothing for a course they are not given');

select throws_ok($$select public.check_quiz_answer('e7000000-0000-0000-0000-000000000001', 'q3', 0, true)$$,
  'P0001', 'quiz not available: watch the lesson first', 'untimed questions wait for the end of the video');
select throws_ok($$select public.check_quiz_answer('e7000000-0000-0000-0000-000000000002', 'q4', 0, true)$$,
  'P0001', 'quiz not available: watch the lesson first', 'a timed question on a module with it off waits too');
select throws_ok($$select public.check_quiz_answer('e7000000-0000-0000-0000-000000000003', 'q5', 0, true)$$,
  'P0001', 'quiz not available: watch the lesson first', 'not for a course they are not given');

select is(public.check_quiz_answer('e7000000-0000-0000-0000-000000000001', 'q2', 1, true) ->> 'stage', 'retry', 'a wrong pop-up answer gets the hint and a retry');
select is(public.check_quiz_answer('e7000000-0000-0000-0000-000000000001', 'q2', 0, true) ->> 'stage', 'reveal', 'then the answer');
select is((public.check_quiz_answer('e7000000-0000-0000-0000-000000000001', 'q1', 0, true) ->> 'correct')::boolean, true, 'a right pop-up answer');
select is(public.get_video_questions('e7000000-0000-0000-0000-000000000001'), '[]'::jsonb, 'answered pop-ups do not come back');
select is(public.get_lesson_quiz('e7000000-0000-0000-0000-000000000001'), null, 'the quiz itself still waits for the video');

-- ------------------------------------------------------ the quiz afterwards
select ok((public.record_watch_progress('e7000000-0000-0000-0000-000000000001', 0.95)).watched_at is not null, 'watched');
select is((select jsonb_object_agg(x ->> 'id', x -> 'during_video')
           from jsonb_array_elements(public.get_lesson_quiz('e7000000-0000-0000-0000-000000000001') -> 'questions') x),
  '{"q1": true, "q2": true, "q3": false}'::jsonb, 'the quiz marks what was answered during the video');
create temp table r1 as select public.record_quiz_attempt('e7000000-0000-0000-0000-000000000001', '{"q3": 0}'::jsonb) as j;
select is((select (j ->> 'correct_count')::int || ' of ' || (j ->> 'total') from r1), '2 of 3',
  'the pop-up answers count, first answers only (q2 was wrong first)');
select is((select (j ->> 'passed')::boolean from r1), true, 'passed');
select is(public.get_video_questions('e7000000-0000-0000-0000-000000000001'), '[]'::jsonb, 'nothing pops up after a pass');
select throws_ok($$select public.check_quiz_answer('e7000000-0000-0000-0000-000000000002', 'q4', 0, true)$$,
  'P0001', 'quiz not available: watch the lesson first', 'still refused elsewhere');
reset role;

-- A colleague who has not started gets their own pop-ups.
select set_config('request.jwt.claim.sub', 'b7000000-0000-0000-0000-000000000005', true);
set local role authenticated;
select is(jsonb_array_length(public.get_video_questions('e7000000-0000-0000-0000-000000000001')), 2, 'everyone gets their own');
reset role;

-- ------------------------------------------------------------- grants
select ok(not has_function_privilege('anon', 'public.get_video_questions(uuid)', 'execute'), 'anon cannot read pop-ups');
select ok(has_function_privilege('authenticated', 'public.get_video_questions(uuid)', 'execute'), 'signed-in people can');

select * from finish();
rollback;
