import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { hasAdminToken, isAdminUser } from '@/lib/admin';
import { listAIRequestLogs, summarizeAIRequestLogs } from '@/lib/ai/observability';
import { getRouterConfig, isModelAllowed } from '@/lib/ai/model-config';
import { listProviderHealth } from '@/lib/ai/health';
import fs from 'node:fs';
import path from 'node:path';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function readJsonIfExists(file: string): unknown {
  try {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { return null; }
}

type Metric = { name: string; value: number; threshold?: number; passed?: boolean; unit?: string };
type EvalSummary = { score: number; passed: boolean; criticalFailures?: string[]; warnings?: string[] };
type EvalReport = {
  id: string; suite: string; datasetVersion?: string; datasetSize?: number; startedAt?: string; finishedAt?: string;
  summary?: EvalSummary; metrics?: Metric[]; limitations?: string[]; execution?: Record<string, unknown>;
} | null;

function regressionAlerts(latest: EvalReport, baseline: EvalReport): string[] {
  if (!latest?.metrics || !baseline?.metrics) return [];
  const baseByName = new Map(baseline.metrics.map((m) => [m.name, m]));
  const alerts: string[] = [];
  for (const m of latest.metrics) {
    const b = baseByName.get(m.name);
    if (!b) continue;
    const delta = m.value - b.value;
    const tolerance = m.threshold !== undefined ? Math.max(1, Math.round(m.threshold * 0.05)) : 3;
    if (delta < -tolerance) {
      alerts.push(`${m.name}: ${b.value}${m.unit || ''} → ${m.value}${m.unit || ''} (${delta}${m.unit || ''} vs baseline)`);
    }
    if (m.threshold !== undefined && m.passed === false && b.passed !== false) {
      alerts.push(`${m.name}: now below target ${m.threshold}${m.unit || ''} (baseline passed)`);
    }
  }
  return alerts;
}

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  const authorized = isAdminUser(user) || hasAdminToken(req);
  if (!authorized) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const [summary, logs] = await Promise.all([summarizeAIRequestLogs(), listAIRequestLogs(100)]);
  const reportsDir = path.join(process.cwd(), 'src/lib/evals/reports');
  const latest = readJsonIfExists(path.join(reportsDir, 'latest.json')) as EvalReport;
  const baseline = readJsonIfExists(path.join(process.cwd(), 'src/lib/evals/baselines/baseline.json')) as EvalReport;
  const stats = readJsonIfExists(path.join(reportsDir, 'latest-stats.json'));
  const benchmark = readJsonIfExists(path.join(reportsDir, 'latest-model-benchmark.json')) as {
    id?: string; createdAt?: string; models?: Array<{ provider: string; model: string; connected: boolean; latencyMs: number; quality: number; estimatedCostUsd: number | null; error: string | null }>; note?: string;
  } | null;

  const history: EvalReport[] = [];
  try {
    if (fs.existsSync(reportsDir)) {
      for (const name of fs.readdirSync(reportsDir).filter((n) => n.startsWith('eval-') && n.endsWith('.json')).sort().reverse().slice(0, 12)) {
        history.push(JSON.parse(fs.readFileSync(path.join(reportsDir, name), 'utf8')) as EvalReport);
      }
    }
  } catch { /* history is optional */ }

  const config = getRouterConfig();
  const routeConfig = Object.fromEntries(Object.entries(config.routes).map(([task, r]) => [task, {
    primary: { provider: r.primary.provider, model: r.primary.model, pricing: isModelAllowed(r.primary).pricing },
    fallbacks: r.fallbacks.map((f) => ({ provider: f.provider, model: f.model, pricing: isModelAllowed(f).pricing })),
    timeoutMs: r.timeoutMs, maxRetries: r.maxRetries, qualityTier: r.qualityTier,
  }]));

  const benchmarkByName = new Map((benchmark?.models || []).map((m) => [`${m.provider}/${m.model}`, m]));
  const configuredModels = Object.values(config.routes)
    .flatMap((r) => [r.primary, ...r.fallbacks])
    .filter((m, i, arr) => arr.findIndex((x) => x.provider === m.provider && x.model === m.model) === i)
    .map((m) => {
      const key = `${m.provider}/${m.model}`;
      const observed = summary?.byModel?.[key];
      const probe = benchmarkByName.get(key);
      const policy = isModelAllowed(m);
      return {
        provider: m.provider,
        model: m.model,
        pricingTier: policy.pricing,
        policyAllowed: policy.allowed,
        // 'measured' only when we have real runtime observations; 'unavailable' when a probe failed.
        availability: observed ? 'observed' : probe ? (probe.connected ? 'available' : 'unavailable') : 'not_measured',
        measuredRequests: observed ? observed.total : probe ? (probe.connected ? 1 : 0) : 0,
        successRate: observed?.successRate ?? null,
        avgLatencyMs: observed?.avgLatencyMs ?? probe?.latencyMs ?? null,
        totalTokens: observed?.totalTokens ?? null,
        totalCostUsd: observed?.totalCostUsd ?? (probe?.estimatedCostUsd ?? null),
        fallbackRate: observed?.fallbackRate ?? null,
        probeError: probe?.error ?? null,
      };
    });

  return NextResponse.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    auth: { mode: isAdminUser(user) ? 'admin_email_session' : 'admin_token' },
    zeroCost: {
      freeOnly: config.freeOnly,
      paidModelsAllowed: config.allowPaidModels,
      defaultProvider: config.defaultProvider,
      activeProvider: config.defaultProvider,
      activeModel: config.routes.generic.primary.model,
      paidRequestsLogged: summary?.paidRequests ?? 0,
      blockedPaidRequestsLogged: summary?.blockedPaidRequests ?? 0,
      freeRequestsLogged: summary?.freeRequests ?? 0,
      unknownCostRequestsLogged: summary?.unknownCostRequests ?? 0,
      deterministicFallbacks: summary?.deterministicFallbacks ?? 0,
      rateLimitErrors: summary?.rateLimitErrors ?? 0,
      timeoutErrors: summary?.timeoutErrors ?? 0,
      fallbackRate: summary?.fallbackRate ?? 0,
      totalTokens: summary?.totalTokens ?? 0,
      estimatedCostUsd: summary?.totalCostUsd ?? 0,
    },
    providers: {
      availability: config.providerAvailability,
      health: listProviderHealth(),
      metrics: summary?.byProvider ?? {},
    },
    routing: routeConfig,
    observability: { summary, recent: logs },
    evals: {
      latest,
      baseline,
      stats,
      history,
      regressionAlerts: regressionAlerts(latest, baseline),
    },
    benchmark: benchmark ? { id: benchmark.id, createdAt: benchmark.createdAt, note: benchmark.note, models: benchmark.models || [] } : null,
    modelLeaderboard: configuredModels,
    notes: [
      'Dashboard shows only measured/local records. Missing values mean not measured, never assumed passing.',
      'Cost is estimated only when AI_COST_INPUT_PER_1K_USD / AI_COST_OUTPUT_PER_1K_USD are configured; OpenRouter :free is $0.',
      'Live free-model benchmarks depend on provider free-tier quota; 429/rate-limited models are reported as unavailable, never as benchmarked.',
      'Deterministic fallback usage is tracked separately from live LLM inference.',
    ],
  });
}
