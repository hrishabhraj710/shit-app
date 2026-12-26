import type { ProviderName } from '../model-config';
import type { LLMMessage } from '../router';

export interface ProviderCallRequest {
  ref: { provider: ProviderName; model: string; baseUrl?: string };
  messages: LLMMessage[];
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  jsonMode: boolean;
}

export interface ProviderCallResult {
  text: string;
  usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
  status?: number;
  headers?: Headers;
}

export interface ProviderAdapter {
  provider: ProviderName;
  call(request: ProviderCallRequest): Promise<ProviderCallResult>;
}

export class ProviderHttpError extends Error {
  status: number;
  retryAfterMs?: number;
  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.name = 'ProviderHttpError';
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export class ProviderTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderTimeoutError';
  }
}

export class ProviderRateLimitError extends ProviderHttpError {
  constructor(message: string, retryAfterMs?: number) {
    super(429, message, retryAfterMs);
    this.name = 'ProviderRateLimitError';
  }
}

export class MalformedJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MalformedJsonError';
  }
}

export function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(Math.round(seconds * 1000), 8000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.min(Math.max(0, date - Date.now()), 8000);
  return undefined;
}

/** Never store or surface raw provider error bodies / credentials. */
export function redactProviderError(text: string): string {
  return text
    .slice(0, 200)
    .replace(/[A-Za-z0-9_\-]{20,}/g, '[redacted]')
    .replace(/(api[_-]?key|token|secret)\s*[:=]\s*\S+/gi, '$1=[redacted]');
}

export function normalizeUsage(raw: unknown): ProviderCallResult['usage'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const input = Number(r.prompt_tokens ?? r.input_tokens ?? r.total_input_tokens ?? r.prompt_token_count ?? r.inputTokenCount ?? 0) || undefined;
  const output = Number(r.completion_tokens ?? r.output_tokens ?? r.total_output_tokens ?? r.candidates_token_count ?? r.outputTokenCount ?? 0) || undefined;
  const total = Number(r.total_tokens ?? r.total_token_count ?? r.totalTokenCount ?? 0) || undefined;
  if (!input && !output && !total) return undefined;
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: total ?? (input && output ? input + output : undefined),
  };
}

