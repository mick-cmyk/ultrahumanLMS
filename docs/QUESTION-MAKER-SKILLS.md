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
