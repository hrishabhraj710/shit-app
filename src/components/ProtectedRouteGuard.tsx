'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { fetchSessionUser } from '@/lib/client-session';

const PROTECTED_PREFIXES = ['/dashboard', '/practice', '/mastery', '/history', '/profile', '/projects'];

export default function ProtectedRouteGuard() {
  const pathname = usePathname();
  const router = useRouter();
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const [verifiedPath, setVerifiedPath] = useState<string | null>(null);
  const [sessionVerified, setSessionVerified] = useState(false);

  useEffect(() => {
    if (!isProtected) return;
    let cancelled = false;
    fetchSessionUser()
      .then((data) => {
        if (cancelled) return;
        if (!data.authenticated) {
          const query = typeof window !== 'undefined' ? window.location.search : '';
          router.replace(`/login?next=${encodeURIComponent(pathname + query)}`);
          return;
        }
        setSessionVerified(true);
        setVerifiedPath(pathname);
      })
      .catch(() => {
        // API-layer auth remains authoritative; avoid redirecting on transient network errors.
        if (!cancelled) setVerifiedPath(pathname);
      });

    return () => { cancelled = true; };
  }, [pathname, router, isProtected]);

  const checking = isProtected && !sessionVerified && verifiedPath !== pathname;
  if (!checking) return null;
  return (
    <div
      role="status"
      aria-label="Checking your session"
      className="fixed inset-0 z-50 flex items-center justify-center bg-canvas"
    >
      <div className="flex flex-col items-center gap-3 text-ink-muted">
        <Loader2 className="h-6 w-6 animate-spin text-accent" aria-hidden="true" />
        <span className="text-xs font-medium">Loading your workspace…</span>
      </div>
    </div>
  );
}
