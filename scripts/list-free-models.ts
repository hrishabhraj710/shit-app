import { loadEnvLocal } from './load-env.mjs';
loadEnvLocal();
const key = process.env.OPENROUTER_API_KEY;
if (!key || key.includes('placeholder')) {
  console.log(JSON.stringify({ ok: false, reason: 'missing key' }));
  process.exit(2);
}
const res = await fetch('https://openrouter.ai/api/v1/models', { headers: { Authorization: `Bearer ${key}` } });
const body = await res.json().catch(() => ({})) as { data?: Array<{ id: string; pricing?: Record<string, string | number> }> };
const free = (body.data || []).filter((m) => m.id.endsWith(':free'));
console.log(JSON.stringify({ status: res.status, total: body.data?.length || 0, freeCount: free.length, freeIds: free.map((m) => m.id).slice(0, 100) }, null, 2));
