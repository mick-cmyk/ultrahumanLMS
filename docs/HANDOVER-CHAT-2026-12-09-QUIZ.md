# Handover from Chat: quiz improvements (9 Dec 2026)

Four changes to how quizzes, drills and quick checks work, agreed with Mick on 9 Dec 2026 after a research review of quiz design. Research doc (for the reasoning, not needed to build): https://claude.ai/artifact/15CP4zw6T6eYEhFd94dqGo

Build in the demo folder as usual, test, then release as the next version. **No AI or external API in any of this** (Mick's call: no AI coach, no AI marking).

Check `git status` before starting: on 9 Dec the folder had staged and partly deleted Knowledge Hub files (`app/kb`, `app/api/kb`, `docs/KNOWLEDGE-HUB-PLAN.md`) from another session. Don't commit those with this work.

## 1. Every question must have an explanation

Already built: quiz and quick check mark each answer straight away and show the question maker's explanation (`app/lessons/[id]/quiz.tsx`, `check_quiz_answer`, `check_retest_answer`). This is the single biggest effect in the research, so close the gap:

- Question review and the course builder refuse to publish a question with an empty or missing `explanation`, with plain wording ("Add a short explanation of why this answer is right. Staff see it after they answer.").
- Existing live questions without one: list them on the admin side (a count and a link) rather than blocking anything already published.
- Explanation shows after a wrong answer AND after a right one (unsure right answers are forgotten fastest without it). Check that's true in the quick check as well as the quiz.

## 2. Bring missed questions back

Data already exists: first answers with right or wrong in `quiz_answers`, `drill_answers`, `retest_answers`. Only first answers count towards scores and mastery, and that must stay true.

- **End of the same quiz:** after the last question, re-ask the ones the learner got wrong (in a new order). These re-asks are practice only: not stored as first answers, no effect on pass/fail or mastery. Keep asking a missed question until it's answered right once, at most twice more, then move on.
- **Next drill:** `build_my_drill` should put this person's recently missed questions (first answer wrong in the last 30 days, from quiz, drill or quick check) ahead of random ones within the chosen skill. If none, current behaviour. Also allow drills to draw missed questions from untagged lessons only if that's easy; otherwise skip.
- **Quick check (re-test):** when building a re-test (`build_my_retest`), include questions the person missed on the quiz for that module first, then fill with the rest as now. Don't change the re-test count or the 5-day timing.
- New or changed functions follow the privilege allowlist and lockdown pattern; add database tests (missed questions come first; first-answer-only scoring unchanged; re-asks don't write first answers).

## 3. One hint, one retry, then reveal

Applies to the quiz after a video and to drills. **Not** to the quick check (re-test), which stays one attempt: it's the proof of retention.

- First answer wrong: don't reveal yet. Show a hint and let them try once more.
- **Hint source (agreed default, Mick can change):**
  - If the question has a hand-written `hint` (new optional field), show it.
  - Otherwise cross out one wrong option they didn't pick (never the right one), with the line "One wrong answer removed. Try again."
  - Questions with only two options: no cross-out, just show the hint if there is one, else go straight to the reveal.
- Second answer, right or wrong: reveal the correct answer and the explanation as now.
- Only the first answer counts (store it as now). The retry is recorded nowhere that affects scores; storing it for reporting is fine if simple.
- Add optional `hint` (string, up to about 300 characters) to the question shape: course builder field, lesson import, question review, and the question maker's lesson export spec (`docs/QUESTION-MAKER-SKILLS.md` or a new note). Old questions without it keep working.
- Screen reader: announce the hint and the crossed-out option; the crossed-out option is disabled, not hidden.

## 4. First-try score per question (admin report)

New page under Reporting, admin only (viewers and managers can see it for their scope only if that's simple; otherwise admin only):

- One row per question: course, lesson, question text (shortened), first-try % correct, number of first answers, and the most-picked wrong option.
- Use first answers from the quiz only for the main figure; show the quick check first-try % in its own column where there's data.
- Flags: under 70% first-try correct = "Check this question" (likely confusing or not covered in the video); over 95% with at least 20 answers = "Very easy". Hide flags under 10 answers.
- Sort by lowest first. Link each row to the question in the builder.
- Reads through a security-definer function scoped like `skills_report`; no service key in the page. Database tests for scope.

## Out of scope

- AI hints, AI marking, chatbot coach.
- Confidence ratings ("sure / not sure"): researched, worth doing later, not in this round.
- Changing re-test timing or pass marks.

## Done means

- Typecheck, Vitest and database tests pass; new tests cover sections 2 to 4.
- Checked as a real learner (quiz, drill, quick check) and as an admin (report), per CLAUDE.md.
- Released with `release:mark`, then each client folder updated. Note in `docs/HANDOVER.md`.
