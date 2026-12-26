import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  getProviderAvailability, getRouterConfig, isModelAllowed,
  PROVIDER_POLICIES, type ModelRef, type ProviderName,
} from '../src/lib/ai/model-config';
import { getAdapter, ProviderHttpError, ProviderRateLimitError, ProviderTimeoutError, MalformedJsonError } from '../src/lib/ai/providers';
import { isCircuitOpen, listProviderHealth, resetProviderHealth } from '../src/lib/ai/health';
import { recordDeterministicFallback, summarizeAIRequestLogs } from '../src/lib/ai/observability';
import { runLLMTask, runLLMTaskJson } from '../src/lib/ai/router';
import { z } from 'zod';

const saved = { ...process.env };
const KEYS: Partial<Record<string, string>> = {
  GEMINI_API_KEY: 'test-gemini-key-1234567890abcdef',
  GROQ_API_KEY: 'gsk_testgroqkey1234567890abcdef',
  OPENROUTER_API_KEY: 'sk-or-testkey1234567890abcdef1234567890',
  CEREBRAS_API_KEY: 'csk-testcerebraskey1234567890abcdef',
  MISTRAL_API_KEY: 'mistral-testkey1234567890abcdef',
};

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;
let realFetch: typeof fetch;

function mockFetch(handler: FetchHandler) {
  global.fetch = vi.fn(handler) as unknown as typeof fetch;
}

function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function openAiResponse(content: string, usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }) {
  return jsonResponse({ choices: [{ message: { content } }], usage });
}

beforeEach(() => {
  process.env = { ...saved, AI_FREE_ONLY: 'true', AI_ALLOW_PAID_MODELS: 'false', AI_DISABLE_EXTERNAL_CALLS: 'false', AI_FORCE_DETERMINISTIC: 'false', AI_BACKOFF_BASE_MS: '30', AI_CIRCUIT_COOLDOWN_MS: '5000' };
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;
  delete process.env.VERCEL;
  try { fs.rmSync(path.join(process.cwd(), '.shit-data', 'ai-observability.json'), { force: true }); } catch { /* ignore */ }
  for (const k of Object.keys(KEYS)) delete process.env[k];
  delete process.env.CEREBRAS_ENABLED;
  delete process.env.MISTRAL_ENABLED;
  delete process.env.AI_PROVIDER_ORDER;
  delete process.env.AI_MODEL_GENERIC;
  delete process.env.AI_MODEL_FALLBACKS;
  delete process.env.GEMINI_MODEL;
  delete process.env.GROQ_MODEL;
  delete process.env.OPENROUTER_MODEL;
  resetProviderHealth();
  realFetch = global.fetch;
});

afterEach(() => {
  global.fetch = realFetch;
  process.env = { ...saved };
  resetProviderHealth();
  vi.restoreAllMocks();
});

describe('provider free-tier eligibility & policy', () => {
  it('allows only verified free models for Gemini and Groq under $0 policy', () => {
    expect(isModelAllowed({ provider: 'gemini', model: 'gemini-3.6-flash' }).allowed).toBe(true);
    expect(isModelAllowed({ provider: 'gemini', model: 'gemini-4-carbon' }).allowed).toBe(false);
    expect(isModelAllowed({ provider: 'groq', model: 'qwen/qwen3.8-27b' }).allowed).toBe(true);
    expect(isModelAllowed({ provider: 'groq', model: 'llama-3.3-70b-versatile' }).allowed).toBe(false);
  });

  it('disables Cerebras and Mistral by default and requires explicit paid opt-in', () => {
    const cerebras: ModelRef = { provider: 'cerebras', model: 'inkling-2-small' };
    const mistral: ModelRef = { provider: 'mistral', model: 'mistral-small-latest' };
    expect(isModelAllowed(cerebras).allowed).toBe(false);
    expect(isModelAllowed(mistral).allowed).toBe(false);
    process.env.CEREBRAS_ENABLED = 'true';
    process.env.MISTRAL_ENABLED = 'true';
    expect(isModelAllowed(cerebras).allowed).toBe(false); // free-only still blocks
    process.env.AI_FREE_ONLY = 'false';
    expect(isModelAllowed(cerebras).allowed).toBe(false); // paid not yet allowed
    process.env.AI_ALLOW_PAID_MODELS = 'true';
    expect(isModelAllowed(cerebras).allowed).toBe(true);
    expect(isModelAllowed(mistral).allowed).toBe(true);
  });

  it('reports availability without exposing keys', () => {
    Object.assign(process.env, KEYS);
    const availability = getProviderAvailability();
    expect(availability.find((p) => p.provider === 'gemini')?.configured).toBe(true);
    expect(availability.find((p) => p.provider === 'cerebras')?.enabled).toBe(false);
    expect(JSON.stringify(availability)).not.toContain('test-gemini-key');
    expect(JSON.stringify(availability)).not.toContain('sk-or-testkey');
  });

  it('selects providers per quality tier and honors env model overrides', () => {
    Object.assign(process.env, KEYS);
    process.env.GEMINI_MODEL = 'gemini-3.8-flash';
    process.env.GROQ_MODEL_FAST = 'openai/gpt-oss-20b';
    process.env.AI_PROVIDER_ORDER = 'groq,gemini,openrouter';
    const cfg = getRouterConfig();
    expect(cfg.defaultProvider).toBe('groq');
    expect(cfg.routes.question_generation_mcq.primary.provider).toBe('groq');
    expect(cfg.routes.question_generation_mcq.primary.model).toBe('openai/gpt-oss-20b');
    expect(cfg.routes.answer_evaluation.primary.provider).toBe('groq');
    expect(cfg.routes.answer_evaluation.fallbacks.some((f) => f.provider === 'gemini' && f.model === 'gemini-3.8-flash')).toBe(true);
    expect(cfg.routes.generic.fallbacks.some((f) => f.provider === 'openrouter')).toBe(true);
  });
});

