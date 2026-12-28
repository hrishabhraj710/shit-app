'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Clock, Minus, RefreshCw, Target, TrendingDown, TrendingUp } from 'lucide-react';
import Navbar from '@/components/Navbar';
import DifficultyBadge from '@/components/DifficultyBadge';
import { Alert, Badge, Card, CardHeader, EmptyState, PageHeader, ProgressBar, Skeleton, StatTile } from '@/components/ui';
import type { MasteryProfile } from '@/types';

const LEVEL_NAMES: Record<number, string> = {
  1: 'Foundation', 2: 'Application', 3: 'Analytical', 4: 'Challenger', 5: 'Expert',
};
const STATE_TONES: Record<string, 'neutral' | 'warning' | 'info' | 'success' | 'accent'> = {
  unseen: 'neutral', learning: 'warning', developing: 'info', proficient: 'success', mastered: 'accent',
};

export default function MasteryPage() {
  const [profile, setProfile] = useState<MasteryProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch('/api/mastery', { cache: 'no-store', signal });
      if (!res.ok) throw new Error('Could not load mastery profile');
      const data = (await res.json()) as { profile: MasteryProfile };
      setProfile(data.profile);
      setError('');
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Could not load mastery profile');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    fetch('/api/mastery', { cache: 'no-store', signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error('Could not load mastery profile');
        return res.json() as Promise<{ profile: MasteryProfile }>;
      })
      .then((data) => { if (!cancelled) { setProfile(data.profile); setError(''); } })
      .catch((err: unknown) => {
        if (!cancelled && (err as Error)?.name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'Could not load mastery profile');
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; controller.abort(); };
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <PageHeader
          backHref="/dashboard"
          title="Mastery & Weaknesses"
          description="Computed only from your persisted practice attempts and topic mastery records."
        />

        {error && (
          <Card className="mt-8 max-w-xl mx-auto text-center">
            <Alert tone="danger" title="Could not load mastery" action={<ButtonRetry onClick={() => { setLoading(true); setError(''); void load(); }} />}>{error}</Alert>
          </Card>
        )}
        {loading && (
          <div className="mt-8 space-y-6" role="status" aria-label="Loading mastery">
            <div className="grid gap-4 md:grid-cols-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
            <Skeleton className="h-56 rounded-2xl" />
          </div>
        )}

        {profile && !loading && !error && (
          <div className="mt-8 space-y-8">
            <section className="grid gap-4 md:grid-cols-3">
              <StatTile
                label="Recent trend"
                value={profile.improvement.direction}
                hint={`Score Δ ${profile.improvement.delta_score >= 0 ? '+' : ''}${profile.improvement.delta_score} · Accuracy Δ ${profile.improvement.delta_accuracy >= 0 ? '+' : ''}${profile.improvement.delta_accuracy}%`}
                icon={profile.improvement.direction === 'improving' ? TrendingUp : profile.improvement.direction === 'declining' ? TrendingDown : Minus}
                tone={profile.improvement.direction === 'improving' ? 'success' : profile.improvement.direction === 'declining' ? 'warning' : 'neutral'}
              />
              <StatTile
                label="Average confidence"
                value={profile.confidence.average_confidence === null ? '—' : `${profile.confidence.average_confidence}/3`}
                hint={`Calibration gap ${profile.confidence.calibration_gap === null ? '—' : `${profile.confidence.calibration_gap > 0 ? '+' : ''}${profile.confidence.calibration_gap}`}`}
                icon={Target}
                tone="accent"
              />
              <StatTile
                label="Median response time"
                value={`${Math.round(profile.time_stats.median_time_ms / 1000)}s`}
                hint={`${profile.time_stats.average_time_ms ? Math.round(profile.time_stats.average_time_ms / 1000) : 0}s average across timed attempts`}
                icon={Clock}
                tone="info"
              />
            </section>

            {profile.gameplay && Object.keys(profile.gameplay.concepts || {}).length > 0 && (
              <Card>
                <CardHeader title="Concept-specific mastery" subtitle="States advance with repeated evidence: unseen → learning → developing → proficient → mastered." />
                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {Object.entries(profile.gameplay.concepts)
                    .sort((a, b) => a[1].confidence - b[1].confidence)
                    .map(([id, c]) => (
                      <div key={id} className="rounded-xl border border-border bg-surface-subtle p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-ink" title={id}>{id.replace(/^topic:/, '')}</p>
                          <Badge tone={STATE_TONES[c.state] || 'neutral'}>{c.state}</Badge>
                        </div>
                        <ProgressBar value={c.confidence} label={`${id} confidence`} tone="accent" className="mt-2.5" />
                        <p className="mt-1.5 text-[11px] text-ink-muted">
                          {c.confidence}% confidence · Level {c.difficulty} · {c.correct}/{c.attempts} correct · streak {c.streak}
                        </p>
                      </div>
                    ))}
                </div>
              </Card>
            )}

            <Card>
              <CardHeader title="Performance by difficulty level" subtitle="Accuracy and average score at each adaptive level." />
              <div className="mt-5">
                {profile.difficulty_performance.every((d) => d.attempts === 0) ? (
                  <EmptyState title="No attempts recorded yet" description="Complete a practice session to see your level breakdown." />
                ) : (
                  <div className="grid gap-3 sm:grid-cols-5">
                    {profile.difficulty_performance.map((d) => (
                      <div key={d.level} className="rounded-xl border border-border bg-surface-subtle p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">L{d.level}</span>
                          <DifficultyBadge level={d.level} showLabel={false} />
                        </div>
                        <p className="mt-2 text-sm font-semibold text-ink">{LEVEL_NAMES[d.level]}</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{d.attempts > 0 ? `${d.accuracy}%` : '—'}</p>
                        <p className="text-[11px] text-ink-muted">{d.attempts} attempts · avg {d.average_score}/100</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title="Topic mastery (weakest first)" subtitle="Updated after every persisted attempt." />
                <div className="mt-5 max-h-[520px] space-y-3 overflow-y-auto pr-1">
                  {profile.topic_mastery.length === 0 ? (
                    <EmptyState title="No topic mastery data yet" />
                  ) : profile.topic_mastery.map((t, i) => (
                    <div key={`${t.project_id}-${t.topic}-${i}`} className="rounded-xl border border-border p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{t.topic}</p>
                          <p className="truncate text-[11px] text-ink-muted">{t.project_title}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <DifficultyBadge level={t.current_level} showLabel={false} />
                          <span className="text-sm font-bold tabular-nums text-ink">{t.mastery_score}</span>
                        </div>
                      </div>
                      <ProgressBar
                        value={t.mastery_score}
                        tone={t.remediation_active ? 'warning' : t.mastery_score >= 75 ? 'success' : 'accent'}
                        label={`${t.topic} mastery`}
                        className="mt-2.5"
                      />
                      <p className="mt-1.5 text-[11px] text-ink-muted">
                        {t.attempts} attempts · {t.accuracy}% accuracy · trend {t.trend >= 0 ? '+' : ''}{t.trend}{t.remediation_active ? ' · remediation active' : ''}
                      </p>
                    </div>
                  ))}
                </div>
              </Card>

              <Card>
                <CardHeader title="Recommended revision plan" subtitle="Targeted weakness practice generated from your mistakes." />
                <div className="mt-5 max-h-[520px] space-y-3 overflow-y-auto pr-1">
                  {profile.revision_plan.length === 0 ? (
                    <EmptyState title="No remediation items right now" description="Keep practicing to surface weak concepts." />
                  ) : profile.revision_plan.map((r) => (
                    <div key={r.id} className="rounded-xl border border-border p-4">
                      <div className="flex items-center justify-between gap-2">
                        <Badge tone={r.priority === 'high' ? 'danger' : 'warning'}>{r.priority} priority</Badge>
                        <Link href={`/practice/${r.project_id}?mode=weakness_hunter`} className="inline-flex items-center gap-1 text-xs font-semibold text-accent ui-transition hover:text-accent-hover">
                          Practice <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                      <p className="mt-2 text-sm font-semibold text-ink">{r.concept}</p>
                      <p className="text-xs text-ink-muted">{r.project_title} · {r.topic} · recommended Level {r.recommended_level}</p>
                      <p className="mt-1.5 text-xs text-ink-secondary">{r.reason}</p>
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader title="Project-wise mastery" subtitle="Aggregated across topics in each module." />
                <div className="mt-5 space-y-3">
                  {profile.project_mastery.length === 0 ? (
                    <EmptyState title="Upload a resume to see project mastery" action={<Link href="/#upload" className="text-xs font-semibold text-accent">Upload resume →</Link>} />
                  ) : profile.project_mastery.map((p) => (
                    <Link key={p.project_id} href={`/projects/${p.project_id}`} className="block rounded-xl border border-border p-4 ui-surface-hover">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-ink">{p.title}</span>
                        <span className="text-sm font-bold tabular-nums text-ink">{p.mastery_score}/100</span>
                      </div>
                      <p className="mt-1 text-xs text-ink-muted">
                        {p.attempts} attempts · {p.accuracy}% accuracy · Level {p.current_level} · {p.mastered_topics}/{p.total_topics} topics mastered · trend {p.trend >= 0 ? '+' : ''}{p.trend}
                      </p>
                    </Link>
                  ))}
                </div>
              </Card>

              <Card>
                <CardHeader title="Repeated mistakes" subtitle="Concepts missed multiple times." />
                <div className="mt-5">
                  {profile.repeated_mistakes.length === 0 ? (
                    <EmptyState title="No repeated mistakes detected yet" />
                  ) : (
                    <ul className="space-y-2">
                      {profile.repeated_mistakes.map((m, i) => (
                        <li key={i} className="flex items-start gap-2 rounded-xl border border-amber-200 bg-warning-soft/60 p-3 text-xs text-warning-ink">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                          <span><b>{m.concept}</b> ({m.topic}) missed {m.count} times · last {new Date(m.last_at).toLocaleDateString()}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function ButtonRetry({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-border-bright bg-surface-1 px-3 py-1.5 text-xs font-semibold text-ink ui-transition hover:bg-surface-2">
      <RefreshCw className="h-3.5 w-3.5" /> Try again
    </button>
  );
}
