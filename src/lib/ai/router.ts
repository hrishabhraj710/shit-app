import { cachedCall } from './cache';
import { sanitizeErrorMessage } from './guardrails';
import {
  getRouteForTask, hasValidApiKey, isModelAllowed, parseModelRef,
  type LLMTask, type ModelRef, type ProviderName,
} from './model-config';
import { externalAICallsDisabled } from './model-config';
import { getAdapter, ProviderHttpError, ProviderRateLimitError, ProviderTimeoutError, MalformedJsonError } from './providers';
import {
  isCircuitOpen, recordProviderFailure, recordProviderSuccess,
  type FailureCategory,
} from './health';
import { recordAIRequestLog, recordDeterministicFallback, type AIRequestLog } from './observability';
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
  /** Absolute epoch-ms wall-clock budget shared across primary and all fallback candidates. */
  deadlineMs?: number;
  retries?: number;
  jsonMode?: boolean;
  model?: string; // explicit override; discouraged but supported (may use "provider::model")
  provider?: ProviderName; // explicit provider for model override / probe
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

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
function now() { return Date.now(); }
function rid() { return `air_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`; }

function classifyError(err: unknown): FailureCategory {
  if (err instanceof ProviderRateLimitError) return 'rate_limit';
  if (err instanceof ProviderTimeoutError) return 'timeout';
  if (err instanceof MalformedJsonError) return 'malformed_json';
  if (err instanceof ProviderHttpError) {
    if (err.status === 401) return 'auth';
    if (err.status === 403) return 'forbidden';
    if (err.status === 400 || err.status === 404 || err.status === 422) return 'bad_request';
    if (err.status === 408 || err.status === 409 || err.status === 425 || err.status >= 500) return 'server_error';
    return 'network';
  }
  if (err instanceof Error) {
    const m = err.message.toLowerCase();
    if (m.includes('fetch failed') || m.includes('network') || m.includes('econn') || m.includes('socket')) return 'network';
    if (m.includes('timeout')) return 'timeout';
  }
  return 'network';
}

function isTransient(err: unknown): boolean {
  const category = classifyError(err);
  return category === 'server_error' || category === 'timeout' || category === 'malformed_json' || category === 'network';
}

function isBadRequest(err: unknown): boolean {
  return err instanceof ProviderHttpError && (err.status === 400 || err.status === 404 || err.status === 422);
}

function estimateCostUsd(model: string, provider: string, usage?: { inputTokens?: number; outputTokens?: number }): number | undefined {
  // Verified $0 defaults have $0 inference pricing.
  if (isModelAllowed({ provider: provider as ProviderName, model }).pricing === 'free') return 0;
  const inPer1k = Number(process.env.AI_COST_INPUT_PER_1K_USD || '');
  const outPer1k = Number(process.env.AI_COST_OUTPUT_PER_1K_USD || '');
  if (!Number.isFinite(inPer1k) && !Number.isFinite(outPer1k)) return undefined;
  const cost = (Number.isFinite(inPer1k) ? ((usage?.inputTokens ?? 0) / 1000) * inPer1k : 0)
    + (Number.isFinite(outPer1k) ? ((usage?.outputTokens ?? 0) / 1000) * outPer1k : 0);
  return Math.round(cost * 1_000_000) / 1_000_000;
}

