-- Mastery: skills and tags, evidence from quiz, quick check and drill answers,
-- levels for staff (no percentages), percentages for managers in scope only,
-- fading, and the 60-second drill.
-- Run with `supabase test db` (pgTAP), or `npm run test:db:local`.
begin;
select * from no_plan();

-- ---------------------------------------------------------------- fixtures
insert into public.units (id, parent_id, kind, name) values
 ('a5000000-0000-0000-0000-000000000001', null, 'supplier', 'Sup'),
 ('a5000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-000000000001', 'store', 'T1'),
 ('a5000000-0000-0000-0000-000000000003', 'a5000000-0000-0000-0000-000000000001', 'store', 'T2');
insert into auth.users (id, email) values
 ('b5000000-0000-0000-0000-000000000001', 'admin@ms.test'),
 ('b5000000-0000-0000-0000-000000000002', 'mgr1@ms.test'),
 ('b5000000-0000-0000-0000-000000000003', 'mgr2@ms.test'),
 ('b5000000-0000-0000-0000-000000000004', 'floor1@ms.test');
update public.users set role='admin', unit_id='a5000000-0000-0000-0000-000000000001' where id='b5000000-0000-0000-0000-000000000001';
update public.users set role='manager', unit_id='a5000000-0000-0000-0000-000000000002' where id='b5000000-0000-0000-0000-000000000002';
update public.users set role='manager', unit_id='a5000000-0000-0000-0000-000000000003' where id='b5000000-0000-0000-0000-000000000003';
update public.users set role='learner', unit_id='a5000000-0000-0000-0000-000000000002' where id='b5000000-0000-0000-0000-000000000004';
insert into public.user_scopes (user_id, unit_id) values
 ('b5000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-000000000002'),
 ('b5000000-0000-0000-0000-000000000003', 'a5000000-0000-0000-0000-000000000003');

insert into public.courses (id, title, published) values ('c5000000-0000-0000-0000-000000000001', 'C', true);
insert into public.modules (id, course_id, title, sort_order) values
 ('d5000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000001', 'M1', 1);
insert into public.lessons (id, module_id, title, sort_order) values
 ('e5000000-0000-0000-0000-000000000001', 'd5000000-0000-0000-0000-000000000001', 'L1', 1),
 ('e5000000-0000-0000-0000-000000000002', 'd5000000-0000-0000-0000-000000000001', 'L2', 2);
insert into public.quizzes (lesson_id, pass_mark, questions) values
 ('e5000000-0000-0000-0000-000000000001', 0.6,
  '[{"id":"q1","text":"1","options":["r","w"],"correct_index":0,"explanation":"e1"},
    {"id":"q2","text":"2","options":["r","w"],"correct_index":0,"explanation":"e2"},
    {"id":"q3","text":"3","options":["r","w"],"correct_index":0,"explanation":"e3"},
    {"id":"q4","text":"4","options":["r","w"],"correct_index":0,"explanation":"e4"}]'),
 ('e5000000-0000-0000-0000-000000000002', 0.6,
  '[{"id":"q5","text":"5","options":["r","w"],"correct_index":0,"explanation":"e5"}]');
insert into public.assignments (course_id, rule) values
 ('c5000000-0000-0000-0000-000000000001', '{"unit_ids":["a5000000-0000-0000-0000-000000000002"]}');

-- ------------------------------------------------------- skills and tags
select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select lives_ok($$insert into public.skills (id, name) values
  ('55000000-0000-0000-0000-00000000000a', 'Asking questions'),
  ('55000000-0000-0000-0000-00000000000b', 'Product knowledge')$$, 'admin adds skills');
select throws_ok($$insert into public.skills (name) values ('asking questions ')$$, '23505', null, 'skill names are unique, ignoring case and spaces');
select lives_ok($$insert into public.question_skills (lesson_id, question_id, skill_id) values
  ('e5000000-0000-0000-0000-000000000001', 'q1', '55000000-0000-0000-0000-00000000000a'),
  ('e5000000-0000-0000-0000-000000000001', 'q2', '55000000-0000-0000-0000-00000000000a'),
  ('e5000000-0000-0000-0000-000000000001', 'q3', '55000000-0000-0000-0000-00000000000b'),
  ('e5000000-0000-0000-0000-000000000001', 'q4', '55000000-0000-0000-0000-00000000000b'),
  ('e5000000-0000-0000-0000-000000000002', 'q5', '55000000-0000-0000-0000-00000000000a')$$, 'admin tags questions');
