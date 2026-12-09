import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// POST /api/drill
//   { action: 'check', drill_id, question_id, chosen, hints? }  marks one answer (the first answer stands);
//        with hints, a wrong first answer gets one hint and one retry before the reveal
//   { action: 'finish', drill_id }                       closes the drill and returns the score and level
// The database checks the drill belongs to the person.
export async function POST(request: Request) {
  let b: { action?: unknown; drill_id?: unknown; question_id?: unknown; chosen?: unknown; hints?: unknown };
  try {
    b = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (typeof b.drill_id !== 'string') return NextResponse.json({ error: 'drill_id is required' }, { status: 400 });
  const supabase = await createClient();

  const { data, error } =
    b.action === 'check' && typeof b.question_id === 'string' && typeof b.chosen === 'number'
      ? await supabase.rpc('check_drill_answer', { p_drill_id: b.drill_id, p_question_id: b.question_id, p_chosen: b.chosen, p_hints: b.hints === true })
      : b.action === 'finish'
        ? await supabase.rpc('finish_my_drill', { p_drill_id: b.drill_id })
        : { data: null, error: { message: 'Unknown action' } };

  if (error) {
    const status = /not authenticated/.test(error.message) ? 401 : 400;
    return NextResponse.json({ error: error.message }, { status });
  }
  return NextResponse.json(data);
}
