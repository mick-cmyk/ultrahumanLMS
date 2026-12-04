import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { safeNext } from '@/lib/safe-redirect';
import { getProfile } from '@/lib/auth';

// PKCE landing, for Sign in with Microsoft (?via=microsoft) and old login links.
// A refused Microsoft sign-in comes back with ?error=..., and someone who is
// not active on the People list is signed straight out again; both go to
// /login?error=microsoft, which never says whether an email has an account.
//
// Originally the magic-link landing. Hosted Supabase's default email template sends the
// user to the project's Site URL with `?code=...`; exchanging that code sets
// the session cookies. (The `token_hash` variant is handled by /auth/confirm,
// which is what a customised email template uses.)
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = safeNext(searchParams.get('next'));
  const microsoft = searchParams.get('via') === 'microsoft';
  const refused = new URL(microsoft ? '/login?error=microsoft' : '/login?error=link', origin);

  if (code && !searchParams.get('error')) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      if (microsoft && !(await getProfile())) {
        // Signed in at Microsoft, but not active here: undo it.
        await supabase.auth.signOut({ scope: 'local' });
        return NextResponse.redirect(refused);
      }
      return NextResponse.redirect(new URL(next, origin));
    }
  }

  return NextResponse.redirect(refused);
}
