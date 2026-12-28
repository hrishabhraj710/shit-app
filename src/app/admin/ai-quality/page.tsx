'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Activity, AlertTriangle, Gauge, RefreshCw, ShieldCheck, type LucideIcon } from 'lucide-react';
import { Alert, Badge, Button, Card, CardHeader, Input, PageHeader, Skeleton } from '@/components/ui';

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

  const load = useCallback(async (t = token) => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/ai-quality', {
        headers: t ? { 'x-ai-admin-token': t } : undefined,
        cache: 'no-store',
      });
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
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/ai-quality', { cache: 'no-store' })
      .then(async (res) => {
        const json = (await res.json()) as DashboardData & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Failed to load');
        return json;
      })
      .then((json) => { if (!cancelled) { setData(json); setError(''); } })
      .catch((e: unknown) => {
        if (!cancelled) { setError(e instanceof Error ? e.message : 'Failed to load'); setData(null); }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const summary = data?.observability?.summary;
  const latest: EvalReport = data?.evals?.latest ?? null;
  const baseline: EvalReport = data?.evals?.baseline ?? null;
  const stats = data?.evals?.stats;
  const alerts = data?.evals?.regressionAlerts || [];
  const history = (data?.evals?.history || []).filter((r): r is NonNullable<EvalReport> => Boolean(r));
  const priority = (latest?.metrics || []).filter((m) => PRIORITY_METRICS.some((k) => m.name.toLowerCase().includes(k)));

  return (
    <main className="min-h-screen flex flex-col bg-canvas text-ink">
      <div className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
        <PageHeader
          eyebrow="Admin · Server-authorized"
          title="AI Quality Dashboard"
          description="Measured runtime logs and eval reports only. Missing values mean not measured. No secrets or raw private answers shown."
          actions={
            <>
              <Input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Optional admin token"
                aria-label="Admin token"
                className="w-full sm:w-52"
              />
              <Button onClick={() => void load()} loading={loading}>
                {!loading && <><RefreshCw className="h-4 w-4" /> Refresh</>}
              </Button>
            </>
          }
        />

        {error && (
          <Alert tone="warning" title="Authorization required">
            {error} — set AI_DASHBOARD_TOKEN above or sign in with an authorized admin account.
          </Alert>
        )}

        {loading && !data ? (
          <div className="space-y-6" role="status" aria-label="Loading AI quality dashboard">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
            </div>
            <Skeleton className="h-64 rounded-2xl" />
          </div>
        ) : (
          <>
            {/* Zero-cost policy + overall status */}
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatBlock label="Eval status" value={latest ? (latest.summary?.passed ? 'PASS' : 'FAIL') : 'NOT MEASURED'}
                sub={latest ? `Score ${latest.summary?.score ?? '-'}/100 · ${latest.suite}` : 'Run npm run eval'}
                tone={latest ? (latest.summary?.passed ? 'success' : 'danger') : 'neutral'} />
              <StatBlock label="Requests logged" value={summary?.total ?? '-'}
                sub={data?.zeroCost ? `Free: ${data.zeroCost.freeRequestsLogged} · Paid: ${data.zeroCost.paidRequestsLogged} · Blocked paid: ${data.zeroCost.blockedPaidRequestsLogged}` : undefined} />
              <StatBlock label="Success / fallback" value={summary ? `${summary.successRate}% / ${summary.fallbackRate}%` : '-'}
                sub={summary ? `Avg latency ${summary.avgLatencyMs} ms · 429s: ${data?.zeroCost?.rateLimitErrors ?? 0} · Timeouts: ${data?.zeroCost?.timeoutErrors ?? 0}` : undefined} />
              <StatBlock label="Zero-cost policy" value={data?.zeroCost?.freeOnly ? 'FREE ONLY' : 'UNRESTRICTED'}
                sub={`Paid models allowed: ${data?.zeroCost?.paidModelsAllowed ? 'yes' : 'no'} · Active: ${data?.zeroCost?.activeProvider || '-'}/${data?.zeroCost?.activeModel || '-'}`}
                tone={data?.zeroCost?.freeOnly ? 'success' : 'warning'} />
              <StatBlock label="Usage / deterministic" value={`${data?.zeroCost?.totalTokens ?? summary?.totalTokens ?? 0} tokens`}
                sub={`Est. cost: $${data?.zeroCost?.estimatedCostUsd ?? 0} · Deterministic fallback uses: ${data?.zeroCost?.deterministicFallbacks ?? 0}`} />
            </section>

            <Panel title="Provider Availability, Health & Per-Provider Metrics" icon={Activity}>
              {!data?.providers?.availability?.length ? <Empty text="No provider policy data." /> : (
                <div className="overflow-x-auto">
                  <DataTable columns={['Provider', 'Key', 'Free $0', 'Active model', 'Reqs', 'OK / Fail', '429 / TO', 'Fallbacks', 'Avg ms', 'Tokens', 'Est. cost', 'Circuit']}>
                    {data.providers.availability.map((p) => {
                      const m = data.providers?.metrics?.[p.provider];
                      const h = (data.providers?.health || []).find((x) => x.provider === p.provider);
                      return (
                        <TableRow key={p.provider}>
                          <TableCell>{p.label || p.provider}<div className="text-[10px] text-ink-muted">{p.reason || 'Ready'}</div></TableCell>
                          <TableCell>{p.configured ? 'configured' : 'missing'}</TableCell>
                          <TableCell>{p.freeVerified ? 'verified' : 'not $0'}</TableCell>
                          <TableCell className="font-mono text-[11px]">{p.activeModel}</TableCell>
                          <TableCell>{m?.total ?? 0}</TableCell>
                          <TableCell>{m?.successes ?? 0} / {m?.failures ?? 0}</TableCell>
                          <TableCell>{m?.rateLimits ?? 0} / {m?.timeouts ?? 0}</TableCell>
                          <TableCell>{m?.fallbackTriggers ?? 0}</TableCell>
                          <TableCell>{m?.avgLatencyMs ?? '-'}</TableCell>
                          <TableCell>{m?.totalTokens ?? 0}</TableCell>
                          <TableCell>${m?.totalCostUsd ?? 0}</TableCell>
                          <TableCell><Badge tone={h?.circuitOpen ? 'danger' : 'success'}>{h?.circuitOpen ? 'OPEN' : 'closed'}</Badge></TableCell>
                        </TableRow>
                      );
                    })}
                  </DataTable>
                </div>
              )}
            </Panel>

            {alerts.length > 0 && (
              <Alert tone="danger" title={`Regression alerts (vs measured baseline)${alerts.length ? ` · ${alerts.length}` : ''}`}>
                <ul className="list-disc pl-4 space-y-1">{alerts.map((a) => <li key={a}>{a}</li>)}</ul>
              </Alert>
            )}

            {/* Quality metrics */}
            <section className="grid gap-4 lg:grid-cols-2">
              <Panel title="Key AI Quality Metrics (latest eval)" icon={Gauge}>
                {priority.length === 0 ? <Empty text="No metric breakdown in latest eval report." /> : <MetricTable metrics={priority} />}
              </Panel>
              <Panel title="Latest Eval Report" icon={ShieldCheck}>
                {!latest ? <Empty text="No eval report found. Run npm run eval or npm run eval:regression." /> : (
                  <div className="space-y-3">
                    <p className="text-sm text-ink-secondary">
                      Suite: <b>{latest.suite}</b> · Dataset: {latest.datasetVersion || '-'} ({latest.datasetSize ?? '-'}) ·
                      Score: <b>{latest.summary?.score ?? '-'}%</b> · {latest.summary?.passed ? 'PASS' : 'FAIL'}
                      {latest.finishedAt ? ` · ${new Date(latest.finishedAt).toLocaleString()}` : ''}
                    </p>
                    <MetricTable metrics={latest.metrics || []} />
                    {(latest.summary?.criticalFailures?.length || 0) > 0 && <List title="Critical failures" items={latest.summary!.criticalFailures} tone="danger" />}
                    {(latest.summary?.warnings?.length || 0) > 0 && <List title="Warnings" items={latest.summary!.warnings} tone="warning" />}
                    {(latest.limitations?.length || 0) > 0 && <List title="Limitations" items={latest.limitations!} tone="warning" />}
                  </div>
                )}
              </Panel>
            </section>

            {/* Repeated-run stats / baseline */}
            <section className="grid gap-4 lg:grid-cols-2">
              <Panel title="Repeated-Run Statistics (mean / stddev / 95% CI)">
                {!stats || Object.keys(stats).length === 0 ? <Empty text="No repeated-run statistics. Run EVAL_REPEATS=5 npm run eval." /> : (
                  <div className="overflow-auto">
                    <DataTable columns={['Metric', 'Samples', 'Mean', 'Std dev', '95% CI']}>
                      {Object.entries(stats).map(([name, s]) => (
                        <TableRow key={name}>
                          <TableCell>{name}</TableCell><TableCell>{s.samples}</TableCell><TableCell>{s.mean}</TableCell>
                          <TableCell>{s.stdDev}</TableCell><TableCell>[{s.ci95?.[0]}, {s.ci95?.[1]}]</TableCell>
                        </TableRow>
                      ))}
                    </DataTable>
                  </div>
                )}
              </Panel>
              <Panel title="Measured Baseline / Regression Reference">
                {!baseline ? <Empty text="No baseline.json found." /> : (
                  <div className="space-y-3">
                    <p className="text-xs text-ink-secondary">Baseline suite: <b>{baseline.suite}</b> · Score {baseline.summary?.score ?? '-'}/100 · {baseline.summary?.passed ? 'PASS' : 'FAIL'}</p>
                    <MetricTable metrics={baseline.metrics || []} />
                    <p className="text-[11px] text-ink-muted">Alerts: {alerts.length === 0 ? 'none vs baseline' : `${alerts.length} regression(s)`}</p>
                  </div>
                )}
              </Panel>
            </section>

            {/* Model leaderboard & availability */}
            <Panel title="Model Availability & Quality Leaderboard (measured only)">
              {!data?.modelLeaderboard || data.modelLeaderboard.length === 0 ? <Empty text="No configured models." /> : (
                <div className="overflow-x-auto">
                  <DataTable columns={['Provider / Model', 'Pricing', 'Availability', 'Reqs', 'Success', 'Fallback', 'Avg ms', 'Tokens', 'Cost USD']}>
                    {data.modelLeaderboard.map((m) => (
                      <TableRow key={`${m.provider}/${m.model}`}>
                        <TableCell>{m.provider}/{m.model}</TableCell>
                        <TableCell>{m.pricingTier}</TableCell>
                        <TableCell>
                          <Badge tone={m.availability === 'observed' || m.availability === 'available' ? 'success' : 'warning'}>{m.availability}</Badge>
                          {m.probeError ? <span className="ml-1 text-[10px] text-ink-muted">{m.probeError}</span> : null}
                        </TableCell>
                        <TableCell>{m.measuredRequests}</TableCell>
                        <TableCell>{m.successRate === null ? '-' : `${m.successRate}%`}</TableCell>
                        <TableCell>{m.fallbackRate === null ? '-' : `${m.fallbackRate}%`}</TableCell>
                        <TableCell>{m.avgLatencyMs ?? '-'}</TableCell>
                        <TableCell>{m.totalTokens ?? '-'}</TableCell>
                        <TableCell>{m.totalCostUsd ?? '-'}</TableCell>
                      </TableRow>
                    ))}
                  </DataTable>
                </div>
              )}
              {data?.benchmark && (
                <p className="mt-3 text-[11px] text-ink-muted">
                  Last model benchmark: {new Date(data.benchmark.createdAt).toLocaleString()} · {data.benchmark.models.filter((m) => m.connected).length}/{data.benchmark.models.length} reachable · {data.benchmark.note}
                </p>
              )}
            </Panel>

            {/* Task & request observability */}
            <section className="grid gap-4 lg:grid-cols-2">
              <Panel title="Task Performance & Fallback Frequency (observed)">
                {!summary?.byTask || Object.keys(summary.byTask).length === 0 ? <Empty text="No task observations yet." /> : (
                  <div className="overflow-auto">
                    <DataTable columns={['Task', 'Reqs', 'Success', 'Fallback', 'Avg ms', 'Avg tokens']}>
                      {Object.entries(summary.byTask).map(([task, v]) => (
                        <TableRow key={task}>
                          <TableCell>{task}</TableCell><TableCell>{v.total}</TableCell><TableCell>{v.successRate}%</TableCell>
                          <TableCell>{v.fallbackRate}%</TableCell><TableCell>{v.avgLatencyMs}</TableCell><TableCell>{v.avgTokens}</TableCell>
                        </TableRow>
                      ))}
                    </DataTable>
                  </div>
                )}
              </Panel>
              <Panel title="Recent Requests (privacy-safe)">
                {!data?.observability?.recent?.length ? <Empty text="No logs yet." /> : (
                  <div className="overflow-auto max-h-96">
                    <DataTable columns={['Time', 'Task', 'Model', 'ms', 'OK', 'Fallback']}>
                      {data.observability.recent.map((l) => (
                        <TableRow key={l.id}>
                          <TableCell className="whitespace-nowrap">{new Date(l.startedAt).toLocaleString()}</TableCell>
                          <TableCell>{l.task}</TableCell><TableCell>{l.provider}/{l.model}</TableCell>
                          <TableCell>{l.latencyMs}</TableCell><TableCell>{l.success ? 'yes' : 'no'}</TableCell>
                          <TableCell>{l.fallbackUsed ? 'yes' : 'no'}</TableCell>
                        </TableRow>
                      ))}
                    </DataTable>
                  </div>
                )}
              </Panel>
            </section>

            {/* Evaluation history & routing config */}
            <section className="grid gap-4 lg:grid-cols-2">
              <Panel title="Evaluation History">
                {history.length === 0 ? <Empty text="No eval history yet." /> : (
                  <div className="overflow-auto max-h-80">
                    <DataTable columns={['Time', 'Suite', 'Score', 'Status', 'Mode']}>
                      {history.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="whitespace-nowrap">{new Date(r.finishedAt || r.startedAt || r.id).toLocaleString()}</TableCell>
                          <TableCell>{r.suite}</TableCell><TableCell>{r.summary?.score ?? '-'}</TableCell>
                          <TableCell><Badge tone={r.summary?.passed ? 'success' : 'danger'}>{r.summary?.passed ? 'PASS' : 'FAIL'}</Badge></TableCell>
                          <TableCell>{String(r.execution?.mode || r.execution?.executionMode || 'recorded')}</TableCell>
                        </TableRow>
                      ))}
                    </DataTable>
                  </div>
                )}
              </Panel>
              <Panel title="Model Routing Config (effective, policy-filtered)">
                <pre className="overflow-auto rounded-lg bg-surface-2 border border-border p-3 text-xs max-h-80 text-ink-secondary">{JSON.stringify(data?.routing || {}, null, 2)}</pre>
              </Panel>
            </section>

            <Panel title="Limitations / Honesty" icon={AlertTriangle}>
              <ul className="list-disc pl-5 text-sm text-ink-secondary space-y-1">
                {(latest?.limitations || ['Run evals to generate measured quality reports.']).map((l) => <li key={l}>{l}</li>)}
                {(data?.notes || []).map((n) => <li key={n}>{n}</li>)}
              </ul>
            </Panel>
          </>
        )}
      </div>
    </main>
  );
}