describe('independent provider adapters', () => {
  it('Gemini adapter calls Interactions API and normalizes usage/output', async () => {
    process.env.GEMINI_API_KEY = KEYS.GEMINI_API_KEY;
    let captured: { url: string; headers: Headers; body: Record<string, unknown> } | null = null;
    mockFetch(async (url, init) => {
      captured = { url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
      return jsonResponse({
        output_text: '{"ok":true}',
        usage: { total_input_tokens: 12, total_output_tokens: 7, total_tokens: 19 },
      });
    });
    const out = await getAdapter('gemini').call({
      ref: { provider: 'gemini', model: PROVIDER_POLICIES.gemini.tierModels.balanced },
      messages: [{ role: 'system', content: 'Return JSON' }, { role: 'user', content: 'Hello' }],
      temperature: 0.1, maxTokens: 100, timeoutMs: 1000, jsonMode: true,
    });
    expect(out.text).toBe('{"ok":true}');
    expect(out.usage).toEqual({ inputTokens: 12, outputTokens: 7, totalTokens: 19 });
    expect(captured!.url).toContain('/v1beta/interactions');
    expect(captured!.headers.get('x-goog-api-key')).toBe(KEYS.GEMINI_API_KEY);
    expect(captured!.body.response_format).toEqual({ type: 'text', mime_type: 'application/json' });
    expect(captured!.body.store).toBe(false);
    expect(captured!.body.system_instruction).toBe('Return JSON');
  });

  it('Groq / OpenRouter / Cerebras / Mistral adapters call their own endpoints', async () => {
    Object.assign(process.env, KEYS);
    process.env.CEREBRAS_ENABLED = 'true';
    process.env.MISTRAL_ENABLED = 'true';
    process.env.AI_FREE_ONLY = 'false';
    process.env.AI_ALLOW_PAID_MODELS = 'true';
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    mockFetch(async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return openAiResponse('{"ok":true}');
    });
    const cases: Array<{ provider: ProviderName; model: string; host: string; maxTokensField: string }> = [
      { provider: 'groq', model: 'qwen/qwen3.8-27b', host: 'api.groq.com', maxTokensField: 'max_tokens' },
      { provider: 'openrouter', model: 'liquid/lfm-3-1.7b:free', host: 'openrouter.ai', maxTokensField: 'max_tokens' },
      { provider: 'cerebras', model: 'inkling-2-small', host: 'api.cerebras.ai', maxTokensField: 'max_completion_tokens' },
      { provider: 'mistral', model: 'mistral-small-latest', host: 'api.mistral.ai', maxTokensField: 'max_tokens' },
    ];
    for (const c of cases) {
      const out = await getAdapter(c.provider).call({
        ref: { provider: c.provider, model: c.model },
        messages: [{ role: 'user', content: 'hi' }],
        temperature: 0.2, maxTokens: 64, timeoutMs: 1000, jsonMode: true,
      });
      expect(out.text).toBe('{"ok":true}');
      expect(out.usage?.totalTokens).toBe(15);
    }
    expect(calls.length).toBe(4);
    expect(calls[0].url).toContain(cases[0].host);
    expect(calls[0].body.max_tokens).toBe(64);
    expect(calls[1].url).toContain(cases[1].host);
    expect(calls[2].url).toContain(cases[2].host);
    expect(calls[2].body.max_completion_tokens).toBe(64);
    expect(calls[3].url).toContain(cases[3].host);
  });

  it('adapters classify 429, 401, 403, 500, timeout and malformed JSON distinctly', async () => {
    process.env.GROQ_API_KEY = KEYS.GROQ_API_KEY;
    const adapter = getAdapter('groq');
    const req = {
      ref: { provider: 'groq' as const, model: 'qwen/qwen3.8-27b' },
      messages: [{ role: 'user' as const, content: 'hi' }],
      temperature: 0.1, maxTokens: 64, timeoutMs: 40, jsonMode: true,
    };
    mockFetch(() => jsonResponse({ error: 'rate limit' }, 429, { 'retry-after': '2' }));
    await expect(adapter.call(req)).rejects.toBeInstanceOf(ProviderRateLimitError);

    mockFetch(() => jsonResponse({ error: 'bad key' }, 401));
    await expect(adapter.call(req)).rejects.toMatchObject({ status: 401 });

    mockFetch(() => jsonResponse({ error: 'forbidden' }, 403));
    await expect(adapter.call(req)).rejects.toBeInstanceOf(ProviderHttpError);

    mockFetch(() => jsonResponse({ error: 'server' }, 500));
    await expect(adapter.call(req)).rejects.toMatchObject({ status: 500 });

    mockFetch(() => new Response('not json', { status: 200 }));
    await expect(adapter.call(req)).rejects.toBeInstanceOf(MalformedJsonError);

    mockFetch((_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    }));
    await expect(adapter.call(req)).rejects.toBeInstanceOf(ProviderTimeoutError);
  });
});

