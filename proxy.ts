import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { SEEN_COOKIE, idleState } from '@/lib/idle';

// Refreshes the auth session on every request and bounces anyone who isn't
// logged in to /login. Auth callback routes stay reachable logged-out.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Do not run code between createServerClient and auth.getUser() --
  // it makes sessions randomly drop.
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  // A magic link can land on any path (it goes to the project's Site URL).
  // If it carries a PKCE `code`, hand it to the callback route to exchange.
  const code = request.nextUrl.searchParams.get('code');
  if (code && !pathname.startsWith('/auth/callback')) {
    const url = request.nextUrl.clone();
    url.pathname = '/auth/callback';
    return NextResponse.redirect(url);
  }

  // The home page shows the public landing page when logged out.
  // The emailed re-test link is /retest/<token>. That landing page and the
  // route behind its Start button must work logged out, because they are what
  // creates the session. Everything else under /retest (the check itself) and
  // grading at /api/retest need a login.
  const isPublic =
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/auth') ||
    /^\/retest\/[^/]+\/?$/.test(pathname) ||
    pathname === '/api/retest/start' ||
    // Self-registration: the sign-up pages and the route behind them.
    pathname === '/register' ||
    /^\/register\/[^/]+\/?$/.test(pathname) ||
    pathname === '/api/register';

  // Signed out after 28 days without use (lib/idle.ts). The clock is cleared
  // whenever someone is logged out, so the next login starts fresh.
  if (user) {
    const idle = idleState(request.cookies.get(SEEN_COOKIE)?.value, Date.now());
    if (idle === 'expired') {
      await supabase.auth.signOut({ scope: 'local' });
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.search = '?error=idle';
      const out = pathname.startsWith('/api/')
        ? NextResponse.json({ error: 'You have been logged out. Log in again to carry on.' }, { status: 401 })
        : NextResponse.redirect(url, 303);
      // Carry over the cleared session cookies, and any the sign-out missed.
      response.cookies.getAll().forEach((c) => out.cookies.set(c));
      request.cookies.getAll().forEach((c) => {
        if (/^sb-.*-auth-token/.test(c.name)) out.cookies.set(c.name, '', { path: '/', maxAge: 0 });
      });
      out.cookies.set(SEEN_COOKIE, '', { path: '/', maxAge: 0 });
      return out;
    }
    if (idle === 'stamp') {
      response.cookies.set(SEEN_COOKIE, String(Date.now()), {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: request.nextUrl.protocol === 'https:',
        maxAge: 400 * 24 * 60 * 60,
      });
    }
  } else if (request.cookies.has(SEEN_COOKIE) && userError?.name !== 'AuthRetryableFetchError') {
    response.cookies.set(SEEN_COOKIE, '', { path: '/', maxAge: 0 });
  }

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    const out = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => out.cookies.set(c));
    return out;
  }

  if (user && pathname.startsWith('/login')) {
    const url = request.nextUrl.clone();
    url.pathname = '/';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  // Static assets (including lesson media) skip the session check entirely --
  // otherwise a <video src> would be redirected to /login instead of streaming.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sample-videos|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mp4|webm|m4v|mp3|vtt)$).*)',
  ],
};
