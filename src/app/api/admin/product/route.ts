import { hasAdminToken } from '@/lib/admin';
import { productMetrics } from '@/lib/db/product-metrics';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const maxDuration = 45;
export async function GET(req: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!hasAdminToken(req)) return Response.json({ error: 'Forbidden' }, { status: 403, headers });
  const limit = checkRateLimit('product:overview', 2, 60000);
  if (!limit.ok) return rateLimitResponse(limit);
  try {
    return Response.json(await productMetrics(), { headers });
  } catch {
    return Response.json({ error: 'Metrics temporarily unavailable' }, { status: 503, headers });
  }
}