reset role;

select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000004', true);
set local role authenticated;
select is((select count(*)::int from public.skills), 2, 'staff can read the skill list');
select throws_ok($$insert into public.skills (name) values ('Mine')$$, '42501', null, 'staff cannot add skills');
select is((select count(*)::int from public.question_skills), 0, 'staff cannot read the tags');
select throws_ok($$insert into public.question_skills values ('e5000000-0000-0000-0000-000000000001', 'q9', '55000000-0000-0000-0000-00000000000a')$$, '42501', null, 'staff cannot tag');
select throws_ok($$select * from public.quiz_answers$$, '42501', null, 'staff cannot read stored answers');

-- ------------------------------------------------------ quiz evidence
select is((public.my_mastery()) -> 'skills', '[]'::jsonb, 'nothing yet before any answers');
select ok((public.record_watch_progress('e5000000-0000-0000-0000-000000000001', 0.95)).watched_at is not null, 'L1 watched');
select public.check_quiz_answer('e5000000-0000-0000-0000-000000000001', 'q1', 0);
select public.check_quiz_answer('e5000000-0000-0000-0000-000000000001', 'q2', 0);
select public.check_quiz_answer('e5000000-0000-0000-0000-000000000001', 'q3', 1);
select public.check_quiz_answer('e5000000-0000-0000-0000-000000000001', 'q4', 0);
select is((public.record_quiz_attempt('e5000000-0000-0000-0000-000000000001', '{}')) ->> 'correct_count', '3', 'quiz scored from the stored answers');

select is(jsonb_array_length((public.my_mastery()) -> 'skills'), 2, 'both skills show once answered');
select is((select s ->> 'level' from jsonb_array_elements((public.my_mastery()) -> 'skills') s where s ->> 'name' = 'Asking questions'),
  'not_enough', 'two answers is not enough for a level');
select ok(not ((public.my_mastery()) -> 'skills' -> 0 ? 'pct'), 'staff never get a percentage');

-- Redoing the quiz does not add evidence.
select public.check_quiz_answer('e5000000-0000-0000-0000-000000000001', 'q1', 0);
select public.check_quiz_answer('e5000000-0000-0000-0000-000000000001', 'q2', 0);
select public.record_quiz_attempt('e5000000-0000-0000-0000-000000000001', '{"q3":0,"q4":0}');
select is((select s ->> 'level' from jsonb_array_elements((public.my_mastery()) -> 'skills') s where s ->> 'name' = 'Asking questions'),
  'not_enough', 'redoing a quiz you have seen the answers to does not count again');
reset role;

-- ------------------------------------------------ quick check evidence
insert into public.retests (id, user_id, module_id, due_at, status) values
 ('f5000000-0000-0000-0000-000000000001', 'b5000000-0000-0000-0000-000000000004', 'd5000000-0000-0000-0000-000000000001', now() - interval '1 hour', 'sent')
on conflict (user_id, module_id) do update set due_at = excluded.due_at, status = 'sent', id = excluded.id;
select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000004', true);
set local role authenticated;
select public.check_retest_answer((select id from public.retests where user_id = 'b5000000-0000-0000-0000-000000000004'), 'q1', 0);
select public.check_retest_answer((select id from public.retests where user_id = 'b5000000-0000-0000-0000-000000000004'), 'q2', 1);
-- Asking questions: quiz q1 right, q2 right (weight 1 each); check q1 right,
-- q2 wrong (weight 3 each): 5 of 8 = 63%, Getting there.
select is((select s ->> 'level' from jsonb_array_elements((public.my_mastery()) -> 'skills') s where s ->> 'name' = 'Asking questions'),
  'getting_there', 'quick check answers count more and give a level');
select throws_ok($$select * from public.skills_report()$$, 'P0001', 'not allowed', 'staff cannot see the percentages report');
reset role;

