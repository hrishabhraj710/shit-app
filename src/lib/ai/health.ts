import type { ProviderName } from './model-config';

export type FailureCategory =
  | 'rate_limit'
  | 'auth'
  | 'forbidden'
  | 'server_error'
  | 'timeout'
  | 'malformed_json'
  | 'network'
  | 'bad_request'
  | 'circuit_open'
  | 'policy_blocked';

export interface ProviderHealth {
  provider: ProviderName;
  model: string;
  requests: number;
  successes: number;
  failures: number;
  rateLimits: number;
  timeouts: number;
  authFailures: number;
  fallbackTriggered: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  totalLatencyMs: number;
  avgLatencyMs: number;
  consecutiveFailures: number;
  circuitOpen: boolean;
  openUntil: number;
  lastFailureAt?: string;
  lastSuccessAt?: string;
  lastErrorCategory?: FailureCategory;
}

const FAILURE_THRESHOLD = Math.max(1, Number(process.env.AI_CIRCUIT_FAILURE_THRESHOLD || '3'));
const COOLDOWN_MS = Math.max(5000, Number(process.env.AI_CIRCUIT_COOLDOWN_MS || '60000'));

const store = new Map<string, ProviderHealth>();

function key(provider: string, model: string): string {
  return `${provider}::${model}`;
}

export function getProviderHealth(provider: ProviderName, model: string): ProviderHealth {
  const k = key(provider, model);
  let entry = store.get(k);
  if (!entry) {
    entry = {
      provider, model,
      requests: 0, successes: 0, failures: 0, rateLimits: 0, timeouts: 0, authFailures: 0,
      fallbackTriggered: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedCostUsd: 0,
      totalLatencyMs: 0, avgLatencyMs: 0, consecutiveFailures: 0, circuitOpen: false, openUntil: 0,
    };
    store.set(k, entry);
  }
  if (entry.circuitOpen && Date.now() >= entry.openUntil) {
    entry.circuitOpen = false;
    entry.consecutiveFailures = 0;
    entry.openUntil = 0;
  }
  return entry;
}

export function isCircuitOpen(provider: ProviderName, model: string): boolean {
  return getProviderHealth(provider, model).circuitOpen;
}

export function recordProviderSuccess(
  provider: ProviderName, model: string, latencyMs: number,
  usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number },
  costUsd?: number
): void {
  const h = getProviderHealth(provider, model);
  h.requests++;
  h.successes++;
  h.consecutiveFailures = 0;
  h.circuitOpen = false;
  h.openUntil = 0;
  h.totalLatencyMs += latencyMs;
  h.avgLatencyMs = Math.round(h.totalLatencyMs / h.successes);
  h.inputTokens += usage?.inputTokens || 0;
  h.outputTokens += usage?.outputTokens || 0;
  h.totalTokens += usage?.totalTokens || 0;
  h.estimatedCostUsd = Number((h.estimatedCostUsd + (costUsd || 0)).toFixed(6));
  h.lastSuccessAt = new Date().toISOString();
}

export function recordProviderFailure(
  provider: ProviderName, model: string, category: FailureCategory,
  options?: { isFallback?: boolean; retryAfterMs?: number }
): void {
  const h = getProviderHealth(provider, model);
  h.requests++;
  h.failures++;
  h.consecutiveFailures++;
  h.lastFailureAt = new Date().toISOString();
  h.lastErrorCategory = category;
  if (category === 'rate_limit') h.rateLimits++;
  if (category === 'timeout') h.timeouts++;
  if (category === 'auth' || category === 'forbidden') h.authFailures++;
  if (options?.isFallback) h.fallbackTriggered++;
  // Rate limits / auth / 403 open the circuit quickly; transient 5xx/timeout after threshold.
  const shouldTrip = category === 'rate_limit' || category === 'auth' || category === 'forbidden'
    ? h.consecutiveFailures >= Math.min(2, FAILURE_THRESHOLD)
    : h.consecutiveFailures >= FAILURE_THRESHOLD;
  if (shouldTrip) {
    h.circuitOpen = true;
    const backoff = category === 'rate_limit' && options?.retryAfterMs
      ? Math.min(Math.max(options.retryAfterMs, COOLDOWN_MS), 300000)
      : COOLDOWN_MS;
    h.openUntil = Date.now() + backoff;
  }
}

export function listProviderHealth(): ProviderHealth[] {
  return [...store.values()].map((h) => ({ ...getProviderHealth(h.provider, h.model) }));
}

/** Exposed for tests to isolate circuit state between suites. */
export function resetProviderHealth(): void {
  store.clear();
}
