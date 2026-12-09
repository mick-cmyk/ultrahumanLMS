# Question maker: add a skill to each question

The LMS now tracks **mastery**: each question tests one skill, and every answer
counts towards that skill. Staff see a level (Learning, Getting there,
Confident, Mastered); managers see a percentage.

The LMS reads the skill from the question maker's **LMS lesson (JSON)**
download. One small change in QuestionForge is all it needs.

## The change

Add an optional `skill` to each question in the lesson file. It's the name of
the skill, as plain text:

```json
{
  "format": "learnforge-lesson",
  "version": 1,
  "lesson": {
    "questions": [
      {
        "id": "4e09f26e-...",
        "text": "A customer tells you they want a smart ring that...",
        "options": ["Ask them how often...", "Explain that...", "Position the Ring Pro..."],
        "correct_index": 0,
        "explanation": "The consultative approach means...",
        "skill": "Asking questions first"
      }
    ]
  }
}
```

- Keep `version` at 1. Files without `skill` still import exactly as before.
- Up to 80 characters. Plain words staff understand, like "Asking questions
  first", "Matching the product to the customer", "BUGG range", "Handling price
  objections".
- **Use the same names across all lessons for a client.** The LMS has one skill
  list per site; the name is how it matches. Case and extra spaces don't
  matter ("asking questions first" matches "Asking questions first").
- A name the site doesn't have yet is added to its skill list on import. Admins
  can rename or merge skills on the **Skill list** page, so a typo isn't fatal,
  but a fixed list per client keeps things tidy.

## Suggested way to pick the skill in QuestionForge

QuestionForge already works out the lesson's **idea** and reads the transcript.
A good fit:

1. Keep a short skill list per client (5 to 10 broad skills).
2. When generating questions, choose the best-matching skill from that list
   for each question (or let the author pick from a dropdown).
3. Write it into `skill` in the LMS lesson download.

## Existing courses

Courses imported before this change have no skills. Either:

- re-download the lesson files from QuestionForge with skills and import them
  again on each lesson (on a live course the questions go through review as
  usual; the skill tags apply straight away), or
- pick a skill under each question in the course builder.

The **Skill list** page shows which courses still have questions without a skill.

# Question maker: hints and explanations (December 2026)

Two more things the LMS now uses from each question in the lesson file.

## `explanation` is now required to go live

Staff see the explanation straight after they answer, right or wrong. The
LMS won't let a question go live without one (the course check and question
review both block it), so please make sure QuestionForge always writes one:
a sentence or two on why the right answer is right.

## `hint` (optional)

When someone gets a question wrong on the quiz or in a drill, they now get one
hint and one more try before the answer is shown. Only their first answer
counts towards their score.

```json
{
  "id": "4e09f26e-...",
  "text": "A customer tells you they want a smart ring that...",
  "options": ["Ask them how often...", "Explain that...", "Position the Ring Pro...", "Offer a discount"],
  "correct_index": 0,
  "explanation": "The consultative approach means...",
  "hint": "Think about what you need to know before you recommend anything.",
  "skill": "Asking questions first"
}
```

- Optional, plain text, up to 300 characters. Keep `version` at 1.
- Point them in the right direction without giving the answer away.
- With no `hint`, the LMS crosses out one wrong answer instead (only on
  questions with 4 or more answers, so a real choice is left).
- A written hint is used on questions with 3 or more answers. Questions with 2
  answers go straight to the answer: a second try would be a free pick.
- The quick check a few days later never gives hints: it's the proof the
  learning stuck.
- The CSV template has a matching optional `hint` column.
