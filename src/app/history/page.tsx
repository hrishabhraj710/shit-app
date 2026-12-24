'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText, X, ChevronDown } from 'lucide-react';
import Navbar from '@/components/Navbar';
import DifficultyBadge from '@/components/DifficultyBadge';
import type { HistoryPage, MockInterviewReport, Project, SessionSummary } from '@/types';

async function fetchHistoryPage(nextCursor?: string | null, projectId?: string) {
  const params = new URLSearchParams({ limit: '20' });
  if (nextCursor) params.set('cursor', nextCursor);
  if (projectId) params.set('projectId', projectId);
  const res = await fetch(`/api/history?${params.toString()}`);
  if (!res.ok) throw new Error('Could not load history');
  return (await res.json()) as HistoryPage;
}

async function fetchHistoryData(projectId: string) {
  const [page, projRes] = await Promise.all([fetchHistoryPage(null, projectId), fetch('/api/projects')]);
  let list: Project[] = [];
  let allSessions: SessionSummary[] = [];
  if (projRes.ok) {
    const data = (await projRes.json()) as { projects?: Project[] };
    list = data.projects || [];
    for (const p of list) {
      const detail = await fetch(`/api/projects/${p.id}`);
      if (detail.ok) {
        const d = (await detail.json()) as { sessions?: SessionSummary[] };
        allSessions.push(...(d.sessions || []));
      }
    }
    allSessions = allSessions.sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime());
  }
  return { page, list, allSessions };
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

  async function applyHistoryData(projectId: string) {
    try {
      const { page, list, allSessions } = await fetchHistoryData(projectId);
      setAttempts(page.items);
      setCursor(page.next_cursor);
      setTotal(page.total);
      setProjects(list);
      setSessions(allSessions);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load history');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    async function initialLoad() {
      try {
        const { page, list, allSessions } = await fetchHistoryData('');
        setAttempts(page.items);
        setCursor(page.next_cursor);
        setTotal(page.total);
        setProjects(list);
        setSessions(allSessions);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Could not load history');
      } finally {
        setLoading(false);
      }
    }
    void initialLoad();
  }, []);

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await fetchHistoryPage(cursor, selectedProject);
      setAttempts((prev) => [...prev, ...page.items]);
      setCursor(page.next_cursor);
      setTotal(page.total);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not load more history');
    } finally {
      setLoadingMore(false);
    }
  }

  async function openReport(session: SessionSummary) {
    const res = await fetch(`/api/sessions/${session.id}/report`);
    if (!res.ok) return;
    const data = (await res.json()) as { session?: SessionSummary; report?: MockInterviewReport | null };
    if (data.report) setActiveReport({ title: `${session.project_title} · ${session.mode.replaceAll('_', ' ')}`, report: data.report });
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col text-neutral-900">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-neutral-900 mb-6">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Dashboard
        </Link>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Interview History</h1>
        <p className="mt-1 text-sm text-neutral-600">All previous attempts, sessions and mock interview reports from your persisted workspace.</p>

        {error && <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}

        <section className="mt-8 rounded-2xl border border-neutral-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-700">Practice Sessions ({sessions.length})</h2>
            {activeReport && (
              <button onClick={() => setActiveReport(null)} className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-600 hover:text-neutral-900">
                <X className="h-3.5 w-3.5" /> Close report
              </button>
            )}
          </div>
          {activeReport && (
            <div className="mb-5 rounded-xl border border-violet-200 bg-violet-50/50 p-4 text-sm">
              <p className="font-bold">{activeReport.title}</p>
              <p className="mt-1">Readiness: <b>{activeReport.report.readiness.replaceAll('_', ' ')}</b> · Score {activeReport.report.overall_score}/100</p>
              <p className="mt-1 text-neutral-700">{activeReport.report.summary}</p>
              {activeReport.report.strengths?.length > 0 && <p className="mt-2 text-xs">Strengths: {activeReport.report.strengths.join('; ')}</p>}
              {activeReport.report.gaps?.length > 0 && <p className="mt-1 text-xs">Gaps: {activeReport.report.gaps.join('; ')}</p>}
              {activeReport.report.action_plan?.length > 0 && <p className="mt-1 text-xs">Action plan: {activeReport.report.action_plan.join('; ')}</p>}
            </div>
          )}
          {sessions.length === 0 ? <p className="text-sm text-neutral-500">No sessions yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead><tr className="border-b text-neutral-500"><th className="py-2">Started</th><th>Project</th><th>Mode</th><th>Status</th><th>Correct</th><th>Avg score</th><th>Report</th></tr></thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.id} className="border-b border-neutral-100">
                      <td className="py-2.5 whitespace-nowrap">{new Date(s.started_at).toLocaleDateString()}</td>
                      <td className="font-medium">{s.project_title}</td>
                      <td>{s.mode.replaceAll('_', ' ')}</td>
                      <td>{s.status}</td>
                      <td>{s.correct_answers}/{s.questions_attempted}</td>
                      <td>{s.average_score}/100</td>
                      <td>{s.report || s.status === 'completed' ? <button onClick={() => void openReport(s)} className="inline-flex items-center gap-1 text-violet-700 hover:underline font-semibold"><FileText className="h-3.5 w-3.5" /> View</button> : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="mt-6 rounded-2xl border border-neutral-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-700">Answer Attempts ({total})</h2>
            <div className="flex items-center gap-2">
              <label htmlFor="history-project" className="text-xs text-neutral-600">Project:</label>
              <div className="relative">
                <select id="history-project" value={selectedProject} onChange={(e) => { const v = e.target.value; setSelectedProject(v); setLoading(true); setError(''); void applyHistoryData(v); }}
                  className="appearance-none rounded-lg border border-neutral-200 bg-white py-1.5 pl-3 pr-8 text-xs font-medium">
                  <option value="">All projects</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 top-2 h-3.5 w-3.5 text-neutral-500" />
              </div>
            </div>
          </div>

          {loading ? <div className="h-40 animate-pulse rounded-xl bg-neutral-100" /> : attempts.length === 0 ? (
            <p className="text-sm text-neutral-500">No attempts recorded yet. <Link href="/dashboard" className="text-violet-700 underline">Start practicing</Link>.</p>
          ) : (
            <>
              <div className="space-y-2">
                {attempts.map((a) => (
                  <div key={a.id} className="rounded-xl border border-neutral-200 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2"><DifficultyBadge level={a.difficulty} showLabel={false} /><span className="font-semibold">{a.topic}</span><span className="text-neutral-500">· {a.project_title}</span></div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 font-bold ${a.is_correct ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{a.score}/100 · {a.verdict}</span>
                        <span className="text-neutral-500">{new Date(a.answered_at).toLocaleString()}</span>
                      </div>
                    </div>
                    <p className="mt-1.5 text-neutral-700">{a.question_preview || `${a.question_type} question`}</p>
                    <p className="mt-1 text-[11px] text-neutral-500">{(a.mode || 'adaptive').replaceAll('_', ' ')} · {a.question_type.replaceAll('_', ' ')} · {Math.round(a.time_spent_ms / 1000)}s{confidenceText(a.confidence)}</p>
                  </div>
                ))}
              </div>
              {cursor && (
                <div className="mt-4 text-center">
                  <button onClick={() => void loadMore()} disabled={loadingMore} className="rounded-xl border border-neutral-200 px-4 py-2 text-xs font-semibold hover:bg-neutral-50 disabled:opacity-60">
                    {loadingMore ? 'Loading…' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function confidenceText(c?: string | null) { return c ? ` · confidence: ${c}` : ''; }
