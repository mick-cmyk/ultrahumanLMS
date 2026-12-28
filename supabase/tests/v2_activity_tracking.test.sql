-- Activity tracking and the Impact report: what goes in (page kinds only,
-- clamped seconds, rate limited, own row only), what comes out (scoped like
-- skills_report, nothing for staff), and first answers only.
-- Run with `supabase test db` (pgTAP), or `npm run test:db:local`.
begin;
select * from no_plan();

-- ---------------------------------------------------------------- fixtures
insert into public.units (id, parent_id, kind, name) values
 ('a8000000-0000-0000-0000-000000000001', null, 'supplier', 'Sup'),
 ('a8000000-0000-0000-0000-000000000002', 'a8000000-0000-0000-0000-000000000001', 'store', 'T1'),
 ('a8000000-0000-0000-0000-000000000003', 'a8000000-0000-0000-0000-000000000001', 'store', 'T2');
insert into auth.users (id, email) values
 ('b8000000-0000-0000-0000-000000000001', 'admin@at.test'),
 ('b8000000-0000-0000-0000-000000000002', 'mgr1@at.test'),
 ('b8000000-0000-0000-0000-000000000003', 'floor1@at.test'),
 ('b8000000-0000-0000-0000-000000000004', 'floor2@at.test'),
 ('b8000000-0000-0000-0000-000000000005', 'gone@at.test');
update public.users set role='admin', unit_id='a8000000-0000-0000-0000-000000000001' where id='b8000000-0000-0000-0000-000000000001';
update public.users set role='manager', unit_id='a8000000-0000-0000-0000-000000000002' where id='b8000000-0000-0000-0000-000000000002';
update public.users set role='learner', unit_id='a8000000-0000-0000-0000-000000000002' where id='b8000000-0000-0000-0000-000000000003';
update public.users set role='learner', unit_id='a8000000-0000-0000-0000-000000000003' where id='b8000000-0000-0000-0000-000000000004';
update public.users set role='learner', unit_id='a8000000-0000-0000-0000-000000000002', active=false where id='b8000000-0000-0000-0000-000000000005';
insert into public.user_scopes (user_id, unit_id) values ('b8000000-0000-0000-0000-000000000002', 'a8000000-0000-0000-0000-000000000002');

insert into public.courses (id, title, published) values ('c8000000-0000-0000-0000-000000000001', 'C', true);
insert into public.modules (id, course_id, title, sort_order) values
 ('d8000000-0000-0000-0000-000000000001', 'c8000000-0000-0000-0000-000000000001', 'M1', 1);
insert into public.lessons (id, module_id, title, sort_order) values
 ('e8000000-0000-0000-0000-000000000001', 'd8000000-0000-0000-0000-000000000001', 'L1', 1);
insert into public.quizzes (lesson_id, pass_mark, questions) values
 ('e8000000-0000-0000-0000-000000000001', 0.6,
  '[{"id":"q1","text":"1","options":["r","w"],"correct_index":0,"explanation":"e"},
    {"id":"q2","text":"2","options":["r","w"],"correct_index":0,"explanation":"e"}]');

-- ------------------------------------------------------------- collecting
select set_config('request.jwt.claim.sub', 'b8000000-0000-0000-0000-000000000003', true);
set local role authenticated;
select lives_ok($$select public.track_activity('page', '/', null, null, true)$$, 'the home page is recorded');
select lives_ok($$select public.track_activity('page', '/lessons/[id]', 'e8000000-0000-0000-0000-000000000001', null, true)$$, 'a lesson page is recorded');
select lives_ok($$select public.track_activity('page', '/lessons/[id]', 'e8000000-0000-0000-0000-000000000001')$$, 'again, on a computer');
select throws_ok($$select public.track_activity('page', '/lessons?search=pay rise')$$, 'P0001', 'invalid page', 'no query strings or typed text');
select throws_ok($$select public.track_activity('page', 'https://evil.example/')$$, 'P0001', 'invalid page', 'pages only, not addresses');
select lives_ok($$select public.track_activity('active', null, null, 30)$$, '30 active seconds');
select lives_ok($$select public.track_activity('active', null, null, 5000)$$, 'a huge number is cut to 60');
select lives_ok($$select public.track_activity('video', null, 'e8000000-0000-0000-0000-000000000001', 20)$$, 'video seconds');
select lives_ok($$select public.track_activity('video', null, 'e8000000-0000-0000-0000-00000000dead', 20)$$, 'video for a lesson that does not exist is ignored');
select throws_ok($$select public.track_activity('nonsense')$$, 'P0001', 'invalid kind', 'only known kinds');
select throws_ok($$select * from public.page_views$$, '42501', null, 'staff cannot read page views');
select throws_ok($$select * from public.activity_days$$, '42501', null, 'staff cannot read activity');
select throws_ok($$insert into public.activity_days (user_id, day, page_views) values ('b8000000-0000-0000-0000-000000000004', current_date, 999)$$,
  '42501', null, 'staff cannot write activity directly');
select throws_ok($$select * from public.impact_people(current_date - 30, current_date)$$, 'P0001', 'not allowed', 'staff cannot see the Impact report');
reset role;

