'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight, Award, BarChart2, BookOpen, Brain, CheckCircle2, Clock,
  FileText, Flame, GitBranch, PlusCircle, RefreshCw, Sparkles, Target, TrendingUp, Zap,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import ProjectCard from '@/components/ProjectCard';
import DifficultyBadge from '@/components/DifficultyBadge';
import {
  Alert, Badge, Button, Card, CardHeader, EmptyState, LinkButton,
  PageHeader, ProgressBar, SectionHeading, Skeleton, StatTile,
} from '@/components/ui';
import type { DashboardOverview } from '@/types';

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${ms}ms`;
  const secs = ms / 1000;
  return secs < 60 ? `${secs.toFixed(1)}s` : `${Math.floor(secs / 60)}m ${Math.round(secs % 60)}s`;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8" role="status" aria-label="Loading dashboard">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-80" />
        </div>
        <Skeleton className="h-10 w-48 rounded-lg" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
      </div>
      <Skeleton className="h-24 rounded-2xl" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
      </div>
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((i) => <Skeleton key={i} className="h-64 rounded-2xl" />)}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/dashboard', { cache: 'no-store', signal });
      if (!res.ok) {
        if (res.status === 401) { router.push('/login?next=/dashboard'); return; }
        throw new Error('Could not load your dashboard data.');
      }
      setData((await res.json()) as DashboardOverview);
      setError('');
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError('We couldn’t load your workspace. Your data is safe — try again.');
    } finally {
      setIsLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    fetch('/api/dashboard', { cache: 'no-store', signal: controller.signal })
      .then((res) => {
        if (!res.ok) {
          if (res.status === 401) { if (!cancelled) router.push('/login?next=/dashboard'); return null; }
          throw new Error('Could not load your dashboard data.');
        }
        return res.json() as Promise<DashboardOverview>;
      })
      .then((json) => { if (json && !cancelled) { setData(json); setError(''); } })
      .catch((err: unknown) => {
        if (!cancelled && (err as Error)?.name !== 'AbortError') {
          setError('We couldn’t load your workspace. Your data is safe — try again.');
        }
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [router]);

  const firstName = data?.user.full_name?.split(' ')[0] || 'Developer';
  const lp = data?.summary.level_progress;
  const cm = data?.summary.concept_mastery;
  const rec = data?.summary.recommended_next_challenge;
  const gh = data?.summary.github_status;
  const resume = data?.summary.resume_status;

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {isLoading ? (
          <DashboardSkeleton />
        ) : error ? (
          <Card className="max-w-xl mx-auto mt-16 text-center">
            <Alert tone="danger" title="Dashboard unavailable">{error}</Alert>
            <Button className="mt-5" onClick={() => { setIsLoading(true); setError(''); void loadData(); }}>
              <RefreshCw className="h-4 w-4" /> Try again
            </Button>
          </Card>
        ) : data ? (
          <div className="space-y-8">
            <PageHeader
              eyebrow="Your practice workspace"
              title={`Welcome back, ${firstName}.`}
              description="Every number below comes from your persisted practice data. Pick up where you left off."
              actions={
                <LinkButton href="/#upload" variant="outline">
                  <PlusCircle className="h-4 w-4" /> Upload Resume / Project
                </LinkButton>
              }
            />

            {/* Primary progress strip: XP, level, streak, accuracy */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile
                label="Total XP"
                value={(lp?.xp_total ?? 0).toLocaleString()}
                hint={`${data.summary.total_speed_bonus_xp} speed XP earned`}
                icon={Zap}
                tone="accent"
              />
              <StatTile
                label="Player Level"
                value={`Lv ${lp?.level ?? 1}`}
                hint={
                  <span className="block">
                    {lp?.xp_into_level ?? 0}/{lp?.xp_per_level ?? 400} XP to Lv {(lp?.level ?? 1) + 1}
                  </span>
                }
                icon={Award}
                tone="success"
              />
              <StatTile
                label="Correct Streak"
                value={`${data.metrics.gameplay?.correct_answer_streak ?? 0}`}
                hint={`Best ${data.metrics.gameplay?.best_correct_answer_streak ?? 0} · ${data.metrics.current_streak}-day practice streak`}
                icon={Flame}
                tone="warning"
              />
              <StatTile
                label="Overall Accuracy"
                value={`${data.metrics.overall_accuracy}%`}
                hint={`${data.metrics.total_questions_answered} questions attempted`}
                icon={TrendingUp}
                tone="info"
              />
            </div>

            {lp && (
              <Card padded={false} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-ink">Level {lp.level} progress</span>
                  <span className="text-ink-muted tabular-nums">
                    {lp.xp_into_level} / {lp.xp_per_level} XP · {lp.xp_to_next} XP to next level
                  </span>
                </div>
                <ProgressBar value={lp.xp_into_level} max={lp.xp_per_level} label="XP toward next level" className="mt-2.5" />
              </Card>
            )}

            {/* Recommended next challenge */}
            {rec ? (
              <Card className="border-indigo-200 bg-accent-soft/50">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge tone="accent" dot>Recommended next challenge</Badge>
                    </div>
                    <p className="mt-2 text-base font-semibold text-ink">{rec.concept}</p>
                    <p className="mt-0.5 text-xs text-ink-secondary">{rec.project_title} · {rec.reason}</p>
                  </div>
                  <LinkButton href={`/practice/${rec.project_id}?mode=${rec.mode}`} className="self-start sm:self-auto shrink-0">
                    Start challenge <ArrowRight className="h-4 w-4" />
                  </LinkButton>
                </div>
              </Card>
            ) : data.projects.length > 0 ? (
              <Card className="border-indigo-200 bg-accent-soft/40">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div>
                    <Badge tone="accent" dot>Recommended next challenge</Badge>
                    <p className="mt-2 text-sm font-semibold text-ink">Start an adaptive session on your first project</p>
                    <p className="mt-0.5 text-xs text-ink-muted">Your first attempts calibrate difficulty and concept mastery.</p>
                  </div>
                  <LinkButton href={`/practice/${data.projects[0].id}?mode=adaptive`} className="self-start sm:self-auto">
                    Start practicing <ArrowRight className="h-4 w-4" />
                  </LinkButton>
                </div>
              </Card>
            ) : null}

            {/* Practice overview */}
            <section className="space-y-3">
              <SectionHeading title="Practice overview" description="Accumulated from your completed attempts." />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatTile label="Questions Attempted" value={data.metrics.total_questions_answered} hint={`${data.metrics.sessions_completed ?? 0} completed sessions`} icon={CheckCircle2} tone="neutral" />
                <StatTile label="Average Response Time" value={formatDuration(data.summary.average_response_time_ms)} hint="Mean validated answer time" icon={Clock} tone="info" />
                <StatTile label="Concepts Mastered" value={`${cm?.mastered ?? 0} / ${cm?.total ?? 0}`} hint={`${cm?.proficient ?? 0} proficient · ${cm?.developing ?? 0} developing`} icon={Brain} tone="success" />
                <StatTile label="Difficulty Unlocked" value={`Level ${data.metrics.highest_difficulty_unlocked}`} hint="Highest project difficulty" icon={Target} tone="warning" />
              </div>
            </section>

            {/* Resume + GitHub source status */}
            <section className="space-y-3">
              <SectionHeading title="Your sources" description="Questions are grounded in what you uploaded and verified code evidence." />
              <div className="grid gap-4 md:grid-cols-2">
                <Card hover>
                  <CardHeader title="Uploaded Resumes" subtitle="Documents grounding your project questions" icon={FileText}
                    action={<Badge tone={resume?.count ? 'success' : 'neutral'}>{resume?.count ?? 0} uploaded</Badge>} />
                  {data.resumes.length > 0 ? (
                    <ul className="mt-4 space-y-2.5">
                      {data.resumes.slice(0, 4).map((r) => (
                        <li key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle px-3.5 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">{r.file_name}</p>
                            <p className="mt-0.5 text-xs text-ink-muted">
                              {r.analysis_status}{r.created_at ? ` · ${new Date(r.created_at).toLocaleDateString()}` : ''}
                            </p>
                          </div>
                          <Badge tone={r.analysis_status === 'completed' ? 'success' : 'neutral'}>
                            {r.analysis_status === 'completed' ? 'Ready' : r.analysis_status || 'Uploaded'}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState className="mt-4 py-6" icon={FileText} title="No resumes uploaded yet."
                      description="Upload your resume to ground questions in your real experience."
                      action={<LinkButton href="/#upload" size="sm">Upload resume</LinkButton>} />
                  )}
                </Card>
                <Card hover>
                  <CardHeader title="GitHub Intelligence" subtitle="Read-only repository evidence and cross-validation" icon={GitBranch}
                    action={<Badge tone={gh?.connected ? 'success' : gh?.configured ? 'warning' : 'neutral'}>
                      {gh?.connected ? (gh.username || 'Connected') : gh?.configured ? 'Not connected' : 'Not configured'}
                    </Badge>} />
                  {gh?.snapshot_count ? (
                    <div className="mt-4 rounded-xl border border-border bg-surface-subtle p-3.5">
                      <p className="truncate text-sm font-semibold text-ink">{gh.latest_repo}</p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {gh.snapshot_count} analyzed {gh.snapshot_count === 1 ? 'repository' : 'repositories'}
                        {gh.latest_analyzed_at && ` · ${new Date(gh.latest_analyzed_at).toLocaleDateString()}`}
                      </p>
                    </div>
                  ) : (
                    <EmptyState className="mt-4 py-6" icon={GitBranch} title="No repository analyzed yet"
                      description={gh?.configured
                        ? 'Connect GitHub and import a repository to cross-check your claims against code.'
                        : 'GitHub OAuth credentials are not configured in this environment.'}
                      action={<LinkButton href="/#upload" size="sm" variant="outline">Go to upload</LinkButton>} />
                  )}
                </Card>
              </div>
            </section>

            {/* Experience modules */}
            <section className="space-y-4">
              <SectionHeading
                title="Your experience"
                description="Choose a module to practice. Questions stay isolated per project."
                action={<span className="text-xs font-medium text-ink-muted">{data.projects.length} {data.projects.length === 1 ? 'module' : 'modules'}</span>}
              />
              {data.projects.length === 0 ? (
                <EmptyState icon={BookOpen} title="No projects analyzed yet"
                  description="Upload your resume to extract your projects and generate adaptive practice modules."
                  action={<LinkButton href="/#upload">Upload Resume Now <ArrowRight className="h-4 w-4" /></LinkButton>} />
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {data.projects.map((project) => <ProjectCard key={project.id} project={project} />)}
                </div>
              )}
            </section>

            {/* Topic analytics */}
            {(data.metrics.strongest_topics.length > 0 || data.metrics.weakest_topics.length > 0) && (
              <section className="space-y-3">
                <SectionHeading title="Topic mastery analytics" description="Accuracy by topic across all persisted attempts." icon={BarChart2} />
                <div className="grid gap-5 md:grid-cols-2">
                  {[
                    { title: 'Strongest topics', items: data.metrics.strongest_topics, tone: 'success' as const, note: 'Ready for harder defense' },
                    { title: 'Topics to improve', items: data.metrics.weakest_topics, tone: 'warning' as const, note: 'Adaptive remediation queued' },
                  ].map((group) => (
                    <Card key={group.title}>
                      <CardHeader title={group.title} subtitle={group.note} />
                      <div className="mt-5 space-y-3">
                        {group.items.length === 0 ? (
                          <p className="text-xs text-ink-muted">Not enough attempts yet.</p>
                        ) : group.items.map((item) => (
                          <div key={item.topic} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="truncate font-medium text-ink">{item.topic}</span>
                              <div className="flex items-center gap-2 shrink-0">
                                <DifficultyBadge level={item.level} showLabel={false} />
                                <span className="font-semibold tabular-nums text-ink">{item.accuracy}%</span>
                              </div>
                            </div>
                            <ProgressBar value={item.accuracy} tone={group.tone} label={`${item.topic} accuracy`} />
                          </div>
                        ))}
                      </div>
                    </Card>
                  ))}
                </div>
              </section>
            )}

            {/* Recent activity */}
            <section className="space-y-3">
              <SectionHeading title="Recent activity" description="Your latest sessions and answer history." />
              <div className="grid gap-5 lg:grid-cols-2">
                <Card padded={false}>
                  <div className="flex items-center justify-between border-b border-border px-5 py-4">
                    <h3 className="text-sm font-semibold text-ink">Recent sessions</h3>
                    <Link href="/history" className="text-xs font-semibold text-accent ui-transition hover:text-accent-hover">View all →</Link>
                  </div>
                  {data.sessions.length === 0 ? (
                    <EmptyState className="m-4 py-8" icon={Sparkles} title="No sessions yet" description="Complete a practice module to see session summaries here." />
                  ) : (
                    <ul className="divide-y divide-border">
                      {data.sessions.map((s) => (
                        <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">{s.project_title}</p>
                            <p className="mt-0.5 text-xs text-ink-muted">{s.mode.replaceAll('_', ' ')} · {new Date(s.started_at).toLocaleDateString()}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-sm font-semibold tabular-nums text-ink">{s.correct_answers}/{s.questions_attempted}</p>
                            <p className="text-[11px] text-ink-muted">avg {s.average_score}/100</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
                <Card padded={false}>
                  <div className="flex items-center justify-between border-b border-border px-5 py-4">
                    <h3 className="text-sm font-semibold text-ink">Recent attempts</h3>
                    <Link href="/mastery" className="text-xs font-semibold text-accent ui-transition hover:text-accent-hover">Mastery →</Link>
                  </div>
                  {data.recentAttempts.length === 0 ? (
                    <EmptyState className="m-4 py-8" icon={Target} title="No attempts recorded yet" description="Answer a question to start building your mastery profile." />
                  ) : (
                    <ul className="divide-y divide-border">
                      {data.recentAttempts.map((a) => (
                        <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">{a.topic}</p>
                            <p className="mt-0.5 text-xs text-ink-muted">Level {a.difficulty} · {a.project_title} · {new Date(a.answered_at).toLocaleDateString()}</p>
                          </div>
                          <Badge tone={a.is_correct ? 'success' : 'danger'}>{a.score}/100</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </section>
          </div>
        ) : null}
      </main>
    </div>
  );
}
