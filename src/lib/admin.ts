import { timingSafeEqual } from 'node:crypto';
import type { AuthUser } from '@/lib/auth';

function parseList(v?: string): string[] {
  return (v || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export function isAdminUser(user: AuthUser | null): boolean {
  if (!user?.email) return false;
  const admins = parseList(process.env.ADMIN_EMAILS);
  if (admins.length === 0) return false;
  return admins.includes(user.email.toLowerCase());
}

export function hasAdminToken(req: Request): boolean {
  const expected = process.env.AI_DASHBOARD_TOKEN;
  if (!expected) return false;
  const header = req.headers.get('x-ai-admin-token') || req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!header) return false;
  const a = Buffer.from(header, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