function StatBlock({ label, value, sub, tone = 'accent' }: { label: string; value: string | number; sub?: string; tone?: 'accent' | 'success' | 'danger' | 'warning' | 'neutral' }) {
  const toneColor = { accent: 'text-accent', success: 'text-success', danger: 'text-danger', warning: 'text-warning', neutral: 'text-ink' }[tone];
  return (
    <Card padded={false} className="p-4">
      <p className="text-xs font-semibold tracking-tight text-ink-muted">{label}</p>
      <p className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${toneColor}`}>{value}</p>
      {sub && <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{sub}</p>}
    </Card>
  );
}

function Panel({ title, icon: Icon, children }: { title: string; icon?: LucideIcon; children: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} icon={Icon} />
      <div className="mt-4">{children}</div>
    </Card>
  );
}

function Empty({ text }: { text: string }) { return <p className="text-sm text-ink-muted">{text}</p>; }

function DataTable({ columns, children }: { columns: string[]; children: ReactNode }) {
  return (
    <table className="w-full text-left text-xs">
      <thead><tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
        {columns.map((c) => <th key={c} className="py-2 pr-3 whitespace-nowrap">{c}</th>)}
      </tr></thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function TableRow({ children }: { children: ReactNode }) {
  return <tr className="border-b border-border last:border-0 hover:bg-surface-subtle">{children}</tr>;
}

function TableCell({ children, className }: { children: ReactNode; className?: string }) {
  return <td className={`py-2 pr-3 align-top ${className || ''}`}>{children}</td>;
}

function MetricTable({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="overflow-auto">
      <table className="w-full text-left text-xs">
        <thead><tr className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          <th className="py-2">Metric</th><th>Value</th><th>Target</th><th>Status</th><th>Details</th>
        </tr></thead>
        <tbody>
          {metrics.map((m) => (
            <tr key={m.name} className="border-b border-border last:border-0 hover:bg-surface-subtle">
              <td className="py-2 font-medium text-ink">{m.name}</td>
              <td>{m.value}{m.unit || ''}</td>
              <td>{m.threshold ?? '-'}{m.unit || ''}</td>
              <td>{m.passed === undefined ? '-' : <Badge tone={m.passed ? 'success' : 'danger'}>{m.passed ? 'PASS' : 'FAIL'}</Badge>}</td>
              <td className="text-ink-muted">{m.details || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone: 'danger' | 'warning' }) {
  return (
    <Alert tone={tone} title={title}>
      <ul className="list-disc pl-4 space-y-1">{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </Alert>
  );
}
