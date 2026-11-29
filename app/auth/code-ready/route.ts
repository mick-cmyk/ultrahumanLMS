// Says this version of the site can take a login code. auth:setup asks before
// it switches the login email to codes, so nobody is emailed a code the live
// site has no box for.
export function GET() {
  return new Response('login-code', { headers: { 'cache-control': 'no-store' } });
}
