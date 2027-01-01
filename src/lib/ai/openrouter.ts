/**
 * OpenRouter/LLM compatibility layer.
 * Existing callers keep using these functions; routing, fallback, retries, timeouts,
 * and observability now live in router.ts + model-config.ts.
 */
import type { ZodType } from 'zod';
import { cleanJsonOutput as cleanJsonOutputInner, probeModel, runLLMTask, runLLMTaskJson } from './router';
import { getRouteForTask, hasValidApiKey, isModelAllowed, type LLMTask } from './model-config';

export interface OpenRouterMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface OpenRouterCallOptions {
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  /** Absolute epoch-ms budget across primary and fallback providers. */
  deadlineMs?: number;
  retries?: number;
  retryDelayMs?: number;
  jsonMode?: boolean;
  model?: string;
  task?: LLMTask;
  cacheKey?: string;
  cacheTtlMs?: number;
  meta?: { projectId?: string; sessionId?: string; endpoint?: string };
}

export type ModelTier = 'fast' | 'default' | 'reasoning';

export function isOpenRouterConfigured(): boolean {
  const key = process.env.OPENROUTER_API_KEY;
  return Boolean(key && key.length > 20 && !key.includes('your-openrouter-api-key') && !key.includes('sk-or-placeholder') && !key.includes('placeholder'));
}

export function externalAICallsDisabled(): boolean {
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') return true;
  return process.env.AI_DISABLE_EXTERNAL_CALLS === 'true' || process.env.AI_FORCE_DETERMINISTIC === 'true';
}

export function isAIFeatureAvailable(): boolean {
  // Zero-cost default: external AI is optional and only used when at least one
  // verified free provider is configured and allowed by policy.
  if (externalAICallsDisabled()) return false;
  const route = getRouteForTask('generic');
  const candidates = [route.primary, ...route.fallbacks];
  return candidates.some((m) => isModelAllowed(m).allowed && isModelAllowed(m).pricing === 'free' && hasValidApiKey(m.provider));
}

export function getConfiguredModel(): string {
  return getRouteForTask('generic').primary.model;
}

export function getModelForTier(tier: ModelTier = 'default'): string {
  if (tier === 'fast') return getRouteForTask('question_generation_mcq').primary.model;
  if (tier === 'reasoning') return getRouteForTask('answer_evaluation').primary.model;
  return getConfiguredModel();
}

export async function callOpenRouter(messages: OpenRouterMessage[], options: OpenRouterCallOptions = {}): Promise<string> {
  const result = await runLLMTask(messages, {
    task: options.task || 'generic',
    temperature: options.temperature,
    maxTokens: options.maxTokens,
    timeoutMs: options.timeoutMs,
    deadlineMs: options.deadlineMs,
    retries: options.retries,
    jsonMode: options.jsonMode,
    model: options.model,
    cacheKey: options.cacheKey,
    cacheTtlMs: options.cacheTtlMs,
    meta: options.meta,
  });
  return result.text;
}

export interface JsonCallParams<T> {
  messages: OpenRouterMessage[];
  schema: ZodType<T>;
  options?: OpenRouterCallOptions;
  attempts?: number;
  cacheKey?: string;
  cacheTtlMs?: number;
  task?: LLMTask;
  meta?: { projectId?: string; sessionId?: string; endpoint?: string };
}

export async function callOpenRouterJson<T>(params: JsonCallParams<T>): Promise<T> {
  const { messages, schema, options = {}, attempts = 2, cacheKey, cacheTtlMs, task, meta } = params;
  const { data } = await runLLMTaskJson({
    task: task || options.task || 'generic',
    messages,
    schema,
    attempts,
    options: { ...options, cacheKey, cacheTtlMs, meta: meta || options.meta },
  });
  return data;
}

export function buildCacheKey(parts: unknown): string {
  // stable JSON hash key for callers
  return `ai:${Buffer.from(JSON.stringify(parts)).toString('base64url').slice(0, 180)}`;
}

export async function probeOpenRouterConnection(): Promise<{ connected: boolean; model: string; latencyMs: number; error?: string; }> {
  const ref = getRouteForTask('generic').primary;
  const res = await probeModel(ref);
  return { connected: res.connected, model: res.model, latencyMs: res.latencyMs, error: res.error };
}

export function cleanJsonOutput(text: string): string {
  return cleanJsonOutputInner(text);
}
