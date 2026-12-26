import fs from 'node:fs';
import path from 'node:path';
import { put, list, get } from '@vercel/blob';
import type { LLMTask } from './model-config';
import type { FailureCategory } from './health';

export interface AIRequestLog {
  id: string;
  requestId: string;
  task: LLMTask | string;
  provider: string;
  model: string;
  endpoint?: string;
  projectId?: string;
  sessionId?: string;
  startedAt: string;
  latencyMs: number;
  success: boolean;
  attempts: number;
  fallbackUsed: boolean;
  retried: boolean;
  validationPassed: boolean;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  pricingTier?: 'free' | 'paid' | 'unknown';
  errorType?: string;
  errorMessage?: string;
  errorCategory?: FailureCategory;
  circuitOpen?: boolean;
  backoffMs?: number;
  blockedPaid?: boolean;
  deterministicFallback?: boolean;
  providerChain?: string[];
}

export interface ProviderSummary {
  total: number;
  successes: number;
  failures: number;
  successRate: number;
  rateLimits: number;
  timeouts: number;
  authFailures: number;
  circuitOpens: number;
  fallbackTriggers: number;
  avgLatencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalCostUsd: number;
}

export interface ObservabilitySummary {
  total: number;
  successRate: number;
  fallbackRate: number;
  avgLatencyMs: number;
  totalTokens: number;
  totalCostUsd: number;
  freeRequests: number;
  paidRequests: number;
  unknownCostRequests: number;
  blockedPaidRequests: number;
  deterministicFallbacks: number;
  rateLimitErrors: number;
  timeoutErrors: number;
  byProvider: Record<string, ProviderSummary>;
  byTask: Record<string, { total: number; success: number; successRate: number; avgLatencyMs: number; fallbackRate: number; avgTokens: number }>;
  byModel: Record<string, { total: number; success: number; successRate: number; avgLatencyMs: number; fallbackRate: number; totalTokens: number; totalCostUsd: number; pricingTier?: 'free' | 'paid' | 'unknown' }>;
}

const LOCAL_DIR = path.join(process.cwd(), '.shit-data');
const LOCAL_FILE = path.join(LOCAL_DIR, 'ai-observability.json');
const BLOB_PATH = 'shit-app/ai-observability.json';
const MAX_LOGS = 500;

function hasBlob(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL && process.env.BLOB_STORE_ID));
}

function isDeterministicLog(log: AIRequestLog): boolean {
  return log.deterministicFallback === true || log.provider === 'deterministic';
}

