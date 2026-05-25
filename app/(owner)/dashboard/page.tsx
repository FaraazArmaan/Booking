// Pass-1 placeholder owner dashboard. Sole purpose: be a destination so
// signup has somewhere to redirect to. Pass 2 (me + signin + switcher)
// will fill this out properly.
//
// Reading the session here exercises the cookie → session → user chain
// end-to-end, which gives the manual #16 smoke test a visible proof
// that authentication wired through correctly.

import { redirect } from 'next/navigation';
import { getSession } from '@/modules/iams';

export default async function OwnerDashboardPage() {
  const current = await getSession();
  if (!current) {
    redirect('/signup');
  }

  return (
    <main style={{ padding: '2rem', fontFamily: 'system-ui, sans-serif' }}>
      <h1>Owner dashboard</h1>
      <p>
        Welcome, <strong>{current.user.name}</strong>!
      </p>
      {current.tenant ? (
        <p>
          You&apos;re signed in as the owner of <strong>{current.tenant.name}</strong> (
          {current.tenant.businessType}).
        </p>
      ) : (
        <p>No active tenant on this session.</p>
      )}
      <p style={{ marginTop: '2rem', color: '#888' }}>
        (Placeholder page — Pass 2 will build out the real dashboard, signout,
        and shop switcher.)
      </p>
    </main>
  );
}
