'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, FileText, RefreshCw, X } from 'lucide-react';
import Navbar from '@/components/Navbar';
import DifficultyBadge from '@/components/DifficultyBadge';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Modal, PageHeader, Skeleton } from '@/components/ui';
import type { HistoryPage, MockInterviewReport, Project, SessionSummary } from '@/types';

async function fetchHistoryPage(nextCursor?: string | null, projectId?: string) {
  const params = new URLSearchParams({ limit: '20' });
  if (nextCursor) params.set('cursor', nextCursor);
  if (projectId) params.set('projectId', projectId);
  const res = await fetch(`/api/history?${params.toString()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load history');
  return (await res.json()) as HistoryPage;
}

export default function HistoryPage() {
  const [attempts, setAttempts] = useState<HistoryPage['items']>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [activeReport, setActiveReport] = useState<{ title: string; report: MockInterviewReport } | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');

  const load = useCallback(async (projectId: string, signal?: AbortSignal) => {
    try {
      // Single combined projects+sessions read plus the first page of attempts.
      const [pageRes, projRes] = await Promise.all([
        fetch(`/api/history?limit=20${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}`, { cache: 'no-store', signal }),
        fetch('/api/projects?includeSessions=1', { cache: 'no-store', signal }),
      ]);
      if (!pageRes.ok || !projRes.ok) throw new Error('Could not load history');
      const [page, projectsData] = await Promise.all([
        pageRes.json() as Promise<HistoryPage>,
        projRes.json() as Promise<{ projects?: Project[]; sessions?: SessionSummary[] }>,
      ]);
      if (signal?.aborted) return;
      setAttempts(page.items);
      setCursor(page.next_cursor);
      setTotal(page.total);
      setProjects(projectsData.projects || []);
      setSessions(projectsData.sessions || []);
      setError('');
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not load history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    Promise.all([
      fetch('/api/history?limit=20', { cache: 'no-store', signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error('Could not load history');
        return r.json() as Promise<HistoryPage>;
      }),
      fetch('/api/projects?includeSessions=1', { cache: 'no-store', signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error('Could not load projects');
        return r.json() as Promise<{ projects?: Project[]; sessions?: SessionSummary[] }>;
      }),
    ])
      .then(([page, projectsData]) => {
        if (cancelled) return;
        setAttempts(page.items);
        setCursor(page.next_cursor);
        setTotal(page.total);
        setProjects(projectsData.projects || []);
        setSessions(projectsData.sessions || []);
        setError('');
      })
      .catch((err: unknown) => {
        if (!cancelled && (err as Error)?.name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'Could not load history');
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; controller.abort(); };
  }, []);

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchHistoryPage(cursor, selectedProject);
      setAttempts((prev) => [...prev, ...page.items]);
      setCursor(page.next_cursor);
      setTotal(page.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more history');
    } finally {
      setLoadingMore(false);
    }
  }

  async function openReport(session: SessionSummary) {
    setReportLoading(true);
    setReportError('');
    try {
      const res = await fetch(`/api/sessions/${session.id}/report`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { report?: MockInterviewReport | null; error?: string };
      if (!res.ok) throw new Error(data.error || `Failed to load report (${res.status})`);
      if (data.report) {
        setActiveReport({ title: `${session.project_title} · ${session.mode.replaceAll('_', ' ')}`, report: data.report });
      } else {
        setReportError('No report is available for this session yet. Complete the session and try again.');
      }
    } catch (err: unknown) {
      setReportError(err instanceof Error ? err.message : 'Failed to load session report');
    } finally {
      setReportLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
        <PageHeader
          backHref="/dashboard"
          title="Interview History"
          description="All previous attempts, sessions and mock interview reports from your persisted workspace."
        />

        {error && (
          <Alert tone="danger" title="History unavailable" action={<Button size="sm" variant="outline" onClick={() => void load(selectedProject)}><RefreshCw className="h-3.5 w-3.5" /> Try again</Button>}>
            {error}
          </Alert>
        )}
        {reportError && (
          <Alert tone="danger" title="Report unavailable">{reportError}</Alert>
        )}

        {loading ? (
          <div className="space-y-6" role="status" aria-label="Loading history">
            <Skeleton className="h-56 rounded-2xl" />
            <Skeleton className="h-64 rounded-2xl" />
          </div>
        ) : (
          <>
            <Card padded={false}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
                <h2 className="text-sm font-semibold text-ink">Practice Sessions ({sessions.length})</h2>
                {reportLoading && <span className="text-xs text-ink-muted">Loading report…</span>}
              </div>
              <div className="p-5">
                {sessions.length === 0 ? (
                  <EmptyState icon={FileText} title="No sessions yet" description="Complete a practice module to see session summaries here." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-border text-ink-muted">
                          <th className="py-2 pr-3 font-semibold">Started</th>
                          <th className="py-2 pr-3 font-semibold">Project</th>
                          <th className="py-2 pr-3 font-semibold">Mode</th>
                          <th className="py-2 pr-3 font-semibold">Status</th>
                          <th className="py-2 pr-3 font-semibold">Correct</th>
                          <th className="py-2 pr-3 font-semibold">Avg score</th>
                          <th className="py-2 font-semibold">Report</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {sessions.map((s) => (
                          <tr key={s.id} className="hover:bg-surface-subtle">
                            <td className="py-2.5 pr-3 whitespace-nowrap text-ink-secondary">{new Date(s.started_at).toLocaleDateString()}</td>
                            <td className="py-2.5 pr-3 font-medium text-ink">{s.project_title}</td>
                            <td className="py-2.5 pr-3 text-ink-secondary">{s.mode.replaceAll('_', ' ')}</td>
                            <td className="py-2.5 pr-3"><Badge tone={s.status === 'completed' ? 'success' : 'neutral'}>{s.status}</Badge></td>
                            <td className="py-2.5 pr-3 tabular-nums text-ink">{s.correct_answers}/{s.questions_attempted}</td>
                            <td className="py-2.5 pr-3 tabular-nums text-ink">{s.average_score}/100</td>
                            <td className="py-2.5">
                              {s.report || s.status === 'completed' ? (
                                <button type="button" onClick={() => void openReport(s)} className="inline-flex items-center gap-1 font-semibold text-accent ui-transition hover:text-accent-hover">
                                  <FileText className="h-3.5 w-3.5" /> View
                                </button>
                              ) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </Card>

            <Card padded={false}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
                <h2 className="text-sm font-semibold text-ink">Answer Attempts ({total})</h2>
                <div className="flex items-center gap-2">
                  <label htmlFor="history-project" className="text-xs font-medium text-ink-muted">Project:</label>
                  <div className="relative">
                    <select
                      id="history-project"
                      value={selectedProject}
                      onChange={(e) => { const v = e.target.value; setSelectedProject(v); setLoading(true); setError(''); void load(v); }}
                      className="appearance-none rounded-lg border border-border-bright bg-surface-1 py-1.5 pl-3 pr-8 text-xs font-medium text-ink ui-transition hover:border-ink-muted focus:border-accent focus:outline-none"
                    >
                      <option value="">All projects</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5 text-ink-muted" />
                  </div>
                </div>
              </div>
              <div className="p-5">
                {attempts.length === 0 ? (
                  <EmptyState
                    title="No attempts recorded yet"
                    description="Answer a few questions to start building your history."
                    action={<Link href="/dashboard" className="text-xs font-semibold text-accent ui-transition hover:text-accent-hover">Start practicing →</Link>}
                  />
                ) : (
                  <>
                    <div className="space-y-2">
                      {attempts.map((a) => (
                        <div key={a.id} className="rounded-xl border border-border bg-surface-1 p-3.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <DifficultyBadge level={a.difficulty} showLabel={false} />
                              <span className="font-semibold text-ink">{a.topic}</span>
                              <span className="text-ink-muted">· {a.project_title}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge tone={a.is_correct ? 'success' : 'danger'}>{a.score}/100 · {a.verdict}</Badge>
                              <span className="text-ink-muted">{new Date(a.answered_at).toLocaleString()}</span>
                            </div>
                          </div>
                          <p className="mt-1.5 text-ink-secondary">{a.question_preview || `${a.question_type} question`}</p>
                          <p className="mt-1 text-[11px] text-ink-muted">
                            {(a.mode || 'adaptive').replaceAll('_', ' ')} · {a.question_type.replaceAll('_', ' ')} · {Math.round(a.time_spent_ms / 1000)}s{confidenceText(a.confidence)}
                          </p>
                        </div>
                      ))}
                    </div>
                    {cursor && (
                      <div className="mt-4 text-center">
                        <Button variant="outline" size="sm" loading={loadingMore} onClick={() => void loadMore()}>Load more</Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </Card>
          </>
        )}
      </main>

      <Modal
        open={Boolean(activeReport)}
        onClose={() => setActiveReport(null)}
        title={activeReport?.title || 'Session report'}
        description={activeReport ? `${activeReport.report.report_kind === 'project_technical' || /project technical/.test(activeReport.title) ? 'Project Mastery & Technical Report' : 'Session report'} · Readiness: ${activeReport.report.readiness.replaceAll('_', ' ')} · Score ${activeReport.report.overall_score}/100` : undefined}
        footer={<Button variant="outline" onClick={() => setActiveReport(null)}><X className="h-4 w-4" /> Close</Button>}
      >
        {activeReport && (
          <div className="space-y-3 text-sm text-ink-secondary">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent">{activeReport.report.report_kind === 'project_technical' || /project technical/.test(activeReport.title) ? 'Project Mastery & Technical Report' : 'Mock interview report'}</Badge>
              {typeof activeReport.report.accuracy === 'number' && <Badge tone="neutral">Accuracy {activeReport.report.accuracy}%</Badge>}
              {typeof activeReport.report.difficulty_achieved === 'number' && activeReport.report.difficulty_achieved > 0 && <Badge tone="neutral">Max difficulty L{activeReport.report.difficulty_achieved}</Badge>}
              {activeReport.report.average_response_time_ms ? <Badge tone="neutral">{Math.round(activeReport.report.average_response_time_ms / 1000)}s avg</Badge> : null}
              {typeof activeReport.report.xp_earned === 'number' && <Badge tone="success">+{activeReport.report.xp_earned} XP</Badge>}
            </div>
            <p>{activeReport.report.summary}</p>
            {activeReport.report.dimensions && (
              <div>
                <p className="mb-1.5 text-xs font-semibold text-ink">Required dimension scores</p>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  {Object.entries(activeReport.report.dimensions).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between rounded-lg bg-surface-subtle px-2.5 py-1.5">
                      <span>{k.replaceAll('_', ' ')}</span><b className="text-ink">{v}</b>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {activeReport.report.concept_mastery_changes?.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-semibold text-ink">Concept mastery</p>
                <div className="flex flex-wrap gap-1.5">
                  {activeReport.report.concept_mastery_changes.map((c, i) => (
                    <Badge key={i} tone={c.after === 'mastered' ? 'success' : c.after === 'proficient' ? 'accent' : 'neutral'}>{c.concept}: {c.before && `${c.before} → `}{c.after} ({c.score})</Badge>
                  ))}
                </div>
              </div>
            )}
            {!!activeReport.report.concepts_mastered?.length && <p>Mastered: {activeReport.report.concepts_mastered.join(', ')}</p>}
            {!!activeReport.report.concepts_improved?.length && <p>Improved: {activeReport.report.concepts_improved.join(', ')}</p>}
            {activeReport.report.recommended_next_challenges?.length > 0 && (
              <CardHeader title="Recommended next challenges" subtitle={activeReport.report.recommended_next_challenges.join('; ')} />
            )}
            {activeReport.report.strengths?.length > 0 && (
              <CardHeader title="Strengths" subtitle={activeReport.report.strengths.join('; ')} />
            )}
            {activeReport.report.gaps?.length > 0 && (
              <CardHeader title="Gaps" subtitle={activeReport.report.gaps.join('; ')} />
            )}
            {activeReport.report.action_plan?.length > 0 && (
              <CardHeader title="Action plan" subtitle={activeReport.report.action_plan.join('; ')} />
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function confidenceText(c?: string | null) { return c ? ` · confidence: ${c}` : ''; }
