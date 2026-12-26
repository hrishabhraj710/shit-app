'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';

const PROTECTED_PREFIXES = ['/dashboard', '/practice', '/mastery', '/history', '/profile', '/projects'];

export default function ProtectedRouteGuard() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const isProtected = PROTECTED_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );
    if (!isProtected) return;

    let cancelled = false;
    fetch('/api/auth/me', { cache: 'no-store' })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { authenticated?: boolean };
        if (!cancelled && !data.authenticated) {
          const query = typeof window !== 'undefined' ? window.location.search : '';
          router.replace(`/login?next=${encodeURIComponent(pathname + query)}`);
        }
      })
      .catch(() => {
        // API-layer auth remains authoritative; avoid redirecting on transient network errors.
      });

    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  return null;
}
