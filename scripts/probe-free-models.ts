import { loadEnvLocal } from './load-env.mjs';
loadEnvLocal();

const key = process.env.OPENROUTER_API_KEY;
if (!key || key.includes('placeholder')) {
  console.log(JSON.stringify({ ok: false, reason: 'missing key' }));
  process.exit(2);
}

const CANDIDATES = [
  'liquid/lfm-3-1.7b:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'z-ai/glm-5.3:free',
  'prime-intellect/intellect-4:free',
  'recursive/flint-v1.1:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
];

function redact(s: string) {
  return s.slice(0, 240).replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted]').replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]');
}

async function main() {
const results = [];
for (const model of CANDIDATES) {
  const started = Date.now();
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
        'X-Title': 'SH!T - Free Model Verification',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Return only valid JSON: {"status":"ok","n":2}' }],
        temperature: 0,
        max_tokens: 64,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    let json: { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string }; usage?: unknown } | null = null;
    try { json = JSON.parse(text); } catch {}
    if (!res.ok) {
      results.push({ model, ok: false, status: res.status, latencyMs: Date.now() - started, error: redact(json?.error?.message || text) });
      continue;
    }
    const content = json?.choices?.[0]?.message?.content;
    let parsed = null;
    try { parsed = JSON.parse(content); } catch {}
    results.push({
      model,
      ok: Boolean(parsed && parsed.status === 'ok' && parsed.n === 2),
      status: res.status,
      latencyMs: Date.now() - started,
      jsonMode: parsed !== null,
      contentSample: typeof content === 'string' ? content.slice(0, 120) : null,
      usage: json?.usage,
      estimatedCostUsd: 0,
    });
  } catch (err) {
    results.push({ model, ok: false, latencyMs: Date.now() - started, error: redact(err instanceof Error ? err.message : String(err)) });
  }
}
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), results }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