describe('router fallback, retries, backoff, circuit breaker', () => {
  it('falls back from Gemini 429 to Groq and records provider health + fallback flag', async () => {
    Object.assign(process.env, KEYS);
    process.env.AI_PROVIDER_ORDER = 'gemini,groq,openrouter';
    mockFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonResponse({ error: 'quota' }, 429, { 'retry-after': '1' });
      if (url.includes('api.groq.com')) return openAiResponse('{"ok":true}');
      return openAiResponse('{"ok":false}');
    });
    const res = await runLLMTask([{ role: 'user', content: 'hi' }], { task: 'generic', retries: 0, jsonMode: true });
    expect(res.provider).toBe('groq');
    expect(res.fallbackUsed).toBe(true);
    expect(res.pricingTier).toBe('free');
    expect(res.estimatedCostUsd).toBe(0);
    expect(res.text).toBe('{"ok":true}');
    const geminiHealth = listProviderHealth().find((h) => h.provider === 'gemini');
    expect(geminiHealth?.rateLimits).toBeGreaterThanOrEqual(1);
  });

  it('falls back to OpenRouter when Gemini and Groq fail with 401/403', async () => {
    Object.assign(process.env, KEYS);
    process.env.AI_PROVIDER_ORDER = 'gemini,groq,openrouter';
    mockFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) return jsonResponse({ error: 'unauthorized' }, 401);
      if (url.includes('api.groq.com')) return jsonResponse({ error: 'forbidden' }, 403);
      return openAiResponse('{"ok":"openrouter"}');
    });
    const res = await runLLMTask([{ role: 'user', content: 'hi' }], { task: 'generic', retries: 0 });
    expect(res.provider).toBe('openrouter');
    expect(res.fallbackUsed).toBe(true);
  });

  it('retries transient 500 with exponential backoff before succeeding', async () => {
    process.env.GROQ_API_KEY = KEYS.GROQ_API_KEY;
    process.env.AI_PROVIDER_ORDER = 'groq';
    let groqCalls = 0;
    mockFetch((url) => {
      if (url.includes('api.groq.com')) {
        groqCalls++;
        return groqCalls < 2 ? jsonResponse({ error: 'temporary' }, 500) : openAiResponse('{"ok":true}');
      }
      return new Response('unexpected', { status: 404 });
    });
    const res = await runLLMTask([{ role: 'user', content: 'hi' }], {
      task: 'generic', retries: 2, maxTokens: 100, allowFallbacks: false,
    });
    expect(res.text).toBe('{"ok":true}');
    expect(groqCalls).toBe(2);
    expect(res.retried).toBe(true);
    expect(res.attempts).toBe(2);
  });

  it('opens circuit breaker after repeated 429s and skips the provider until cooldown', async () => {
    Object.assign(process.env, KEYS);
    process.env.AI_PROVIDER_ORDER = 'gemini,groq,openrouter';
    let geminiCalls = 0;
    mockFetch((url) => {
      if (url.includes('generativelanguage.googleapis.com')) { geminiCalls++; return jsonResponse({ error: 'quota' }, 429); }
      if (url.includes('api.groq.com')) return openAiResponse('{"ok":true}');
      return openAiResponse('{"ok":false}');
    });
    await runLLMTask([{ role: 'user', content: 'hi' }], { task: 'generic', retries: 0 });
    await runLLMTask([{ role: 'user', content: 'hi' }], { task: 'generic', retries: 0 });
    expect(geminiCalls).toBe(2);
    expect(isCircuitOpen('gemini', PROVIDER_POLICIES.gemini.tierModels.balanced)).toBe(true);
    await runLLMTask([{ role: 'user', content: 'hi' }], { task: 'generic', retries: 0 });
    expect(geminiCalls).toBe(2); // circuit-open provider skipped
  });

  it('does not retry 429 quota-exhausted requests indefinitely', async () => {
    process.env.GROQ_API_KEY = KEYS.GROQ_API_KEY;
    process.env.AI_PROVIDER_ORDER = 'groq';
    let calls = 0;
    mockFetch(() => { calls++; return jsonResponse({ error: 'quota' }, 429); });
    await expect(runLLMTask([{ role: 'user', content: 'hi' }], { task: 'generic', retries: 3, allowFallbacks: false })).rejects.toThrow(/Rate limited/i);
    expect(calls).toBe(1);
    expect(listProviderHealth().find((h) => h.provider === 'groq')?.rateLimits).toBe(1);
  });

  it('validates structured JSON and retries malformed output without leaking provider errors', async () => {
    Object.assign(process.env, KEYS);
    process.env.AI_PROVIDER_ORDER = 'gemini';
    mockFetch(() => jsonResponse({ output_text: 'not json', usage: { total_tokens: 5 } }));
    const schema = z.object({ ok: z.boolean() });
    await expect(runLLMTaskJson({
      task: 'generic',
      messages: [{ role: 'user', content: 'hi' }],
      schema,
      options: { retries: 0 },
      attempts: 1,
    })).rejects.toThrow(/not valid JSON/i);
    expect(listProviderHealth().find((h) => h.provider === 'gemini')?.failures).toBeGreaterThanOrEqual(1);
  });
});

