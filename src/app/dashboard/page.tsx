'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  TrendingUp,
  Flame,
  Award,
  BookOpen,
  ArrowRight,
  PlusCircle,
  AlertCircle,
  Sparkles,
  BarChart2,
  Brain,
  ShieldAlert,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import MetricCard from '@/components/MetricCard';
import ProjectCard from '@/components/ProjectCard';
import DifficultyBadge from '@/components/DifficultyBadge';
import { Project, DashboardMetrics, MasteryProfile, HistoryPage, Resume, SessionSummary } from '@/types';

export default function DashboardPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [mastery, setMastery] = useState<MasteryProfile | null>(null);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [recentAttempts, setRecentAttempts] = useState<HistoryPage['items']>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [userName, setUserName] = useState<string>('Developer');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    async function loadData() {
      try {
        const [userRes, projRes, metricsRes, masteryRes, resumeRes, historyRes] = await Promise.all([
          fetch('/api/auth/me'),
          fetch('/api/projects'),
          fetch('/api/analytics'),
          fetch('/api/mastery'),
          fetch('/api/resumes'),
          fetch('/api/history?limit=6'),
        ]);

        if (userRes.ok) {
          const userData = (await userRes.json()) as { user?: { full_name?: string } };
          if (userData?.user?.full_name) {
            setUserName(userData.user.full_name.split(' ')[0]);
          }
        }

        let loadedProjects: Project[] = [];
        if (projRes.ok) {
          const pData = (await projRes.json()) as { projects?: Project[] };
          loadedProjects = pData.projects || [];
          setProjects(loadedProjects);
        }

        if (metricsRes.ok) {
          const mData = (await metricsRes.json()) as DashboardMetrics;
          setMetrics(mData);
        }
        if (masteryRes.ok) {
          const data = (await masteryRes.json()) as { profile?: MasteryProfile };
          setMastery(data.profile || null);
        }
        if (resumeRes.ok) {
          const data = (await resumeRes.json()) as { resumes?: Resume[] };
          setResumes(data.resumes || []);
        }
        if (historyRes.ok) {
          const data = (await historyRes.json()) as HistoryPage;
          setRecentAttempts(data.items || []);
        }
        const sRes = await fetch('/api/sessions?limit=6');
        if (sRes.ok) {
          const sd = (await sRes.json()) as { sessions?: SessionSummary[] };
          setSessions(sd.sessions || []);
        }
      } catch (err: unknown) {
        console.error('Error fetching dashboard data:', err);
      } finally {
        setIsLoading(false);
      }
    }

    loadData();
  }, []);

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col text-neutral-900">
      <Navbar />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {/* WELCOME SECTION */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-8 border-b border-neutral-200/80">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-semibold text-violet-700 border border-violet-100 mb-2">
              <Sparkles className="h-3 w-3 text-violet-600" />
              <span>Personalized Learning Engine</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-neutral-950">
              Welcome back, {userName}.
            </h1>
            <p className="mt-1 text-sm text-neutral-600">
              Ready to get better at explaining what you&apos;ve built?
            </p>
          </div>

          <Link
            href="/#upload"
            className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-xs font-semibold text-neutral-800 shadow-2xs hover:bg-neutral-50 transition-colors self-start md:self-auto"
          >
            <PlusCircle className="h-4 w-4 text-violet-600" />
            <span>Upload New Resume / Project</span>
          </Link>
        </div>

        {/* RECOMMENDED NEXT PRACTICE (from persisted mastery/revision plan) */}
        {mastery && mastery.revision_plan.length > 0 && (
          <div className="mt-6 rounded-2xl border border-violet-200 bg-violet-50/60 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-violet-700">Recommended next practice</p>
              <p className="mt-1 text-sm font-semibold text-neutral-900">{mastery.revision_plan[0].concept} · {mastery.revision_plan[0].project_title}</p>
              <p className="text-xs text-neutral-600">{mastery.revision_plan[0].reason}</p>
            </div>
            <Link href={`/practice/${mastery.revision_plan[0].project_id}?mode=weakness_hunter`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 self-start sm:self-auto">
              <span>Practice weak topic</span><ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {/* SH!T 2.0 gameplay summary */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-neutral-200/80 bg-white/80 p-4 shadow-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Player Level</p>
            <p className="mt-1 text-2xl font-black text-neutral-950">Lv {metrics?.gameplay?.level ?? 1}</p>
            <p className="text-[11px] text-neutral-500">{(metrics?.gameplay?.xp_total ?? 0) % 100}/100 XP to next</p>
          </div>
          <div className="rounded-2xl border border-neutral-200/80 bg-white/80 p-4 shadow-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Total XP</p>
            <p className="mt-1 text-2xl font-black text-neutral-950">{metrics?.gameplay?.xp_total ?? 0}</p>
            <p className="text-[11px] text-neutral-500">Correct and recovery answers earn XP</p>
          </div>
          <div className="rounded-2xl border border-neutral-200/80 bg-white/80 p-4 shadow-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Correct Streak</p>
            <p className="mt-1 text-2xl font-black text-neutral-950">{metrics?.gameplay?.correct_answer_streak ?? 0} <span className="text-sm font-semibold text-neutral-500">best {metrics?.gameplay?.best_correct_answer_streak ?? 0}</span></p>
            <p className="text-[11px] text-neutral-500">Consecutive correct answers</p>
          </div>
          <div className="rounded-2xl border border-neutral-200/80 bg-white/80 p-4 shadow-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">Concepts Mastered</p>
            <p className="mt-1 text-2xl font-black text-neutral-950">{Object.values(metrics?.gameplay?.concepts ?? {}).filter((c) => c.state === 'mastered').length}</p>
            <p className="text-[11px] text-neutral-500">Repeated evidence, not lucky guesses</p>
          </div>
        </div>

        {/* PERFORMANCE DASHBOARD: 4 METRICS CARDS */}
        <div className="mt-8">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-4">
            Practice Overview
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              title="SH!Ts Done"
              value={metrics?.total_questions_answered ?? 0}
              subtitle="Total questions answered"
              icon={CheckCircle2}
              gradient="violet"
            />
            <MetricCard
              title="Levels Unlocked"
              value={`Level ${metrics?.highest_difficulty_unlocked ?? 1}`}
              subtitle="Highest difficulty achieved"
              icon={Award}
              gradient="blue"
            />
            <MetricCard
              title="Current Streak"
              value={`${metrics?.current_streak ?? 0} ${metrics?.current_streak === 1 ? 'day' : 'days'}`}
              subtitle="Consecutive practice days"
              icon={Flame}
              gradient="lavender"
            />
            <MetricCard
              title="Accuracy Rate"
              value={`${metrics?.overall_accuracy ?? 0}%`}
              subtitle="Correct answer ratio"
              icon={TrendingUp}
              gradient="cyan"
            />
          </div>
        </div>

        {/* PROJECT SECTION */}
        <div className="mt-12">
          <div className="flex items-baseline justify-between mb-6">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">
                Your Experience
              </h2>
              <p className="mt-0.5 text-xs text-neutral-600">
                Choose what you want to practice today. Questions are isolated per project.
              </p>
            </div>
            <span className="text-xs font-semibold text-neutral-600">
              {projects.length} {projects.length === 1 ? 'Module' : 'Modules'} Available
            </span>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-64 rounded-2xl border border-neutral-200/60 bg-white/50 animate-pulse p-6"
                />
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-3xl border border-neutral-200/80 bg-white p-10 text-center shadow-xs">
              <BookOpen className="mx-auto h-10 w-10 text-neutral-300 mb-3" />
              <h3 className="text-base font-bold text-neutral-900">No projects analyzed yet</h3>
              <p className="text-xs text-neutral-600 mt-1 max-w-sm mx-auto">
                Upload your resume to extract your projects and generate adaptive 10-question practice modules.
              </p>
              <Link
                href="/#upload"
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-violet-600 transition-colors"
              >
                <span>Upload Resume Now</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </div>
          )}
        </div>

        {/* PROJECT ANALYTICS SECTION */}
        {metrics && (metrics.strongest_topics.length > 0 || metrics.weakest_topics.length > 0) && (
          <div className="mt-14 pt-8 border-t border-neutral-200/80">
            <div className="flex items-center gap-2 mb-6">
              <BarChart2 className="h-5 w-5 text-neutral-700" />
              <h2 className="text-lg font-bold tracking-tight text-neutral-900">
                Topic Mastery Analytics
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Strongest Topics */}
              <div className="rounded-2xl border border-neutral-200/80 bg-white/80 p-6 shadow-xs backdrop-blur-md">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                    <Brain className="h-4 w-4 text-emerald-600" />
                    Strongest Topics
                  </span>
                  <span className="text-[11px] text-neutral-600">Ready for advanced defense</span>
                </div>

                <div className="space-y-3">
                  {metrics.strongest_topics.map((item, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-neutral-800">{item.topic}</span>
                        <div className="flex items-center gap-2">
                          <DifficultyBadge level={item.level} showLabel={false} />
                          <span className="font-bold text-neutral-900">{item.accuracy}%</span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-neutral-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${item.accuracy}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Topics Requiring Improvement */}
              <div className="rounded-2xl border border-neutral-200/80 bg-white/80 p-6 shadow-xs backdrop-blur-md">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
                    <ShieldAlert className="h-4 w-4 text-amber-600" />
                    Topics Requiring Improvement
                  </span>
                  <span className="text-[11px] text-neutral-600">Adaptive remediation queued</span>
                </div>

                <div className="space-y-3">
                  {metrics.weakest_topics.map((item, idx) => (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-neutral-800">{item.topic}</span>
                        <div className="flex items-center gap-2">
                          <DifficultyBadge level={item.level} showLabel={false} />
                          <span className="font-bold text-neutral-900">{item.accuracy}%</span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-neutral-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-amber-500"
                          style={{ width: `${item.accuracy}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* PERSISTED RESUMES, SESSIONS & LEARNING PROGRESS */}
        <div className="mt-14 pt-8 border-t border-neutral-200/80 grid gap-6 lg:grid-cols-3">
          <section className="rounded-2xl border border-neutral-200/80 bg-white p-5">
            <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-700 mb-3">Uploaded Resumes ({resumes.length})</h2>
            {resumes.length === 0 ? <p className="text-xs text-neutral-500">No resumes uploaded yet.</p> : (
              <ul className="space-y-2">
                {resumes.slice(0, 5).map((r) => (
                  <li key={r.id} className="rounded-xl border border-neutral-100 bg-neutral-50/70 p-3 text-xs">
                    <p className="font-semibold text-neutral-900 truncate">{r.file_name}</p>
                    <p className="text-[11px] text-neutral-600 mt-0.5">{r.analysis_status} · {new Date(r.created_at).toLocaleDateString()}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-neutral-200/80 bg-white p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-700">Recent Sessions</h2>
              <Link href="/history" className="text-xs font-semibold text-violet-700 hover:underline">All history →</Link>
            </div>
            {sessions.length === 0 ? <p className="text-xs text-neutral-500">No practice sessions yet.</p> : (
              <ul className="space-y-2">
                {sessions.map((s) => (
                  <li key={s.id} className="rounded-xl border border-neutral-100 bg-neutral-50/70 p-3 text-xs">
                    <p className="font-semibold text-neutral-900 truncate">{s.project_title}</p>
                    <p className="text-[11px] text-neutral-600 mt-0.5">{s.mode.replaceAll('_', ' ')} · {s.correct_answers}/{s.questions_attempted} correct · {s.average_score}/100</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-neutral-200/80 bg-white p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-700">Recent Attempts</h2>
              <Link href="/mastery" className="text-xs font-semibold text-violet-700 hover:underline">Mastery →</Link>
            </div>
            {recentAttempts.length === 0 ? <p className="text-xs text-neutral-500">No attempts recorded yet.</p> : (
              <ul className="space-y-2">
                {recentAttempts.map((a) => (
                  <li key={a.id} className="rounded-xl border border-neutral-100 bg-neutral-50/70 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-neutral-900 truncate">{a.topic}</span>
                      <span className={a.is_correct ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>{a.score}/100</span>
                    </div>
                    <p className="text-[11px] text-neutral-600 mt-0.5">L{a.difficulty} · {a.project_title} · {new Date(a.answered_at).toLocaleDateString()}</p>
                  </li>
                ))}
              </ul>
            )}
            {mastery && mastery.improvement.points.length > 1 && (
              <p className="mt-3 text-[11px] text-neutral-600">
                Learning trend: <b>{mastery.improvement.direction}</b> (score Δ {mastery.improvement.delta_score >= 0 ? '+' : ''}{mastery.improvement.delta_score} over last {mastery.improvement.window} attempts)
              </p>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
