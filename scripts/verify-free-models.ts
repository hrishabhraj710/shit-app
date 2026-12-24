import { loadEnvLocal } from './load-env.mjs';
loadEnvLocal();

const TARGETS = [
  'liquid/lfm-3-1.7b:free',
  'google/gemma-4-31b-it:free',
  'z-ai/glm-5.3:free',
  'google/gemma-4-26b-a4b-it:free',
];

function safeError(text: string): string {
  return text.slice(0, 300).replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted]').replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]');
}

async function main() {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key || key.includes('placeholder')) {
    console.log(JSON.stringify({ ok: false, reason: 'OPENROUTER_API_KEY missing or placeholder' }));
    process.exit(2);
  }
  const res = await fetch('https://openrouter.ai/api/v1/models', { headers: { Authorization: `Bearer ${key}` } });
  const body = await res.json().catch(() => ({})) as {
    data?: Array<{ id: string; name?: string; context_length?: number; pricing?: { prompt?: string; completion?: string; request?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    console.log(JSON.stringify({ ok: false, status: res.status, error: safeError(body?.error?.message || '') }));
    process.exit(1);
  }
  const byId = new Map((body.data || []).map((m) => [m.id, m]));
  const models = TARGETS.map((id) => {
    const m = byId.get(id);
    if (!m) return { id, listed: false, free: false, reason: 'not listed in OpenRouter /models' };
    const prompt = Number(m.pricing?.prompt ?? NaN);
    const completion = Number(m.pricing?.completion ?? NaN);
    const request = Number(m.pricing?.request ?? NaN);
    const zero = [prompt, completion, request].every((v) => !Number.isFinite(v) || v === 0);
    return { id, listed: true, name: m.name, context_length: m.context_length, pricing: m.pricing, free: id.endsWith(':free') && zero };
  });
  console.log(JSON.stringify({
    ok: models.every((m) => m.free),
    checkedAt: new Date().toISOString(),
    allListedZeroPricing: models.every((m) => m.free),
    models,
  }, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
