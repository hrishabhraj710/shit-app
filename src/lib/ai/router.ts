import { cachedCall } from './cache';
import { sanitizeErrorMessage } from './guardrails';
import { getRouteForTask, isModelAllowed, type LLMTask, type ModelRef } from './model-config';
import { externalAICallsDisabled } from './openrouter';
import { recordAIRequestLog, type AIRequestLog } from './observability';
import type { ZodType } from 'zod';

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMCallOptions {
  task?: LLMTask;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  retries?: number;
  jsonMode?: boolean;
  model?: string; // explicit override; discouraged but supported
  allowFallbacks?: boolean; // false = test this exact model only (used by availability probes)
  cacheKey?: string;
  cacheTtlMs?: number;
  meta?: { projectId?: string; sessionId?: string; endpoint?: string };
}

export interface LLMResult {
  text: string;
  model: string;
  provider: string;
  requestId: string;
  latencyMs: number;
  attempts: number;
  fallbackUsed: boolean;
  retried: boolean;
  validationPassed: boolean;
  pricingTier: 'free' | 'paid' | 'unknown';
  usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  estimatedCostUsd?: number;
}

class ProviderHttpError extends Error {
  status: number;
  retryAfterMs?: number;
  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.name = 'ProviderHttpError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}
class ProviderTimeoutError extends Error { constructor(message: string){ super(message); this.name='ProviderTimeoutError'; } }
class ProviderRateLimitError extends ProviderHttpError { constructor(message: string, retryAfterMs?: number){ super(429, message, retryAfterMs); this.name='ProviderRateLimitError'; } }
class MalformedJsonError extends Error { constructor(message: string){ super(message); this.name='MalformedJsonError'; } }

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
function now() { return Date.now(); }
function rid() { return `air_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`; }

function isTransient(err: unknown): boolean {
  if (err instanceof ProviderTimeoutError || err instanceof ProviderRateLimitError || err instanceof MalformedJsonError) return true;
  if (err instanceof ProviderHttpError) return err.status === 408 || err.status === 409 || err.status == 425 || err.status === 429 || err.status >= 500;
  if (err instanceof Error) {
    const m = err.message.toLowerCase();
    return m.includes('fetch failed') || m.includes('network') || m.includes('econn') || m.includes('socket') || m.includes('temporarily');
  }
  return false;
}
function isNonRetryableProviderError(err: unknown): boolean {
  if (err instanceof ProviderHttpError) return err.status === 400 || err.status === 401 || err.status === 403 || err.status === 404;
  return false;
}

function getApiKey(ref: ModelRef): string | undefined {
  if (ref.provider === 'openrouter') return process.env.OPENROUTER_API_KEY;
  const envName = ref.apiKeyEnv || 'OPENAI_COMPATIBLE_API_KEY';
  return process.env[envName];
}

function getBaseUrl(ref: ModelRef): string {
  if (ref.baseUrl) return ref.baseUrl.replace(/\/$/, '');
  if (ref.provider === 'openrouter') return 'https://openrouter.ai/api/v1';
  return (process.env.OPENAI_COMPATIBLE_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
}

function shouldUseProvider(ref: ModelRef): { ok: boolean; reason?: string } {
  const policy = isModelAllowed(ref);
  if (!policy.allowed) return { ok: false, reason: policy.reason };
  const key = getApiKey(ref);
  if (!key || key.includes('placeholder') || key.includes('your-openrouter-api-key')) return { ok: false, reason: `Missing API key for ${ref.provider}` };
  if (ref.provider === 'openai_compatible' && !getBaseUrl(ref)) return { ok: false, reason: 'Missing OPENAI_COMPATIBLE_BASE_URL' };
  return { ok: true };
}

function estimateCostUsd(model: string, provider: string, usage?: { inputTokens?: number; outputTokens?: number }): number | undefined {
  // Zero-cost default: OpenRouter :free models have $0 inference pricing.
  if (provider === 'openrouter' && model.endsWith(':free')) return 0;
  // Only compute non-zero estimates when explicit rates are configured (paid mode / custom provider).
  const inPer1k = Number(process.env.AI_COST_INPUT_PER_1K_USD || '');
  const outPer1k = Number(process.env.AI_COST_OUTPUT_PER_1K_USD || '');
  if (!Number.isFinite(inPer1k) && !Number.isFinite(outPer1k)) return undefined;
  const input = usage?.inputTokens ?? 0;
  const output = usage?.outputTokens ?? 0;
  const cost = (Number.isFinite(inPer1k) ? (input / 1000) * inPer1k : 0) + (Number.isFinite(outPer1k) ? (output / 1000) * outPer1k : 0);
  return Math.round(cost * 1_000_000) / 1_000_000;
}

async function callProvider(ref: ModelRef, messages: LLMMessage[], opts: { temperature: number; maxTokens: number; timeoutMs: number; jsonMode: boolean }): Promise<{ text: string; usage?: LLMResult['usage']; status?: number; headers?: Headers }> {
  const key = getApiKey(ref);
  if (!key) throw new ProviderHttpError(401, `Missing API key for ${ref.provider}`);
  const baseUrl = getBaseUrl(ref);
  const url = `${baseUrl}/chat/completions`;

  const body: Record<string, unknown> = {
    model: ref.model,
    messages,
    temperature: opts.temperature,
    max_tokens: opts.maxTokens,
  };
  if (opts.jsonMode) body.response_format = { type: 'json_object' };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...(ref.provider === 'openrouter' ? {
          'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
          'X-Title': 'SH!T - Adaptive Resume Mastery Platform',
        } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (res.status === 429) {
      const retryAfter = res.headers.get('retry-after');
      const parsed = retryAfter ? Number(retryAfter) : NaN;
      const retryAfterMs = Number.isFinite(parsed) ? Math.min(parsed * 1000, 8000) : 1200;
      await res.text().catch(() => '');
      throw new ProviderRateLimitError(`Rate limited (${ref.provider}/${ref.model})`, retryAfterMs);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const safe = errText.slice(0, 200).replace(/[A-Za-z0-9_\-]{20,}/g, '[redacted]');
      throw new ProviderHttpError(res.status, `Provider error ${res.status} (${ref.provider}/${ref.model})${safe ? `: ${safe}` : ''}`);
    }

    const data = await res.json() as { choices?: Array<{ message?: { content?: unknown } }>; usage?: { prompt_tokens?: number; input_tokens?: number; completion_tokens?: number; output_tokens?: number; total_tokens?: number } };
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) {
      throw new MalformedJsonError(`Empty response from ${ref.provider}/${ref.model}`);
    }
    const usageRaw = data?.usage;
    const usage = usageRaw ? {
      inputTokens: Number(usageRaw.prompt_tokens ?? usageRaw.input_tokens ?? 0) || undefined,
      outputTokens: Number(usageRaw.completion_tokens ?? usageRaw.output_tokens ?? 0) || undefined,
      totalTokens: Number(usageRaw.total_tokens ?? 0) || undefined,
    } : undefined;
    return { text, usage, status: res.status, headers: res.headers };
  } catch (err: unknown) {
    if (err instanceof ProviderHttpError || err instanceof MalformedJsonError) throw err;
    if (err instanceof Error && err.name === 'AbortError') throw new ProviderTimeoutError(`Timeout after ${opts.timeoutMs}ms (${ref.provider}/${ref.model})`);
    throw err instanceof Error ? err : new Error(String(err));
  } finally {
    clearTimeout(timeout);
  }
}

export function cleanJsonOutput(text: string): string {
  let cleaned = text.trim();
  if (cleaned.charCodeAt(0) === 0xfeff) cleaned = cleaned.slice(1);
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  cleaned = cleaned.replace(/^json\s*\n/i, '');
  if (!cleaned.startsWith('{') && !cleaned.startsWith('[')) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned.trim();
}

export async function runLLMTask(messages: LLMMessage[], options: LLMCallOptions = {}): Promise<LLMResult> {
  if (externalAICallsDisabled()) {
    throw new Error('External AI calls are disabled (AI_DISABLE_EXTERNAL_CALLS/AI_FORCE_DETERMINISTIC).');
  }
  const task = options.task || 'generic';
  const policy = getRouteForTask(task);
  const primary: ModelRef = options.model ? { ...policy.primary, model: options.model } : policy.primary;
  const candidates = (options.allowFallbacks === false ? [primary] : [primary, ...policy.fallbacks])
    .filter((m, i, arr) => arr.findIndex(x => x.provider===m.provider && x.model===m.model && (x.baseUrl||'')===(m.baseUrl||''))===i);
  const requestId = rid();
  const started = now();

  const exec = async (): Promise<LLMResult> => {
    let attempts = 0;
    let fallbackUsed = false;
    let retried = false;
    let lastError: Error | null = null;

    for (let i = 0; i < candidates.length; i++) {
      const ref = candidates[i];
      if (i > 0) fallbackUsed = true;
      const availability = shouldUseProvider(ref);
      if (!availability.ok) {
        lastError = new Error(availability.reason);
        continue;
      }

      const maxRetries = options.retries ?? policy.maxRetries;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        attempts++;
        if (attempt > 0) {
          retried = true;
          await sleep(Math.min(4000, 500 * 2 ** (attempt - 1)));
        }

        try {
          const out = await callProvider(ref, messages, {
            temperature: options.temperature ?? policy.temperature,
            maxTokens: options.maxTokens ?? policy.maxTokens,
            timeoutMs: options.timeoutMs ?? policy.timeoutMs,
            jsonMode: options.jsonMode ?? policy.jsonMode,
          });
          const latencyMs = now() - started;
          const pricingTier = (ref.provider === 'openrouter' && ref.model.endsWith(':free')) ? 'free' : (isModelAllowed(ref).pricing);
          const result: LLMResult = {
            text: out.text,
            model: ref.model,
            provider: ref.provider,
            requestId,
            latencyMs,
            attempts,
            fallbackUsed,
            retried,
            validationPassed: true,
            pricingTier,
            usage: out.usage,
            estimatedCostUsd: estimateCostUsd(ref.model, ref.provider, out.usage),
          };
          await safeRecord({
            requestId, task, provider: ref.provider, model: ref.model,
            endpoint: options.meta?.endpoint, projectId: options.meta?.projectId, sessionId: options.meta?.sessionId,
            startedAt: new Date(started).toISOString(), latencyMs, success: true, attempts,
            fallbackUsed, retried, validationPassed: true, pricingTier,
            inputTokens: out.usage?.inputTokens, outputTokens: out.usage?.outputTokens, totalTokens: out.usage?.totalTokens,
            estimatedCostUsd: result.estimatedCostUsd,
          });
          return result;
        } catch (err: unknown) {
          const e = err instanceof Error ? err : new Error(String(err));
          lastError = e;
          // No retry/fallback escalation for deterministic/non-transient bad requests.
          if (isNonRetryableProviderError(e)) {
            // auth/config errors may fallback to another provider/model; bad request (400) should not.
            if (e instanceof ProviderHttpError && e.status === 400) break;
            if (e instanceof ProviderHttpError && (e.status === 401 || e.status === 403)) {
              // try next candidate
              break;
            }
            break;
          }
          if (e instanceof ProviderRateLimitError) {
            if (attempt < maxRetries) {
              await sleep(e.retryAfterMs ?? 1200);
              continue;
            }
            break; // fallback to next candidate
          }
          if (isTransient(e)) {
            if (attempt < maxRetries) continue;
            break; // fallback to next candidate
          }
          // unknown/non-transient: do not loop forever
          break;
        }
      }
    }

    const latencyMs = now() - started;
    await safeRecord({
      requestId, task, provider: primary.provider, model: primary.model,
      endpoint: options.meta?.endpoint, projectId: options.meta?.projectId, sessionId: options.meta?.sessionId,
      startedAt: new Date(started).toISOString(), latencyMs, success: false, attempts,
      fallbackUsed, retried, validationPassed: false,
      pricingTier: isModelAllowed(primary).pricing,
      errorType: lastError?.name || 'Error',
      errorMessage: sanitizeErrorMessage(lastError?.message || 'LLM request failed'),
    });
    const baseMsg = sanitizeErrorMessage(lastError?.message || 'LLM request failed');
    const hasAllowedCandidate = candidates.some((c) => isModelAllowed(c).allowed && Boolean(getApiKey(c)));
    const msg = !hasAllowedCandidate
      ? 'No free AI model is currently available under zero-cost policy. Configure an OpenRouter :free model or explicitly enable paid models (AI_ALLOW_PAID_MODELS=true, AI_FREE_ONLY=false).'
      : baseMsg;
    throw new Error(msg);
  };