describe('zero-cost & deterministic guarantees', () => {
  it('blocks paid env override and logs blocked paid attempts only', async () => {
    process.env.GROQ_API_KEY = KEYS.GROQ_API_KEY;
    process.env.AI_PROVIDER_ORDER = 'groq';
    const calls: string[] = [];
    mockFetch((url) => { calls.push(url); return openAiResponse('{"ok":true}'); });
    await expect(runLLMTask([{ role: 'user', content: 'hi' }], {
      task: 'generic', provider: 'groq', model: 'llama-3.3-70b-versatile', allowFallbacks: false,
    })).rejects.toThrow(/zero-cost policy/i);
    expect(calls.length).toBe(0);
    const summary = await summarizeAIRequestLogs();
    expect(summary.blockedPaidRequests).toBeGreaterThanOrEqual(1);
    expect(summary.totalCostUsd).toBe(0);
  });

  it('logs missing keys without making external calls', async () => {
    const fn = vi.fn(() => openAiResponse('{"ok":true}'));
    mockFetch(fn);
    await expect(runLLMTask([{ role: 'user', content: 'hi' }], { task: 'generic', retries: 0 })).rejects.toThrow(/No free AI model/i);
    expect(fn).not.toHaveBeenCalled();
  });

  it('makes zero external calls in deterministic mode and tracks deterministic fallback usage', async () => {
    process.env.AI_FORCE_DETERMINISTIC = 'true';
    Object.assign(process.env, KEYS);
    const fn = vi.fn(() => openAiResponse('{"ok":true}'));
    mockFetch(fn);
    await expect(runLLMTask([{ role: 'user', content: 'hi' }], { task: 'generic' })).rejects.toThrow(/disabled/i);
    await recordDeterministicFallback('question_generation', 'forced deterministic');
    expect(fn).not.toHaveBeenCalled();
    const summary = await summarizeAIRequestLogs();
    expect(summary.deterministicFallbacks).toBeGreaterThanOrEqual(1);
    expect(summary.byProvider.gemini).toBeUndefined();
  });
});
