import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { loadCourseTree } from '@/lib/course-tree';
import { bunnyConfigured } from '@/lib/bunny';
import { CourseEditor, type Pictures, type SkillTags } from './course-editor';
import { coverUrl, videoFrames, videoThumbnails } from '@/lib/thumbnails';

export const metadata = { title: 'Edit course' };

export default async function EditCoursePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole(['admin']);
  const { id } = await params;
  const supabase = await createClient();
  const tree = await loadCourseTree(supabase, id);
  if (!tree) notFound();

  // Pictures: video thumbnails from Bunny, the course cover from storage.
  const thumbs = await videoThumbnails();
  const videoLessons = tree.modules.flatMap((m) => m.lessons).filter((l) => l.bunny_video_id);
  const lessons: Pictures['lessons'] = {};
  await Promise.all(
    videoLessons.map(async (l) => {
      const v = l.bunny_video_id!.toLowerCase();
      lessons[l.id] = { thumbnail: thumbs.get(v) ?? null, frames: await videoFrames(v) };
    })
  );
  const firstThumb = videoLessons.map((l) => lessons[l.id]?.thumbnail).find(Boolean) ?? null;
  // Skills for Mastery: the site's list and this course's question tags.
  const lessonIds = tree.modules.flatMap((m) => m.lessons.map((l) => l.id));
  const [{ data: skillRows }, { data: tagRows }] = await Promise.all([
    supabase.from('skills').select('id, name').order('sort_order').order('name'),
    lessonIds.length
      ? supabase.from('question_skills').select('lesson_id, question_id, skill_id').in('lesson_id', lessonIds)
      : Promise.resolve({ data: [] as { lesson_id: string; question_id: string; skill_id: string }[] }),
  ]);
  const skills: SkillTags = {
    skills: (skillRows ?? []) as SkillTags['skills'],
    tags: Object.fromEntries((tagRows ?? []).map((t) => [`${t.lesson_id}:${t.question_id}`, t.skill_id])),
  };
  const pictures: Pictures = { cover: coverUrl(tree.cover_path), fallback: firstThumb, lessons };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/build" className="text-sm text-gray-500 underline">
            &larr; Courses
          </Link>
          <h1 className="mt-2 text-xl font-semibold">{tree.title}</h1>
          <p className="text-sm text-gray-600">
            {tree.published
              ? 'Published. Changes show to staff straight away.'
              : 'Draft. Staff can\'t see it yet.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        {tree.modules.length > 0 && (
          <a
            href="#scorm-export"
            className="inline-flex min-h-11 items-center rounded border border-gray-300 px-4 py-2 font-medium hover:bg-gray-50"
          >
            Download SCORM
          </a>
        )}
        <Link
          href={`/build/${tree.id}/check`}
          className="inline-flex min-h-11 items-center rounded bg-brand px-4 py-2 font-medium text-brand-fg hover:opacity-90"
        >
          {tree.published ? 'Check course' : 'Check and publish'}
        </Link>
        </div>
      </div>
      {!bunnyConfigured() && (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">
          Bunny isn&apos;t connected on this site yet, so videos won&apos;t play. You can still build
          the course. Ask your developer to add the Bunny library settings before publishing.
        </p>
      )}
      <CourseEditor course={tree} pictures={pictures} skills={skills} lookupAvailable={Boolean(process.env.BUNNY_STREAM_API_KEY)} />
    </div>
  );
}