function sanitizeLog(log: Omit<AIRequestLog, 'id'>): AIRequestLog {
  return {
    id: `ail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    ...log,
    endpoint: log.endpoint?.slice(0, 120),
    projectId: log.projectId?.slice(0, 120),
    sessionId: log.sessionId?.slice(0, 120),
    errorMessage: log.errorMessage?.slice(0, 300),
    errorType: log.errorType?.slice(0, 80),
    providerChain: log.providerChain?.slice(0, 12).map((s) => s.slice(0, 120)),
  };
}

function parseLogs(data: unknown): AIRequestLog[] | null {
  if (Array.isArray(data)) return data as AIRequestLog[];
  const obj = data as { logs?: unknown } | null;
  if (obj && Array.isArray(obj.logs)) return obj.logs as AIRequestLog[];
  return null;
}

async function readStore(): Promise<AIRequestLog[]> {
  if (hasBlob()) {
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    try {
      const result = await get(BLOB_PATH, {
        access: 'private',
        useCache: false,
        ...(token ? { token } : {}),
      });
      if (result?.stream) {
        const parsed = parseLogs(await new Response(result.stream).json());
        if (parsed) return parsed;
      }
    } catch {
      // fall through to legacy public read
    }
    try {
      const { blobs } = await list({ prefix: BLOB_PATH, limit: 10, ...(token ? { token } : {}) });
      const found = blobs.find((b) => b.pathname === BLOB_PATH) || blobs[0];
      if (found) {
        const res = await fetch(found.url, { cache: 'no-store' });
        if (res.ok) {
          const parsed = parseLogs(await res.json());
          if (parsed) return parsed;
        }
      }
    } catch {
      // fall through to local
    }
  }
  try {
    if (!fs.existsSync(LOCAL_FILE)) return [];
    const raw = fs.readFileSync(LOCAL_FILE, 'utf8');
    const data = JSON.parse(raw);
    return Array.isArray(data) ? (data as AIRequestLog[]) : [];
  } catch {
    return [];
  }
}

async function writeStore(logs: AIRequestLog[]): Promise<void> {
  const trimmed = logs.slice(-MAX_LOGS);
  if (hasBlob()) {
    await put(BLOB_PATH, JSON.stringify(trimmed), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
      ...(process.env.BLOB_READ_WRITE_TOKEN ? { token: process.env.BLOB_READ_WRITE_TOKEN } : {}),
    });
    return;
  }
  if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
  fs.writeFileSync(LOCAL_FILE, JSON.stringify(trimmed, null, 2), 'utf8');
}

let writeQueue: Promise<void> = Promise.resolve();

export async function recordAIRequestLog(log: Omit<AIRequestLog, 'id'>): Promise<void> {
  const entry = sanitizeLog(log);
  writeQueue = writeQueue.then(async () => {
    const logs = await readStore();
    logs.push(entry);
    await writeStore(logs);
  }).catch(() => {});
  await writeQueue;
}

export async function recordDeterministicFallback(task: LLMTask | string, reason: string): Promise<void> {
  await recordAIRequestLog({
    requestId: `det_${Date.now().toString(36)}`,
    task,
    provider: 'deterministic',
    model: 'deterministic_fallback',
    startedAt: new Date().toISOString(),
    latencyMs: 0,
    success: true,
    attempts: 0,
    fallbackUsed: false,
    retried: false,
    validationPassed: true,
    pricingTier: 'free',
    estimatedCostUsd: 0,
    deterministicFallback: true,
    errorType: 'DeterministicFallback',
    errorMessage: reason.slice(0, 200),
  });
}

export async function listAIRequestLogs(limit = 200): Promise<AIRequestLog[]> {
  const logs = await readStore();
  return logs.slice(-Math.max(1, limit)).reverse();
}

export async function summarizeAIRequestLogs(): Promise<ObservabilitySummary> {
  const logs = await readStore();
  const aiLogs = logs.filter((l) => !isDeterministicLog(l));
  const total = aiLogs.length;
  const success = aiLogs.filter((l) => l.success).length;
  const fallback = aiLogs.filter((l) => l.fallbackUsed).length;
  const avgLatencyMs = total ? Math.round(aiLogs.reduce((s, l) => s + (l.latencyMs || 0), 0) / total) : 0;
  const totalTokens = aiLogs.reduce((s, l) => s + (l.totalTokens || 0), 0);
  const totalCostUsd = Number(aiLogs.reduce((s, l) => s + (l.estimatedCostUsd || 0), 0).toFixed(6));
  const freeRequests = aiLogs.filter((l) => l.pricingTier === 'free' || (l.provider === 'openrouter' && l.model.endsWith(':free'))).length;
  const paidRequests = aiLogs.filter((l) => l.pricingTier === 'paid').length;
  const unknownCostRequests = Math.max(0, total - freeRequests - paidRequests);
  const blockedPaidRequests = aiLogs.filter((l) => l.blockedPaid === true || (l.pricingTier === 'paid' && !l.success)).length;
  const deterministicFallbacks = logs.filter(isDeterministicLog).length;
  const rateLimitErrors = aiLogs.filter((l) => l.errorCategory === 'rate_limit').length;
  const timeoutErrors = aiLogs.filter((l) => l.errorCategory === 'timeout').length;

  const byProvider: Record<string, ProviderSummary> = {};
  const byTask: Record<string, { total: number; success: number; latency: number; fallback: number; tokens: number }> = {};
  const byModel: Record<string, { total: number; success: number; latency: number; fallback: number; totalTokens: number; totalCostUsd: number; pricingTier?: 'free' | 'paid' | 'unknown' }> = {};
  for (const l of aiLogs) {
    const p = l.provider || 'unknown';
    byProvider[p] ||= {
      total: 0, successes: 0, failures: 0, successRate: 0, rateLimits: 0, timeouts: 0,
      authFailures: 0, circuitOpens: 0, fallbackTriggers: 0, avgLatencyMs: 0,
      inputTokens: 0, outputTokens: 0, totalTokens: 0, totalCostUsd: 0,
    };
    byProvider[p].total++;
    byProvider[p].avgLatencyMs = Math.round((byProvider[p].avgLatencyMs * (byProvider[p].total - 1) + (l.latencyMs || 0)) / byProvider[p].total);
    byProvider[p].inputTokens += l.inputTokens || 0;
    byProvider[p].outputTokens += l.outputTokens || 0;
    byProvider[p].totalTokens += l.totalTokens || 0;
    byProvider[p].totalCostUsd = Number((byProvider[p].totalCostUsd + (l.estimatedCostUsd || 0)).toFixed(6));
    if (l.success) byProvider[p].successes++;
    else {
      byProvider[p].failures++;
      if (l.errorCategory === 'rate_limit') byProvider[p].rateLimits++;
      if (l.errorCategory === 'timeout') byProvider[p].timeouts++;
      if (l.errorCategory === 'auth' || l.errorCategory === 'forbidden') byProvider[p].authFailures++;
      if (l.circuitOpen) byProvider[p].circuitOpens++;
    }
    if (l.fallbackUsed) byProvider[p].fallbackTriggers++;

    const t = l.task || 'unknown';
    byTask[t] ||= { total: 0, success: 0, latency: 0, fallback: 0, tokens: 0 };
    byTask[t].total++; byTask[t].latency += l.latencyMs || 0; byTask[t].tokens += l.totalTokens || 0;
    if (l.success) byTask[t].success++;
    if (l.fallbackUsed) byTask[t].fallback++;

    const m = `${l.provider}/${l.model}`;
    byModel[m] ||= { total: 0, success: 0, latency: 0, fallback: 0, totalTokens: 0, totalCostUsd: 0, pricingTier: l.pricingTier || ((l.provider === 'openrouter' && l.model.endsWith(':free')) ? 'free' : 'unknown') };
    byModel[m].total++; byModel[m].latency += l.latencyMs || 0; byModel[m].totalTokens += l.totalTokens || 0; byModel[m].totalCostUsd += l.estimatedCostUsd || 0; byModel[m].pricingTier = l.pricingTier || byModel[m].pricingTier;
    if (l.success) byModel[m].success++;
    if (l.fallbackUsed) byModel[m].fallback++;
  }

  const byProviderOut = Object.fromEntries(Object.entries(byProvider).map(([k, v]) => [k, {
    ...v,
    successRate: v.total ? Number(((v.successes / v.total) * 100).toFixed(1)) : 0,
  }])) as Record<string, ProviderSummary>;
  const byTaskOut = Object.fromEntries(Object.entries(byTask).map(([k, v]) => [k, {
    total: v.total,
    success: v.success,
    successRate: v.total ? Number(((v.success / v.total) * 100).toFixed(1)) : 0,
    avgLatencyMs: v.total ? Math.round(v.latency / v.total) : 0,
    fallbackRate: v.total ? Number(((v.fallback / v.total) * 100).toFixed(1)) : 0,
    avgTokens: v.total ? Math.round(v.tokens / v.total) : 0,
  }])) as ObservabilitySummary['byTask'];
  const byModelOut = Object.fromEntries(Object.entries(byModel).map(([k, v]) => [k, {
    total: v.total,
    success: v.success,
    successRate: v.total ? Number(((v.success / v.total) * 100).toFixed(1)) : 0,
    avgLatencyMs: v.total ? Math.round(v.latency / v.total) : 0,
    fallbackRate: v.total ? Number(((v.fallback / v.total) * 100).toFixed(1)) : 0,
    totalTokens: v.totalTokens,
    totalCostUsd: Number(v.totalCostUsd.toFixed(6)),
    pricingTier: v.pricingTier as 'free' | 'paid' | 'unknown',
  }])) as ObservabilitySummary['byModel'];

  return {
    total,
    successRate: total ? Number(((success / total) * 100).toFixed(1)) : 0,
    fallbackRate: total ? Number(((fallback / total) * 100).toFixed(1)) : 0,
    avgLatencyMs,
    totalTokens,
    totalCostUsd,
    freeRequests,
    paidRequests,
    unknownCostRequests,
    blockedPaidRequests,
    deterministicFallbacks,
    rateLimitErrors,
    timeoutErrors,
    byProvider: byProviderOut,
    byTask: byTaskOut,
    byModel: byModelOut,
  };
}