  const cacheKey = options.cacheKey;
  if (!cacheKey) return exec();
  return cachedCall(cacheKey, exec, { ttlMs: options.cacheTtlMs ?? 5 * 60 * 1000 });
}

async function safeRecord(log: Omit<AIRequestLog, 'id'>): Promise<void> {
  try { await recordAIRequestLog(log); } catch { /* observability must never break requests */ }
}

export async function runLLMTaskJson<T>(params: {
  task: LLMTask;
  messages: LLMMessage[];
  schema: ZodType<T>;
  options?: Omit<LLMCallOptions, 'task'>;
  attempts?: number;
}): Promise<{ data: T; meta: LLMResult }> {
  const { task, messages, schema, options = {}, attempts = 2 } = params;
  const conversation: LLMMessage[] = [...messages];
  let lastIssues = 'Unknown validation error';
  let lastMeta: LLMResult | null = null;

  for (let i = 0; i < attempts; i++) {
    const meta = await runLLMTask(conversation, { ...options, task, jsonMode: true });
    lastMeta = meta;
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleanJsonOutput(meta.text));
    } catch {
      lastIssues = 'Response was not valid JSON.';
      if (i < attempts - 1) {
        conversation.push({ role: 'assistant', content: meta.text.slice(0, 4000) });
        conversation.push({ role: 'user', content: 'Your previous output was not valid JSON. Return only a single JSON object matching the schema.' });
        continue;
      }
      throw new MalformedJsonError(lastIssues);
    }
    const result = schema.safeParse(parsed);
    if (result.success) {
      // mark validation success in observability by recording a lightweight validation event? meta already recorded as success.
      return { data: result.data, meta: { ...meta, validationPassed: true } };
    }
    const issues = result.error.issues.slice(0, 8).map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`).join('; ');
    lastIssues = issues;
    if (i < attempts - 1) {
      conversation.push({ role: 'assistant', content: meta.text.slice(0, 4000) });
      conversation.push({ role: 'user', content: `Your JSON failed schema validation (${issues}). Return corrected JSON only.` });
      continue;
    }
  }

  await safeRecord({
    requestId: lastMeta?.requestId || rid(),
    task,
    provider: lastMeta?.provider || 'openrouter',
    model: lastMeta?.model || 'unknown',
    startedAt: new Date().toISOString(),
    latencyMs: lastMeta?.latencyMs || 0,
    success: false,
    attempts: lastMeta?.attempts || 1,
    fallbackUsed: lastMeta?.fallbackUsed || false,
    retried: lastMeta?.retried || false,
    validationPassed: false,
    errorType: 'SchemaValidationError',
    errorMessage: `Schema validation failed: ${lastIssues}`.slice(0, 300),
  }).catch(() => {});
  throw new Error(`AI response failed validation: ${lastIssues}`);
}

export async function probeModel(ref: ModelRef): Promise<{ connected: boolean; model: string; provider: string; latencyMs: number; error?: string }> {
  const start = now();
  try {
    const result = await runLLMTask([{ role: 'user', content: 'Reply with only valid JSON: {"status":"ok"}' }], {
      task: 'generic',
      model: ref.model,
      timeoutMs: 8000,
      retries: 0,
      jsonMode: true,
      temperature: 0,
      maxTokens: 32,
      allowFallbacks: false,
      cacheKey: undefined,
    });
    const parsed = JSON.parse(cleanJsonOutput(result.text)) as { status?: string };
    if (parsed.status !== 'ok') throw new Error('Unexpected probe response');
    return { connected: true, model: ref.model, provider: ref.provider, latencyMs: now() - start };
  } catch (err) {
    return { connected: false, model: ref.model, provider: ref.provider, latencyMs: now() - start, error: sanitizeErrorMessage(err instanceof Error ? err.message : String(err)) };
  }
}
