import { loadEnvLocal } from './load-env.mjs';
loadEnvLocal();

import fs from 'node:fs';
import path from 'node:path';
import { getProviderAvailability, type ProviderName } from '../src/lib/ai/model-config';
import { runEvalSuite } from '../src/lib/evals/runner';
import { listAIRequestLogs } from '../src/lib/ai/observability';

const OUT = path.join(process.cwd(), 'src/lib/evals/reports/latest-provider-benchmark.json');

interface ProviderBenchmarkRow {
  provider: ProviderName;
  mode: 'live_llm' | 'deterministic';
  model: string;
  status: 'benchmarked' | 'quota_blocked' | 'unavailable' | 'not_configured';
  datasetVersion: string;
  caseCount: number;
  score: number | null;
  metrics: Array<{ name: string; value: number; passed?: boolean }>;
  requests: number;
  successes: number;
  failures: number;
  rateLimits: number;
  avgLatencyMs: number;
  totalTokens: number;
  estimatedCostUsd: number;
  note: string;
}

async function main() {
  const availability = getProviderAvailability();
  const configured = availability.filter((p) => p.enabled && p.configured);
  const results: ProviderBenchmarkRow[] = [];

  // Deterministic baseline (kept strictly separate from live LLM results).
  const detStart = Date.now();
  process.env.AI_FORCE_DETERMINISTIC = 'true';
  delete process.env.AI_BENCHMARK_LOCK_PROVIDER;
  const det = await runEvalSuite('regression', { publishLatest: false, modeLabel: 'deterministic' });
  const detLogs = (await listAIRequestLogs(500).catch(() => [])).filter((l) => Date.parse(l.startedAt) >= detStart);
  delete process.env.AI_FORCE_DETERMINISTIC;
  results.push({
    provider: 'deterministic' as ProviderName,
    mode: 'deterministic',
    model: 'deterministic_fallback',
    status: 'benchmarked',
    datasetVersion: det.report.datasetVersion,
    caseCount: det.report.datasetSize,
    score: det.report.summary.score,
    metrics: det.report.metrics.map((m) => ({ name: m.name, value: m.value, passed: m.passed })),
    requests: detLogs.length,
    successes: 0,
    failures: 0,
    rateLimits: 0,
    avgLatencyMs: det.report.durationMs,
    totalTokens: 0,
    estimatedCostUsd: 0,
    note: 'Deterministic local-only mode (zero external AI calls); never mixed with live LLM scores.',
  });

  for (const p of configured) {
    process.env.AI_BENCHMARK_LOCK_PROVIDER = p.provider;
    process.env.AI_DISABLE_EXTERNAL_CALLS = 'false';
    process.env.AI_FORCE_DETERMINISTIC = 'false';
    const startedAt = Date.now();
    const { report } = await runEvalSuite('regression', {
      publishLatest: false,
      modeLabel: `live_llm_${p.provider}`,
    });
    const logs = (await listAIRequestLogs(500).catch(() => []))
      .filter((l) => Date.parse(l.startedAt) >= startedAt && l.provider === p.provider);
    const successes = logs.filter((l) => l.success).length;
    const failures = logs.length - successes;
    const rateLimits = logs.filter((l) => l.errorCategory === 'rate_limit').length;
    const latencySum = logs.reduce((s, l) => s + (l.latencyMs || 0), 0);
    const delta = {
      requests: logs.length,
      successes,
      failures,
      rateLimits,
      avgLatencyMs: logs.length ? Math.round(latencySum / logs.length) : 0,
      totalTokens: logs.reduce((s, l) => s + (l.totalTokens || 0), 0),
      estimatedCostUsd: Number(logs.reduce((s, l) => s + (l.estimatedCostUsd || 0), 0).toFixed(6)),
    };
    const liveSuccesses = successes;
    // Only report as benchmarked when live inference actually succeeded on the dataset.
    const status = liveSuccesses === 0
      ? (delta.rateLimits > 0 ? 'quota_blocked' : 'unavailable')
      : 'benchmarked';
    results.push({
      provider: p.provider,
      mode: 'live_llm',
      model: p.activeModel,
      status,
      datasetVersion: report.datasetVersion,
      caseCount: report.datasetSize,
      score: status === 'benchmarked' ? report.summary.score : null,
      metrics: status === 'benchmarked'
        ? report.metrics.map((m) => ({ name: m.name, value: m.value, passed: m.passed }))
        : [],
      requests: delta.requests,
      successes: liveSuccesses,
      failures: delta.failures,
      rateLimits: delta.rateLimits,
      avgLatencyMs: delta.avgLatencyMs,
      totalTokens: delta.totalTokens,
      estimatedCostUsd: delta.estimatedCostUsd,
      note: status === 'benchmarked'
        ? 'Live free-tier inference measured on identical golden dataset cases.'
        : 'Quota-blocked or unavailable; score intentionally withheld (never reported as benchmarked).',
    });
  }

  const output = {
    id: `provider-benchmark-${Date.now()}`,
    createdAt: new Date().toISOString(),
    datasetVersion: results[0]?.datasetVersion || 'golden-v1',
    note: 'Identical golden dataset cases across all providers. Deterministic results are separate from live LLM results. Quota-blocked providers have no score.',
    providers: results,
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(output, null, 2));
  console.log(JSON.stringify(output.providers.map((p) => ({
    provider: p.provider, mode: p.mode, model: p.model, status: p.status,
    score: p.score, successes: p.successes, rateLimits: p.rateLimits, avgLatencyMs: p.avgLatencyMs,
  })), null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
