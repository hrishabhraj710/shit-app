'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

type Metric = { name: string; value: number; unit?: string; threshold?: number; passed?: boolean; details?: string };
type EvalReport = {
  id: string; suite: string; datasetVersion?: string; datasetSize?: number; startedAt?: string; finishedAt?: string;
  summary?: { score: number; passed: boolean; criticalFailures: string[]; warnings: string[] };
  metrics?: Metric[];
  limitations?: string[];
  execution?: Record<string, unknown>;
} | null;
type ProviderSummary = {
  total: number; successes: number; failures: number; successRate: number;
  rateLimits: number; timeouts: number; authFailures: number; circuitOpens: number;
  fallbackTriggers: number; avgLatencyMs: number; inputTokens: number; outputTokens: number;
  totalTokens: number; totalCostUsd: number;
};
type ProviderAvailability = {
  provider: string; label: string; configured: boolean; enabled: boolean; freeVerified: boolean;
  activeModel: string; freeModels: string[]; docsUrl: string; reason?: string;
};
type ProviderHealth = {
  provider: string; model: string; requests: number; successes: number; failures: number;
  rateLimits: number; timeouts: number; circuitOpen: boolean; consecutiveFailures: number;
  avgLatencyMs: number; totalTokens: number; estimatedCostUsd: number; lastErrorCategory?: string;
};
type Summary = {
  total: number; successRate: number; fallbackRate: number; avgLatencyMs: number;
  totalTokens?: number; totalCostUsd?: number; freeRequests?: number; paidRequests?: number; unknownCostRequests?: number;
  blockedPaidRequests?: number; deterministicFallbacks?: number; rateLimitErrors?: number; timeoutErrors?: number;
  byProvider?: Record<string, ProviderSummary>;
  byModel?: Record<string, { total: number; successRate: number; fallbackRate: number; avgLatencyMs: number; totalTokens: number; totalCostUsd: number; pricingTier?: string }>;
  byTask?: Record<string, { total: number; successRate: number; fallbackRate: number; avgLatencyMs: number; avgTokens: number }>;
};
type Recent = { id: string; startedAt: string; task: string; provider: string; model: string; latencyMs: number; success: boolean; fallbackUsed: boolean };
type LeaderRow = {
  provider: string; model: string; pricingTier: string; policyAllowed: boolean; availability: string;
  measuredRequests: number; successRate: number | null; avgLatencyMs: number | null;
  totalTokens: number | null; totalCostUsd: number | null; fallbackRate: number | null; probeError: string | null;
};
type StatBlock = Record<string, { mean: number; stdDev: number; ci95: [number, number]; samples: number }>;
type DashboardData = {
  generatedAt?: string;
  auth?: { mode: string };
  zeroCost?: {
    freeOnly: boolean; paidModelsAllowed: boolean; defaultProvider: string; activeProvider: string; activeModel: string;
    paidRequestsLogged: number; blockedPaidRequestsLogged: number; freeRequestsLogged: number; unknownCostRequestsLogged: number;
    deterministicFallbacks: number; rateLimitErrors: number; timeoutErrors: number;
    fallbackRate: number; totalTokens: number; estimatedCostUsd: number;
  };
  providers?: { availability: ProviderAvailability[]; health: ProviderHealth[]; metrics: Record<string, ProviderSummary> };
  routing?: Record<string, { primary: { provider: string; model: string; pricing: string }; fallbacks: Array<{ provider: string; model: string; pricing: string }>; timeoutMs: number; maxRetries: number; qualityTier: string }>;
  observability?: { summary?: Summary; recent?: Recent[] };
  evals?: { latest?: EvalReport; baseline?: EvalReport; stats?: StatBlock | null; history?: EvalReport[]; regressionAlerts?: string[] };
  benchmark?: { id: string; createdAt: string; note: string; models: Array<{ provider: string; model: string; connected: boolean; latencyMs: number; quality: number; estimatedCostUsd: number | null; error: string | null }> } | null;
  modelLeaderboard?: LeaderRow[];
  notes?: string[];
};

