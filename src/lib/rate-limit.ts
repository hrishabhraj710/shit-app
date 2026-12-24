import { NextResponse } from 'next/server';

interface Bucket {
  timestamps: number[];
}

const globalStore = globalThis as unknown as {
  __shit_rate_limit?: Map<string, Bucket>;
};

function buckets(): Map<string, Bucket> {
  if (!globalStore.__shit_rate_limit) {
    globalStore.__shit_rate_limit = new Map();
  }
  return globalStore.__shit_rate_limit;
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * In-process sliding-window rate limiter (free-tier friendly).
 * Best-effort per serverless instance; backed by a global Map.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): RateLimitResult {
  const map = buckets();
  const windowStart = now - windowMs;
  const bucket = map.get(key) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] || now;
    map.set(key, bucket);
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }

  bucket.timestamps.push(now);
  map.set(key, bucket);

  // Opportunistic cleanup to keep memory bounded.
  if (map.size > 2000) {
    for (const [k, v] of map.entries()) {
      if (v.timestamps.length === 0) map.delete(k);
      if (map.size <= 1500) break;
    }
  }

  return {
    ok: true,
    remaining: limit - bucket.timestamps.length,
    retryAfterSeconds: 0,
  };
}

export function getClientKey(req: Request, scope: string): string {
  const forwarded = req.headers.get('x-forwarded-for');
  const realIp = req.headers.get('x-real-ip');
  const ip = (forwarded?.split(',')[0] || realIp || 'unknown').trim();
  return `${scope}:${ip}`;
}

export function rateLimitResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    { error: 'Too many requests. Please slow down and try again shortly.' },
    {
      status: 429,
      headers: {
        'Retry-After': String(result.retryAfterSeconds),
        'Cache-Control': 'no-store',
      },
    }
  );
}
