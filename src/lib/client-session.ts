export interface ClientSessionUser {
  id: string;
  email: string;
  full_name: string;
  is_demo?: boolean;
}

export interface ClientSessionResult {
  authenticated: boolean;
  user: ClientSessionUser | null;
}

const SESSION_CACHE_TTL_MS = 15_000;

let cachedSession: { at: number; value: ClientSessionResult } | null = null;
let inFlightSession: Promise<ClientSessionResult> | null = null;

/**
 * Clears the client-side session cache. Must be called whenever the auth cookie
 * changes (login, signup, logout, account deletion) or profile identity changes.
 */
export function invalidateClientSession(): void {
  cachedSession = null;
  inFlightSession = null;
}

/**
 * Shared, deduplicated client read of `/api/auth/me`.
 * Concurrent callers (Navbar + ProtectedRouteGuard on mount) share a single
 * network request, and short-lived caching avoids re-checking on every
 * client-side route change. API routes remain the authoritative auth boundary.
 */
export function fetchSessionUser(): Promise<ClientSessionResult> {
  if (cachedSession && Date.now() - cachedSession.at < SESSION_CACHE_TTL_MS) {
    return Promise.resolve(cachedSession.value);
  }
  if (inFlightSession) return inFlightSession;

  inFlightSession = fetch('/api/auth/me', { cache: 'no-store' })
    .then(async (res) => {
      const data = (await res.json().catch(() => ({}))) as {
        authenticated?: boolean;
        user?: ClientSessionUser | null;
      };
      const value: ClientSessionResult = {
        authenticated: Boolean(res.ok && data?.authenticated),
        user: data?.user ?? null,
      };
      // Only cache positive sessions. Anonymous results are deduplicated only
      // while in flight so a newly minted session is never masked by a cached 401.
      cachedSession = value.authenticated ? { at: Date.now(), value } : null;
      return value;
    })
    .finally(() => {
      inFlightSession = null;
    });

  return inFlightSession;
}