function shouldUseProvider(ref: ModelRef): { ok: boolean; reason?: string } {
  const policy = isModelAllowed(ref);
  if (!policy.allowed) return { ok: false, reason: policy.reason };
  if (!hasValidApiKey(ref.provider)) return { ok: false, reason: `Missing API key for ${ref.provider}` };
  if (ref.provider === 'openai_compatible' && !ref.baseUrl) return { ok: false, reason: 'Missing OPENAI_COMPATIBLE_BASE_URL' };
  return { ok: true };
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
  if (externalAICallsDisabled(options.meta?.endpoint === 'project-interview' && options.task?.startsWith('question_generation'))) {
    throw new Error('External AI calls are disabled (AI_DISABLE_EXTERNAL_CALLS/AI_FORCE_DETERMINISTIC).');
  }
  const task = options.task || 'generic';
  const policy = getRouteForTask(task);
  let primary: ModelRef = policy.primary;
  if (options.provider || options.model) {
    primary = parseModelRef(options.model, options.provider || policy.primary.provider, policy.primary.model);
  }
  const candidates = (options.allowFallbacks === false ? [primary] : [primary, ...policy.fallbacks])
    .filter((m, i, arr) => arr.findIndex((x) => x.provider === m.provider && x.model === m.model && (x.baseUrl || '') === (m.baseUrl || '')) === i);
  const requestId = rid();
  const started = now();
  const backoffBaseMs = Math.max(50, Number(process.env.AI_BACKOFF_BASE_MS || '400'));
  const maxRetries = options.retries ?? policy.maxRetries;
  const errors: string[] = [];
  let attempts = 0;
  let fallbackUsed = false;
  let retried = false;
  let lastCategory: FailureCategory = 'network';
  let lastErrorProvider: ModelRef['provider'] = primary.provider;
  let lastErrorModel = primary.model;
  let circuitBlocked = false;
  let totalBackoffMs = 0;

  const deadlineMs = typeof options.deadlineMs === 'number' && Number.isFinite(options.deadlineMs)
    ? options.deadlineMs
    : undefined;

  const exec = async (): Promise<LLMResult> => {
    let budgetExhausted = false;
    for (let i = 0; i < candidates.length; i++) {
      if (deadlineMs !== undefined && now() >= deadlineMs - 200) {
        errors.push('Timeout: total request time budget exceeded');
        lastCategory = 'timeout';
        budgetExhausted = true;
        break;
      }
      const ref = candidates[i];
      if (i > 0) fallbackUsed = true;

      const availability = shouldUseProvider(ref);
      if (!availability.ok) {
        errors.push(availability.reason || 'Provider unavailable');
        lastCategory = isModelAllowed(ref).allowed ? 'auth' : 'policy_blocked';
        lastErrorProvider = ref.provider;
        lastErrorModel = ref.model;
        continue;
      }
      if (isCircuitOpen(ref.provider, ref.model)) {
        circuitBlocked = true;
        lastCategory = 'circuit_open';
        errors.push(`Circuit open for ${ref.provider}/${ref.model}`);
        lastErrorProvider = ref.provider;
        lastErrorModel = ref.model;
        continue;
      }

      const adapter = getAdapter(ref.provider);
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        let remainingMs = deadlineMs !== undefined ? deadlineMs - now() : Number.POSITIVE_INFINITY;
        if (remainingMs <= 300) {
          errors.push('Timeout: total request time budget exceeded');
          lastCategory = 'timeout';
          budgetExhausted = true;
          break;
        }
        attempts++;
        if (attempt > 0) {
          retried = true;
          let delay = Math.min(4000, Math.round(backoffBaseMs * 2 ** (attempt - 1)));
          if (Number.isFinite(remainingMs)) delay = Math.max(0, Math.min(delay, Math.floor(remainingMs - 350)));
          totalBackoffMs += delay;
          if (delay > 0) await sleep(delay);
          remainingMs = deadlineMs !== undefined ? deadlineMs - now() : Number.POSITIVE_INFINITY;
          if (remainingMs <= 250) {
            errors.push('Timeout: total request time budget exceeded');
            lastCategory = 'timeout';
            budgetExhausted = true;
            break;
          }
        }
        const attemptStarted = now();
        const perCallTimeout = Number.isFinite(remainingMs)
          ? Math.max(250, Math.min(options.timeoutMs ?? policy.timeoutMs, Math.floor(remainingMs)))
          : (options.timeoutMs ?? policy.timeoutMs);
        try {
          const out = await adapter.call({
            ref,
            messages,
            temperature: options.temperature ?? policy.temperature,
            maxTokens: options.maxTokens ?? policy.maxTokens,
            timeoutMs: perCallTimeout,
            jsonMode: options.jsonMode ?? policy.jsonMode,
          });
          const latencyMs = now() - started;
          const pricingTier = isModelAllowed(ref).pricing;
          const estimatedCostUsd = estimateCostUsd(ref.model, ref.provider, out.usage);
          recordProviderSuccess(ref.provider, ref.model, now() - attemptStarted, out.usage, estimatedCostUsd);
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
            estimatedCostUsd,
          };
          await safeRecord({
            requestId, task, provider: ref.provider, model: ref.model,
            endpoint: options.meta?.endpoint, projectId: options.meta?.projectId, sessionId: options.meta?.sessionId,
            startedAt: new Date(started).toISOString(), latencyMs, success: true, attempts,
            fallbackUsed, retried, validationPassed: true, pricingTier,
            inputTokens: out.usage?.inputTokens, outputTokens: out.usage?.outputTokens, totalTokens: out.usage?.totalTokens,
            estimatedCostUsd,
            backoffMs: totalBackoffMs,
            providerChain: candidates.map((c) => `${c.provider}/${c.model}`),
          });
          return result;
        } catch (err: unknown) {
          const e = err instanceof Error ? err : new Error(String(err));
          errors.push(e.message);
          lastCategory = classifyError(e);
          lastErrorProvider = ref.provider;
          lastErrorModel = ref.model;
          const retryAfterMs = e instanceof ProviderRateLimitError ? e.retryAfterMs : undefined;
          recordProviderFailure(ref.provider, ref.model, lastCategory, { isFallback: i > 0, retryAfterMs });

          // Bad payload (400/404/422): no retry on this or other providers.
          if (isBadRequest(e)) break;
          // Quota/rate limit: do not hammer the same exhausted provider; move to next candidate.
          if (lastCategory === 'rate_limit') break;
          // Auth/forbidden: immediate fallback to another provider.
          if (lastCategory === 'auth' || lastCategory === 'forbidden') break;
          // Transient 5xx / timeout / malformed / network: bounded exponential backoff, then fallback.
          if (isTransient(e) && attempt < maxRetries) continue;
          break;
        }
      }
      if (budgetExhausted) break;
    }

    const latencyMs = now() - started;
    const primaryPricing = isModelAllowed(primary).pricing;
    const blockedPaid = candidates.some((c) => isModelAllowed(c).pricing !== 'free');
    await safeRecord({
      requestId, task, provider: lastErrorProvider, model: lastErrorModel,
      endpoint: options.meta?.endpoint, projectId: options.meta?.projectId, sessionId: options.meta?.sessionId,
      startedAt: new Date(started).toISOString(), latencyMs, success: false, attempts,
      fallbackUsed, retried, validationPassed: false,
      pricingTier: primaryPricing,
      errorType: lastCategory,
      errorMessage: sanitizeErrorMessage(errors[errors.length - 1] || 'LLM request failed'),
      errorCategory: lastCategory,
      circuitOpen: circuitBlocked,
      backoffMs: totalBackoffMs,
      blockedPaid,
      providerChain: candidates.map((c) => `${c.provider}/${c.model}`),
    });
    const hasAllowedCandidate = candidates.some((c) => shouldUseProvider(c).ok);
    const msg = !hasAllowedCandidate
      ? 'No free AI model is currently available under zero-cost policy. Configure a verified free provider key (GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY) or explicitly enable paid models (AI_ALLOW_PAID_MODELS=true, AI_FREE_ONLY=false).'
      : circuitBlocked && errors.length === 0
        ? 'AI providers are temporarily unavailable (circuit breaker cooling down).'
        : sanitizeErrorMessage(errors[errors.length - 1] || 'LLM request failed');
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
    if (i > 0 && options.deadlineMs !== undefined && now() >= options.deadlineMs - 300) break;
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
      recordProviderFailure(meta.provider as ProviderName, meta.model, 'malformed_json');
      throw new MalformedJsonError(lastIssues);
    }
    const result = schema.safeParse(parsed);
    if (result.success) {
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
    errorCategory: 'malformed_json',
    errorType: 'SchemaValidationError',
    errorMessage: `Schema validation failed: ${lastIssues}`.slice(0, 300),
  });
  if (lastMeta) {
    recordProviderFailure(lastMeta.provider as ProviderName, lastMeta.model, 'malformed_json');
  }
  throw new Error(`AI response failed validation: ${lastIssues}`);
}

export async function probeModel(ref: ModelRef): Promise<{ connected: boolean; model: string; provider: string; latencyMs: number; error?: string }> {
  const start = now();
  try {
    const result = await runLLMTask([{ role: 'user', content: 'Reply with only valid JSON: {"status":"ok"}' }], {
      task: 'generic',
      provider: ref.provider,
      model: ref.model,
      timeoutMs: 8000,
      retries: 0,
      jsonMode: true,
      temperature: 0,
      maxTokens: 32,
      allowFallbacks: false,
    });
    const parsed = JSON.parse(cleanJsonOutput(result.text)) as { status?: string };
    if (parsed.status !== 'ok') throw new Error('Unexpected probe response');
    return { connected: true, model: ref.model, provider: ref.provider, latencyMs: now() - start };
  } catch (err) {
    return {
      connected: false,
      model: ref.model,
      provider: ref.provider,
      latencyMs: now() - start,
      error: sanitizeErrorMessage(err instanceof Error ? err.message : String(err)),
    };
  }
}

export { recordDeterministicFallback };
