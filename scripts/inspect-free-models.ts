import { loadEnvLocal } from './load-env.mjs';
loadEnvLocal();
const key = process.env.OPENROUTER_API_KEY;
const res = await fetch('https://openrouter.ai/api/v1/models', { headers: { Authorization: `Bearer ${key}` } });
const body = await res.json().catch(() => ({})) as { data?: Array<Record<string, unknown>> };
const free = (body.data || []).filter((m) => String(m.id).endsWith(':free'));
console.log(JSON.stringify(free.map((m) => ({ id: m.id, name: m.name, context_length: m.context_length, pricing: m.pricing, supported_parameters: m.supported_parameters })), null, 2));