-- ----------------------------------------- managers see %, in scope only
select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select is((select pct from public.skills_report() where email = 'floor1@ms.test' and skill_name = 'Asking questions'), 63,
  'the manager above sees the percentage');
select is((select level from public.skills_report() where email = 'floor1@ms.test' and skill_name = 'Asking questions'), 'getting_there',
  'and the level');
reset role;
select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select is((select count(*)::int from public.skills_report() where email = 'floor1@ms.test'), 0, 'a manager elsewhere sees nothing');
reset role;
select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select ok((select count(*)::int from public.skills_report() where email = 'floor1@ms.test') = 2, 'an admin sees everyone');
reset role;

-- ------------------------------------------------------------- drills
select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000004', true);
set local role authenticated;
create temp table d as select public.build_my_drill(3) as j;
select is((select (j ->> 'valid')::boolean from d), true, 'a drill is built');
select ok((select jsonb_array_length(j -> 'questions') between 1 and 3 from d), 'up to three questions');
select ok((select not (j::text like '%correct_index%') from d), 'the drill does not give away answers');
select ok((select not exists (select 1 from jsonb_array_elements(j -> 'questions') x where x ->> 'id' = 'q5') from d),
  'only questions from lessons already done');
select is((public.build_my_drill(3)) ->> 'drill_id', (select j ->> 'drill_id' from d), 'an unfinished drill is picked up again');

select is((public.check_drill_answer((select (j ->> 'drill_id')::uuid from d), (select j -> 'questions' -> 0 ->> 'id' from d), 0)) ->> 'correct',
  'true', 'drill answers are marked');
select is((public.check_drill_answer((select (j ->> 'drill_id')::uuid from d), (select j -> 'questions' -> 0 ->> 'id' from d), 1)) ->> 'correct',
  'true', 'the first drill answer stands');
select throws_ok(format($$select public.check_drill_answer(%L, 'nope', 0)$$, (select j ->> 'drill_id' from d)),
  'P0001', 'question not found', 'only the drill''s own questions');
select is((public.finish_my_drill((select (j ->> 'drill_id')::uuid from d))) ->> 'correct_count', '1', 'finishing counts the right answers');
select throws_ok(format($$select public.check_drill_answer(%L, %L, 0)$$, (select j ->> 'drill_id' from d), (select j -> 'questions' -> 1 ->> 'id' from d)),
  'P0001', 'this drill is not available', 'no answers after finishing');
select is(((public.my_mastery()) ->> 'drills_today')::int, 1, 'drills today are counted');
select is((public.build_my_drill(1)) ->> 'reason', 'daily_limit', 'there is a daily limit');
reset role;

-- Someone else's drill.
select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000002', true);
set local role authenticated;
select throws_ok(format($$select public.finish_my_drill(%L)$$, (select j ->> 'drill_id' from d)),
  'P0001', 'this drill is not available', 'another person''s drill is refused');
select is((public.build_my_drill(3)) ->> 'reason', 'nothing_yet', 'nothing to drill before any lessons are done');
reset role;

-- ------------------------------------------------------------- fading
update public.quiz_answers set answered_at = now() - interval '60 days' where user_id = 'b5000000-0000-0000-0000-000000000004';
update public.retest_answers set answered_at = now() - interval '60 days';
update public.drill_answers set answered_at = now() - interval '60 days';
select set_config('request.jwt.claim.sub', 'b5000000-0000-0000-0000-000000000004', true);
set local role authenticated;
select is((select (s ->> 'fading')::boolean from jsonb_array_elements((public.my_mastery()) -> 'skills') s where s ->> 'name' = 'Asking questions'),
  true, 'a skill not answered for 30 days is fading');
reset role;

-- --------------------------------------------------------------- grants
select ok(not has_function_privilege('authenticated', 'public._skill_mastery(uuid)', 'execute'), 'the scoring helper is internal');
select ok(not has_function_privilege('authenticated', 'public._skill_evidence(uuid)', 'execute'), 'the evidence helper is internal');
select ok(not has_function_privilege('anon', 'public.my_mastery()', 'execute'), 'anon cannot read mastery');
select ok(not has_function_privilege('anon', 'public.build_my_drill(integer)', 'execute'), 'anon cannot start a drill');

select * from finish();
rollback;