const PRIORITY_METRICS = [
  'question_quality', 'grading_agreement', 'grounding', 'hallucination_rate',
  'difficulty_progression', 'adaptive_performance', 'follow_up_quality',
  'numerical_accuracy', 'duplicate_rate', 'prompt_injection_block_rate',
];

export default function AIQualityDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);

  async function load(t = token) {
    try {
      const res = await fetch('/api/admin/ai-quality', { headers: t ? { 'x-ai-admin-token': t } : undefined, cache: 'no-store' });
      const json = (await res.json()) as DashboardData & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Failed to load');
      setData(json);
      setError('');
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load');
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    async function initialLoad() {
      try {
        const res = await fetch('/api/admin/ai-quality', { cache: 'no-store' });
        const json = (await res.json()) as DashboardData & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Failed to load');
        setData(json);
        setError('');
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : 'Failed to load');
      } finally {
        setLoading(false);
      }
    }
    void initialLoad();
  }, []);

  const summary = data?.observability?.summary;
  const latest: EvalReport = data?.evals?.latest ?? null;
  const baseline: EvalReport = data?.evals?.baseline ?? null;
  const stats = data?.evals?.stats;
  const alerts = data?.evals?.regressionAlerts || [];
  const history = (data?.evals?.history || []).filter((r): r is NonNullable<EvalReport> => Boolean(r));
  const priority = (latest?.metrics || []).filter((m) => PRIORITY_METRICS.some((k) => m.name.toLowerCase().includes(k)));

  return (
    <main className="min-h-screen bg-[#fafafa] px-4 sm:px-6 py-10 text-neutral-900">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-neutral-500">Admin · Server-authorized</p>
            <h1 className="mt-2 text-3xl sm:text-4xl font-serif font-black tracking-tight">AI Quality Dashboard</h1>
            <p className="mt-2 text-sm text-neutral-600">Measured runtime logs and eval reports only. Missing values mean not measured. No secrets or raw private answers shown.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Optional admin token"
              aria-label="Admin token" className="rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm w-56" />
            <button onClick={() => { setLoading(true); void load(); }} disabled={loading}
              className="rounded-xl bg-neutral-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}. If you are not an admin email session, set <code>AI_DASHBOARD_TOKEN</code> and enter it above.</div>}

        {/* Zero-cost policy + overall status */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card label="Eval status" value={latest ? (latest.summary?.passed ? 'PASS' : 'FAIL') : 'NOT MEASURED'}
            sub={latest ? `Score ${latest.summary?.score ?? '-'}/100 · ${latest.suite}` : 'Run npm run eval'} />
          <Card label="Requests logged" value={summary?.total ?? '-'}
            sub={data?.zeroCost ? `Free: ${data.zeroCost.freeRequestsLogged} · Paid: ${data.zeroCost.paidRequestsLogged} · Blocked paid: ${data.zeroCost.blockedPaidRequestsLogged}` : undefined} />
          <Card label="Success / fallback" value={summary ? `${summary.successRate}% / ${summary.fallbackRate}%` : '-'}
            sub={summary ? `Avg latency ${summary.avgLatencyMs} ms · 429s: ${data?.zeroCost?.rateLimitErrors ?? 0} · Timeouts: ${data?.zeroCost?.timeoutErrors ?? 0}` : undefined} />
          <Card label="Zero-cost policy" value={data?.zeroCost?.freeOnly ? 'FREE ONLY' : 'UNRESTRICTED'}
            sub={`Paid models allowed: ${data?.zeroCost?.paidModelsAllowed ? 'yes' : 'no'} · Active: ${data?.zeroCost?.activeProvider || '-'}/${data?.zeroCost?.activeModel || '-'}`} />
          <Card label="Usage / deterministic" value={`${data?.zeroCost?.totalTokens ?? summary?.totalTokens ?? 0} tokens`}
            sub={`Est. cost: $${data?.zeroCost?.estimatedCostUsd ?? 0} · Deterministic fallback uses: ${data?.zeroCost?.deterministicFallbacks ?? 0}`} />
        </section>

        <Panel title="Provider Availability, Health & Per-Provider Metrics">
          {!data?.providers?.availability?.length ? <Empty text="No provider policy data." /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead><tr className="border-b text-neutral-500"><th className="py-2">Provider</th><th>Key</th><th>Free $0</th><th>Active model</th><th>Reqs</th><th>OK / Fail</th><th>429 / TO</th><th>Fallbacks</th><th>Avg ms</th><th>Tokens</th><th>Est. cost</th><th>Circuit</th></tr></thead>
                <tbody>
                  {data.providers.availability.map((p) => {
                    const m = data.providers?.metrics?.[p.provider];
                    const h = (data.providers?.health || []).find((x) => x.provider === p.provider);
                    return (
                      <tr key={p.provider} className="border-b border-neutral-100">
                        <td className="py-2 font-medium">{p.label || p.provider}<div className="text-[10px] text-neutral-500">{p.reason || 'Ready'}</div></td>
                        <td>{p.configured ? 'configured' : 'missing'}</td>
                        <td>{p.freeVerified ? 'verified' : 'not $0'}</td>
                        <td>{p.activeModel}</td>
                        <td>{m?.total ?? 0}</td>
                        <td>{m?.successes ?? 0} / {m?.failures ?? 0}</td>
                        <td>{m?.rateLimits ?? 0} / {m?.timeouts ?? 0}</td>
                        <td>{m?.fallbackTriggers ?? 0}</td>
                        <td>{m?.avgLatencyMs ?? '-'}</td>
                        <td>{m?.totalTokens ?? 0}</td>
                        <td>${m?.totalCostUsd ?? 0}</td>
                        <td>{h?.circuitOpen ? 'OPEN' : 'closed'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        {alerts.length > 0 && <List title="Regression alerts (vs measured baseline)" items={alerts} tone="red" />}

        {/* Quality metrics */}
        <section className="grid gap-4 lg:grid-cols-2">
          <Panel title="Key AI Quality Metrics (latest eval)">
            {priority.length === 0 ? <Empty text="No metric breakdown in latest eval report." /> : <MetricTable metrics={priority} />}
          </Panel>
          <Panel title="Latest Eval Report">
            {!latest ? <Empty text="No eval report found. Run npm run eval or npm run eval:regression." /> : (
              <div className="space-y-3">
                <p className="text-sm text-neutral-600">
                  Suite: <b>{latest.suite}</b> · Dataset: {latest.datasetVersion || '-'} ({latest.datasetSize ?? '-'}) ·
                  Score: <b>{latest.summary?.score ?? '-'}%</b> · {latest.summary?.passed ? 'PASS' : 'FAIL'}
                  {latest.finishedAt ? ` · ${new Date(latest.finishedAt).toLocaleString()}` : ''}
                </p>
                <MetricTable metrics={latest.metrics || []} />
                {(latest.summary?.criticalFailures?.length || 0) > 0 && <List title="Critical failures" items={latest.summary!.criticalFailures} tone="red" />}
                {(latest.summary?.warnings?.length || 0) > 0 && <List title="Warnings" items={latest.summary!.warnings} tone="amber" />}
                {(latest.limitations?.length || 0) > 0 && <List title="Limitations" items={latest.limitations!} tone="amber" />}
              </div>
            )}
          </Panel>
        </section>

        {/* Repeated-run stats / baseline */}
        <section className="grid gap-4 lg:grid-cols-2">
          <Panel title="Repeated-Run Statistics (mean / stddev / 95% CI)">
            {!stats || Object.keys(stats).length === 0 ? <Empty text="No repeated-run statistics. Run EVAL_REPEATS=5 npm run eval." /> : (
              <div className="overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead><tr className="border-b text-neutral-500"><th className="py-2">Metric</th><th>Samples</th><th>Mean</th><th>Std dev</th><th>95% CI</th></tr></thead>
                  <tbody>
                    {Object.entries(stats).map(([name, s]) => (
                      <tr key={name} className="border-b border-neutral-100"><td className="py-2 font-medium">{name}</td><td>{s.samples}</td><td>{s.mean}</td><td>{s.stdDev}</td><td>[{s.ci95?.[0]}, {s.ci95?.[1]}]</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Panel title="Measured Baseline / Regression Reference">
            {!baseline ? <Empty text="No baseline.json found." /> : (
              <div className="space-y-3">
                <p className="text-xs text-neutral-600">Baseline suite: <b>{baseline.suite}</b> · Score {baseline.summary?.score ?? '-'}/100 · {baseline.summary?.passed ? 'PASS' : 'FAIL'}</p>
                <MetricTable metrics={baseline.metrics || []} />
                <p className="text-[11px] text-neutral-500">Alerts: {alerts.length === 0 ? 'none vs baseline' : `${alerts.length} regression(s)`}</p>
              </div>
            )}
          </Panel>
        </section>

        {/* Model leaderboard & availability */}
        <Panel title="Model Availability & Quality Leaderboard (measured only)">
          {!data?.modelLeaderboard || data.modelLeaderboard.length === 0 ? <Empty text="No configured models." /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead><tr className="border-b text-neutral-500"><th className="py-2">Provider / Model</th><th>Pricing</th><th>Availability</th><th>Reqs</th><th>Success</th><th>Fallback</th><th>Avg ms</th><th>Tokens</th><th>Cost USD</th></tr></thead>
                <tbody>
                  {data.modelLeaderboard.map((m) => (
                    <tr key={`${m.provider}/${m.model}`} className="border-b border-neutral-100">
                      <td className="py-2 font-medium">{m.provider}/{m.model}</td>
                      <td>{m.pricingTier}</td>
                      <td><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${m.availability === 'observed' || m.availability === 'available' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{m.availability}</span>{m.probeError ? <span className="ml-1 text-[10px] text-neutral-500">{m.probeError}</span> : null}</td>
                      <td>{m.measuredRequests}</td>
                      <td>{m.successRate === null ? '-' : `${m.successRate}%`}</td>
                      <td>{m.fallbackRate === null ? '-' : `${m.fallbackRate}%`}</td>
                      <td>{m.avgLatencyMs ?? '-'}</td>
                      <td>{m.totalTokens ?? '-'}</td>
                      <td>{m.totalCostUsd ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data?.benchmark && (
            <p className="mt-3 text-[11px] text-neutral-500">
              Last model benchmark: {new Date(data.benchmark.createdAt).toLocaleString()} · {data.benchmark.models.filter((m) => m.connected).length}/{data.benchmark.models.length} reachable · {data.benchmark.note}
            </p>
          )}
        </Panel>

        {/* Task & request observability */}
        <section className="grid gap-4 lg:grid-cols-2">
          <Panel title="Task Performance & Fallback Frequency (observed)">
            {!summary?.byTask || Object.keys(summary.byTask).length === 0 ? <Empty text="No task observations yet." /> : (
              <div className="overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead><tr className="border-b text-neutral-500"><th className="py-2">Task</th><th>Reqs</th><th>Success</th><th>Fallback</th><th>Avg ms</th><th>Avg tokens</th></tr></thead>
                  <tbody>
                    {Object.entries(summary.byTask).map(([task, v]) => (
                      <tr key={task} className="border-b border-neutral-100"><td className="py-2 font-medium">{task}</td><td>{v.total}</td><td>{v.successRate}%</td><td>{v.fallbackRate}%</td><td>{v.avgLatencyMs}</td><td>{v.avgTokens}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Panel title="Recent Requests (privacy-safe)">
            {!data?.observability?.recent?.length ? <Empty text="No logs yet." /> : (
              <div className="overflow-auto max-h-96">
                <table className="w-full text-left text-xs">
                  <thead><tr className="border-b text-neutral-500"><th className="py-2">Time</th><th>Task</th><th>Model</th><th>ms</th><th>OK</th><th>Fallback</th></tr></thead>
                  <tbody>
                    {data.observability.recent.map((l) => (
                      <tr key={l.id} className="border-b border-neutral-100"><td className="py-2 whitespace-nowrap">{new Date(l.startedAt).toLocaleString()}</td><td>{l.task}</td><td>{l.provider}/{l.model}</td><td>{l.latencyMs}</td><td>{l.success ? 'yes' : 'no'}</td><td>{l.fallbackUsed ? 'yes' : 'no'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </section>

        {/* Evaluation history & routing config */}
        <section className="grid gap-4 lg:grid-cols-2">
          <Panel title="Evaluation History">
            {history.length === 0 ? <Empty text="No eval history yet." /> : (
              <div className="overflow-auto max-h-80">
                <table className="w-full text-left text-xs">
                  <thead><tr className="border-b text-neutral-500"><th className="py-2">Time</th><th>Suite</th><th>Score</th><th>Status</th><th>Mode</th></tr></thead>
                  <tbody>
                    {history.map((r) => (
                      <tr key={r.id} className="border-b border-neutral-100">
                        <td className="py-2 whitespace-nowrap">{new Date(r.finishedAt || r.startedAt || r.id).toLocaleString()}</td>
                        <td>{r.suite}</td><td>{r.summary?.score ?? '-'}</td>
                        <td>{r.summary?.passed ? 'PASS' : 'FAIL'}</td>
                        <td>{String(r.execution?.mode || r.execution?.executionMode || 'recorded')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Panel title="Model Routing Config (effective, policy-filtered)">
            <pre className="overflow-auto rounded-lg bg-neutral-50 p-3 text-xs max-h-80">{JSON.stringify(data?.routing || {}, null, 2)}</pre>
          </Panel>
        </section>

        <Panel title="Limitations / Honesty">
          <ul className="list-disc pl-5 text-sm text-neutral-700 space-y-1">
            {(latest?.limitations || ['Run evals to generate measured quality reports.']).map((l) => <li key={l}>{l}</li>)}
            {(data?.notes || []).map((n) => <li key={n}>{n}</li>)}
          </ul>
        </Panel>
      </div>
    </main>
  );
}

function Card({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return <div className="rounded-2xl border border-neutral-200 bg-white p-4"><div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{label}</div><div className="mt-2 text-2xl font-bold">{value}</div>{sub && <div className="mt-1 text-[11px] text-neutral-600">{sub}</div>}</div>;
}
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="rounded-2xl border border-neutral-200 bg-white p-5"><h2 className="mb-4 text-sm font-bold uppercase tracking-wide text-neutral-700">{title}</h2>{children}</section>;
}
function Empty({ text }: { text: string }) { return <p className="text-sm text-neutral-500">{text}</p>; }
function MetricTable({ metrics }: { metrics: Metric[] }) {
  return <div className="overflow-auto"><table className="w-full text-left text-xs"><thead><tr className="border-b text-neutral-500"><th className="py-2">Metric</th><th>Value</th><th>Target</th><th>Status</th><th>Details</th></tr></thead><tbody>{metrics.map((m) => (
    <tr key={m.name} className="border-b border-neutral-100"><td className="py-2 font-medium">{m.name}</td><td>{m.value}{m.unit || ''}</td><td>{m.threshold ?? '-'}{m.unit || ''}</td><td>{m.passed === undefined ? '-' : m.passed ? 'PASS' : 'FAIL'}</td><td>{m.details || ''}</td></tr>
  ))}</tbody></table></div>;
}
function List({ title, items, tone }: { title: string; items: string[]; tone: 'red' | 'amber' }) {
  const cls = tone === 'red' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800';
  return <div className={`rounded-lg border p-3 text-sm ${cls}`}><div className="font-semibold mb-1">{title}</div><ul className="list-disc pl-5">{items.map((i) => <li key={i}>{i}</li>)}</ul></div>;
}