select is((select page_views || '/' || mobile_views || '/' || active_seconds from public.activity_days where user_id = 'b8000000-0000-0000-0000-000000000003'),
  '3/2/90', 'pages, phone pages and active seconds add up (30 + 60)');
select is((select sum(seconds)::int from public.video_days where user_id = 'b8000000-0000-0000-0000-000000000003'), 20, 'video seconds add up');

-- Someone switched off is not recorded.
select set_config('request.jwt.claim.sub', 'b8000000-0000-0000-0000-000000000005', true);
set local role authenticated;
select public.track_activity('page', '/');
reset role;
select is((select count(*)::int from public.page_views where user_id = 'b8000000-0000-0000-0000-000000000005'), 0, 'inactive people are not recorded');

-- Rate limit: 120 a minute.
select set_config('request.jwt.claim.sub', 'b8000000-0000-0000-0000-000000000004', true);
set local role authenticated;
select count(public.track_activity('page', '/')) from generate_series(1, 130);
reset role;
select ok((select count(*) from public.page_views where user_id = 'b8000000-0000-0000-0000-000000000004') <= 120, 'flooding is capped');

-- --------------------------------------------- learning figures (first try)
insert into public.quiz_answers (user_id, lesson_id, attempt, question_id, chosen, correct, answered_at) values
 ('b8000000-0000-0000-0000-000000000003', 'e8000000-0000-0000-0000-000000000001', 0, 'q1', 1, false, now() - interval '2 days'),
 ('b8000000-0000-0000-0000-000000000003', 'e8000000-0000-0000-0000-000000000001', 0, 'q2', 0, true,  now() - interval '2 days'),
 ('b8000000-0000-0000-0000-000000000003', 'e8000000-0000-0000-0000-000000000001', 1, 'q1', 0, true,  now() - interval '1 day');
insert into public.retests (id, user_id, module_id, due_at, status, attempts, passed_at) values
 ('f8000000-0000-0000-0000-000000000001', 'b8000000-0000-0000-0000-000000000003', 'd8000000-0000-0000-0000-000000000001', now() - interval '1 hour', 'passed', 1, now());
insert into public.retest_answers (retest_id, attempt, question_id, chosen, lesson_id, correct) values
 ('f8000000-0000-0000-0000-000000000001', 0, 'q1', 0, 'e8000000-0000-0000-0000-000000000001', true),
 ('f8000000-0000-0000-0000-000000000001', 0, 'q2', 0, 'e8000000-0000-0000-0000-000000000001', true);

select set_config('request.jwt.claim.sub', 'b8000000-0000-0000-0000-000000000002', true);
set local role authenticated;
create temp table ip as select * from public.impact_people(current_date - 30, current_date);
select is((select count(*)::int from ip where email = 'floor2@at.test'), 0, 'a manager sees only their branch');
select is((select page_views from ip where email = 'floor1@at.test'), 3, 'pages opened');
select is((select active_days from ip where email = 'floor1@at.test'), 1, 'days active');
select is((select quiz_answers || '/' || quiz_correct from ip where email = 'floor1@at.test'), '2/1', 'first quiz answers only (the redo does not count)');
select is((select check_answers || '/' || check_correct from ip where email = 'floor1@at.test'), '2/2', 'quick check answers');
select is((select checks_taken || '/' || checks_passed || '/' || checks_passed_first from ip where email = 'floor1@at.test'), '1/1/1', 'quick checks taken and passed first time');
select is((select missed || '/' || recovered from ip where email = 'floor1@at.test'), '1/1', 'missed first time, right in the quick check later');
select is((select video_seconds from ip where email = 'floor1@at.test'), 20, 'video seconds');
select is((select active_days from public.impact_people(current_date - 60, current_date - 31) where email = 'floor1@at.test'), 0, 'the period is respected');

select is((select count(*)::int from public.impact_weeks(12)), 12, 'twelve weeks');
select is((select active_people from public.impact_weeks(1)), 1, 'this week, active people in scope');
select is((select sum(views)::int from public.impact_hours(current_date - 1, current_date)), 3, 'pages by hour, in scope');
select is((select viewers || '/' || views from public.impact_lessons(current_date - 30, current_date) where lesson_title = 'L1'), '1/2', 'lesson viewers and views');
reset role;

select set_config('request.jwt.claim.sub', 'b8000000-0000-0000-0000-000000000001', true);
set local role authenticated;
select ok((select page_views from public.impact_people(current_date - 30, current_date) where email = 'floor2@at.test') > 0, 'an admin sees everyone');
reset role;

-- ------------------------------------------------------------- grants
select ok(not has_function_privilege('anon', 'public.track_activity(text, text, uuid, integer, boolean)', 'execute'), 'anon cannot track');
select ok(not has_function_privilege('anon', 'public.impact_people(date, date)', 'execute'), 'anon cannot report');
select ok(not has_function_privilege('authenticated', 'public._impact_scope()', 'execute'), 'the scope helper is internal');
select ok(not has_function_privilege('authenticated', 'public._sydney_day(timestamptz)', 'execute'), 'the day helper is internal');

select * from finish();
rollback;
