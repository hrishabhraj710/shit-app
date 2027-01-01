import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { externalAICallsDisabled, getRouterConfig, isModelAllowed } from '../src/lib/ai/model-config';
import { runLLMTask } from '../src/lib/ai/router';
import type { ModelRef } from '../src/lib/ai/model-config';

const saved = { ...process.env };
beforeEach(() => { process.env = { ...saved }; delete process.env.OPENROUTER_API_KEY; process.env.AI_FREE_ONLY='true'; process.env.AI_ALLOW_PAID_MODELS='false'; });
afterEach(() => { process.env = { ...saved }; });

describe('zero-cost policy', () => {
  it('requires explicit project opt-in and safe production flags', () => {
    Object.assign(process.env, { VERCEL:'1', AI_DISABLE_EXTERNAL_CALLS:'false', AI_FORCE_DETERMINISTIC:'false' });
    delete process.env.AI_PROJECT_GENERATION;
    expect(externalAICallsDisabled(true)).toBe(true);
    process.env.AI_PROJECT_GENERATION = 'true';
    expect(externalAICallsDisabled()).toBe(true);
    expect(externalAICallsDisabled(true)).toBe(false);
    for (const key of ['AI_DISABLE_EXTERNAL_CALLS','AI_FORCE_DETERMINISTIC','AI_ALLOW_PAID_MODELS','AI_FREE_ONLY']) {
      const old = process.env[key];
      delete process.env[key];
      expect(externalAICallsDisabled(true)).toBe(true);
      process.env[key] = old;
    }
  });
  it('defaults to free-only', () => {
    const cfg = getRouterConfig();
    expect(cfg.freeOnly).toBe(true);
    expect(cfg.allowPaidModels).toBe(false);
  });
  it('allows free openrouter model', () => {
    const ref: ModelRef = { provider:'openrouter', model:'liquid/lfm-3-1.7b:free' };
    expect(isModelAllowed(ref).allowed).toBe(true);
  });
  it('rejects paid openrouter model', () => {
    const ref: ModelRef = { provider:'openrouter', model:'openai/gpt-4o' };
    expect(isModelAllowed(ref).allowed).toBe(false);
  });
  it('rejects unknown provider', () => {
    const ref: ModelRef = { provider:'openai_compatible', model:'gpt-4o-mini' };
    expect(isModelAllowed(ref).allowed).toBe(false);
  });
  it('rejects paid primary override and paid fallback configuration', async () => {
    process.env.AI_MODEL_GENERIC = 'openai/gpt-4o';
    process.env.AI_MODEL_FALLBACKS = 'anthropic/claude-3.5-sonnet';
    const cfg = getRouterConfig();
    // Env pointing at a paid model must never become the active route primary.
    expect(cfg.routes.generic.primary.model.endsWith(':free')).toBe(true);
    expect(cfg.routes.generic.fallbacks.every((f) => isModelAllowed(f).allowed)).toBe(true);
    // Explicit paid override is rejected by the router policy.
    await expect(runLLMTask([{role:'user',content:'hi'}], { task:'generic', model:'openai/gpt-4o', allowFallbacks: false, cacheKey: undefined })).rejects.toThrow(/zero-cost policy/i);
  });
  it('handles missing API key safely', async () => {
    process.env.AI_MODEL_GENERIC = 'liquid/lfm-3-1.7b:free';
    process.env.AI_MODEL_FALLBACKS = '';
    await expect(runLLMTask([{role:'user',content:'hi'}], { task:'generic', cacheKey: undefined })).rejects.toThrow(/Missing API key|No free AI model/i);
  });
  it('handles provider outage safely', async () => {
    process.env.OPENROUTER_API_KEY = 'sk-or-test-key-00000000000000000000000000000000';
    process.env.AI_MODEL_GENERIC = 'liquid/lfm-3-1.7b:free';
    process.env.AI_MODEL_FALLBACKS = '';
    const realFetch = global.fetch;
    global.fetch = (async () => new Response('service down', { status: 503 })) as typeof fetch;
    try {
      await expect(runLLMTask([{role:'user',content:'hi'}], { task:'generic', retries:0, timeoutMs:1000, cacheKey: undefined })).rejects.toThrow(/Provider error|LLM request failed|No free AI model/i);
    } finally { global.fetch = realFetch; }
  });
  it('blocks external calls when deterministic/no-external mode is enabled', async () => {
    process.env.AI_DISABLE_EXTERNAL_CALLS = 'true';
    process.env.OPENROUTER_API_KEY = 'sk-or-test-key-00000000000000000000000000000000';
    process.env.AI_MODEL_GENERIC = 'liquid/lfm-3-1.7b:free';
    await expect(runLLMTask([{role:'user',content:'hi'}], { task:'generic', cacheKey: undefined })).rejects.toThrow(/disabled/i);
  });
});
