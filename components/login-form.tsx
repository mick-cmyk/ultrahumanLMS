'use client';

import { getBrand } from '@/brands';
import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { microsoftLabel } from '@/lib/microsoft';

const brand = getBrand();

// Remembers, in this tab only, that a code was asked for.
const PENDING = 'login-pending';

type Props = {
  /** Focus the email box on load. True on /login, false on the landing page. */
  autoFocus?: boolean;
  /** Heading level and wording differ between the full page and the landing card. */
  variant?: 'page' | 'card';
  /** The general sign-up page is on: offer it to an email with no account. */
  signupOpen?: boolean;
};

function Form({ autoFocus = false, variant = 'page', signupOpen = false }: Props) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error' | 'unknown' | 'wait'>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  // Seconds left before another link can be asked for. The sign-in service
  // allows one link per email address a minute.
  const [wait, setWait] = useState(0);
  const linkError = searchParams.get('error');
  // The emailed code. Company email scanners use up one-tap links, so the
  // email has a code to type here instead.
  const [code, setCode] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState('');
  const [notice, setNotice] = useState('');
  const codeRef = useRef<HTMLInputElement>(null);
  const Heading = variant === 'page' ? 'h1' : 'h2';

  // Some magic links come back with the session in the URL fragment (the
  // implicit flow) rather than as a ?code= (PKCE). The server can't see a
  // fragment, so those land here logged-out. Instantiating the browser client
  // lets it read the fragment and persist the session, then we continue on.
  useEffect(() => {
    if (!window.location.hash.includes('access_token')) return;
    const supabase = createClient();
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        window.history.replaceState(null, '', window.location.pathname);
        router.replace('/');
        router.refresh();
      }
    });
  }, [router]);

  // Phones often reload the page while someone is in their email app, so come
  // back to the code box rather than an empty form.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') as { email: string; at: number } | null;
      if (saved && Date.now() - saved.at < 2 * 3600_000) {
        setEmail(saved.email);
        setStatus('sent');
      }
    } catch {
      /* storage blocked: they can use "I already have a code" */
    }
  }, []);
  useEffect(() => {
    if (status === 'sent') codeRef.current?.focus();
  }, [status]);

  // Count the wait down once a second; the message updates as it goes.
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  function forget() {
    try {
      sessionStorage.removeItem(PENDING);
    } catch {
      /* nothing stored */
    }
    setCode('');
    setCodeError('');
    setNotice('');
    setStatus('idle');
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setCodeBusy(true);
    setCodeError('');
    setNotice('');
    try {
      const { error } = await createClient().auth.verifyOtp({ email: email.trim(), token: code, type: 'email' });
      if (error) {
        setCodeError(
          error.status === 429
            ? 'Too many tries. Wait five minutes, then try again.'
            : error.status === 403
              ? 'That code is not right, or it has expired. Check the newest email from us, or ask for a new code.'
              : 'Could not check that code. Check your connection and try again.'
        );
        return;
      }
      try {
        sessionStorage.removeItem(PENDING);
      } catch {
        /* nothing stored */
      }
      // A full page load, so every part of the site sees the new login.
      window.location.assign('/');
    } catch {
      setCodeError('Could not check that code. Check your connection and try again.');
    } finally {
      setCodeBusy(false);
    }
  }

  // Head office staff at a supplier that uses Microsoft 365 (brand setting).
  async function signInWithMicrosoft() {
    setStatus('sending');
    const { error } = await createClient().auth.signInWithOAuth({
      provider: 'azure',
      options: { scopes: 'email', redirectTo: `${window.location.origin}/auth/callback?via=microsoft` },
    });
    if (error) {
      setStatus('error');
      setErrorMessage('Could not open Microsoft sign-in. Try again, or use your email instead.');
    }
  }

  async function sendLink(e?: React.FormEvent) {
    e?.preventDefault();
    const resending = status === 'sent';
    // Demo accounts use .invalid addresses, which can never receive email.
    // Sending would only bounce and hurt the sending domain, so stop here.
    if (/\.invalid$/i.test(email.trim())) {
      setStatus('error');
      setErrorMessage("That's a demo account, so it can't get email. Ask whoever gave you the demo for a login link.");
      return;
    }
    if (!resending) setStatus('sending');
    setCodeError('');
    setNotice('');
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        // Accounts are created by your manager or the admin, never here.
        shouldCreateUser: false,
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) {
      if (/not found|signups not allowed/i.test(error.message)) {
        setStatus('unknown');
        return;
      }
      // Asked again too soon: one link per email address a minute.
      const seconds = error.message.match(/after (\d+) seconds?/i);
      if (resending) {
        if (seconds) setWait(Number(seconds[1]));
        setCodeError(
          seconds
            ? 'A code was sent less than a minute ago. Check your inbox and junk folder first.'
            : 'Could not send a new code. Wait a few minutes, then try again.'
        );
        return;
      }
      if (seconds) {
        setStatus('wait');
        setWait(Number(seconds[1]));
        return;
      }
      setStatus('error');
      setErrorMessage(
        error.status === 429
          ? 'A lot of login emails have gone out in the last hour. Wait a few minutes, then try again.'
          : 'Something went wrong sending your code. Try again in a minute.'
      );
      return;
    }
    try {
      sessionStorage.setItem(PENDING, JSON.stringify({ email: email.trim(), at: Date.now() }));
    } catch {
      /* storage blocked */
    }
    setCode('');
    setWait(60);
    if (resending) setNotice('A new code is on its way. Only the newest one works.');
    setStatus('sent');
  }

  if (status === 'sent') {
    return (
      <div className="space-y-4">
        <div className="space-y-1">
          <Heading className="text-xl font-semibold">Enter your code</Heading>
          <p className="text-gray-600">
            Type the code from the email we sent to <strong>{email.trim()}</strong>.
          </p>
        </div>
        <form onSubmit={verify} className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Code</span>
            <input
              ref={codeRef}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              aria-describedby={`code-help-${variant}`}
              className="w-full rounded border border-gray-300 bg-surface px-3 py-2.5 text-center text-2xl tracking-[0.3em]"
            />
          </label>
          <button
            type="submit"
            disabled={codeBusy || code.length < 6}
            className="w-full rounded bg-brand px-4 py-2.5 font-medium text-brand-fg hover:opacity-90 disabled:opacity-50"
          >
            {codeBusy ? 'Checking…' : 'Log in'}
          </button>
        </form>
        {codeError && (
          <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">
            {codeError}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-gray-600">
            {notice}
          </p>
        )}
        <p id={`code-help-${variant}`} className="text-sm text-gray-500">
          Not there after a minute? Check your junk or spam folder. Work email can take a while.
        </p>
        <div className="flex flex-wrap gap-x-4">
          <button
            type="button"
            disabled={wait > 0}
            onClick={() => sendLink()}
            className="min-h-11 text-sm underline disabled:no-underline disabled:opacity-60"
          >
            {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
          </button>
          <button type="button" onClick={forget} className="min-h-11 text-sm underline">
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <Heading className="text-xl font-semibold">
          {variant === 'page' ? `Log in to ${brand.name}` : 'Already on the team? Log in'}
        </Heading>
        <p className="text-gray-600">Enter your work email and we&apos;ll send you a login code.</p>
      </div>
      {linkError === 'microsoft' && (
        <div role="alert" className="space-y-2 rounded bg-amber-50 p-3 text-sm text-amber-800">
          <p>
            That Microsoft account isn&apos;t set up here. Use the email you were added with, or ask your manager.
          </p>
          {signupOpen && (
            <Link href="/register" className="inline-block font-medium underline">
              Ask for access
            </Link>
          )}
        </div>
      )}
      {linkError && linkError !== 'microsoft' && (
        <p className="rounded bg-amber-50 p-3 text-sm text-amber-800">
          {linkError === 'idle'
            ? 'You were logged out because you had not been here for 28 days. Enter your email to log in again.'
            : 'That login link has expired or was already used. Enter your email to get a code instead.'}
        </p>
      )}
      <form onSubmit={sendLink} className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Email</span>
          <input
            id={`login-email-${variant}`}
            type="email"
            required
            autoFocus={autoFocus}
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full rounded border border-gray-300 bg-surface px-3 py-2.5"
          />
        </label>
        <button
          type="submit"
          disabled={status === 'sending' || (status === 'wait' && wait > 0)}
          className="w-full rounded bg-brand px-4 py-2.5 font-medium text-brand-fg hover:opacity-90 disabled:opacity-50"
        >
          {status === 'sending' ? 'Sending…' : status === 'wait' && wait > 0 ? `Try again in ${wait}s` : 'Email me a code'}
        </button>
      </form>
      <button
        type="button"
        onClick={() => {
          const box = document.getElementById(`login-email-${variant}`) as HTMLInputElement | null;
          if (box?.reportValidity()) setStatus('sent');
        }}
        className="min-h-11 text-sm underline"
      >
        I already have a code
      </button>
      {brand.microsoftLogin?.enabled && (
        <div className="space-y-3">
          <p className="flex items-center gap-3 text-xs text-gray-500" aria-hidden="true">
            <span className="h-px flex-1 bg-gray-200" />
            or
            <span className="h-px flex-1 bg-gray-200" />
          </p>
          <button
            type="button"
            onClick={signInWithMicrosoft}
            disabled={status === 'sending'}
            className="flex w-full items-center justify-center gap-2.5 rounded border border-gray-300 bg-surface px-4 py-2.5 font-medium hover:bg-gray-50 disabled:opacity-50"
          >
            {/* The four-square Microsoft mark, as Microsoft's sign-in button guidelines ask. */}
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 21 21">
              <rect x="1" y="1" width="9" height="9" fill="#f25022" />
              <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
              <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
              <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
            </svg>
            {microsoftLabel(brand)}
          </button>
          <p className="text-xs text-gray-500">For head office staff with a work Microsoft account.</p>
        </div>
      )}
      {status === 'unknown' && (
        <div role="alert" className="space-y-3 rounded bg-amber-50 p-3 text-sm text-amber-800">
          {signupOpen ? (
            <>
              <p>
                There&apos;s no account for <strong>{email.trim()}</strong> yet. Check the spelling, or ask for access
                and tell us where you work.
              </p>
              <Link
                href="/register"
                onClick={() => {
                  // Carry the email over without putting it in the address bar.
                  try {
                    sessionStorage.setItem('signup-email', email.trim());
                  } catch {
                    /* storage blocked: they type it again */
                  }
                }}
                className="inline-block rounded bg-brand px-4 py-2 font-medium text-brand-fg hover:opacity-90"
              >
                Ask for access
              </Link>
            </>
          ) : (
            <p>We couldn&apos;t find that email. Check the spelling, or ask your manager to add you.</p>
          )}
        </div>
      )}
      {status === 'wait' && (
        <div className="space-y-1 rounded bg-amber-50 p-3 text-sm text-amber-800">
          {/* Only this line is announced; the ticking countdown below is not. */}
          <p role="alert" className="font-medium">A login code was sent to this email less than a minute ago.</p>
          <p>
            Check your inbox and junk folder first, it may already be there.{' '}
            {wait > 0
              ? `For safety, you can ask for a new one in ${wait} second${wait === 1 ? '' : 's'}.`
              : 'You can ask for a new one now.'}
          </p>
        </div>
      )}
      {status === 'error' && (
        <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">
          {errorMessage}
        </p>
      )}
    </div>
  );
}

export function LoginForm(props: Props) {
  return (
    <Suspense>
      <Form {...props} />
    </Suspense>
  );
}
