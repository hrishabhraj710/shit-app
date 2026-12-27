'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, TrendingUp, TrendingDown, Minus, Target, AlertTriangle, Clock } from 'lucide-react';
import Navbar from '@/components/Navbar';
import DifficultyBadge from '@/components/DifficultyBadge';
import type { MasteryProfile } from '@/types';

const LEVEL_NAMES: Record<number, string> = {
  1: 'Foundation', 2: 'Application', 3: 'Analytical', 4: 'Challenger', 5: 'Expert',
};
const STATE_STYLES: Record<string, string> = {
  unseen: 'bg-neutral-100 text-neutral-600',
  learning: 'bg-amber-100 text-amber-800',
  developing: 'bg-sky-100 text-sky-800',
  proficient: 'bg-emerald-100 text-emerald-800',
  mastered: 'bg-violet-100 text-violet-800',
};

export default function MasteryPage() {
  const [profile, setProfile] = useState<MasteryProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/mastery')
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load mastery profile');
        return (await res.json()) as { profile: MasteryProfile };
      })
      .then((data) => setProfile(data.profile))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not load mastery profile'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col text-neutral-900">
      <Navbar />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-600 hover:text-neutral-900 mb-6">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Dashboard
        </Link>

        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Mastery & Weaknesses</h1>
        <p className="mt-1 text-sm text-neutral-600">Computed only from your persisted practice attempts and topic mastery records.</p>

        {error && <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}
        {loading && <div className="mt-8 grid gap-4 md:grid-cols-3">{[1, 2, 3].map((i) => <div key={i} className="h-36 animate-pulse rounded-2xl bg-white/60 border border-neutral-200" />)}</div>}

        {profile && !loading && (
          <div className="mt-8 space-y-8">
            {/* Improvement & Confidence */}
            <section className="grid gap-4 md:grid-cols-3">
              <Card title="Recent trend" value={`${profile.improvement.direction}`} sub={`Score Δ ${profile.improvement.delta_score >= 0 ? '+' : ''}${profile.improvement.delta_score} · Accuracy Δ ${profile.improvement.delta_accuracy >= 0 ? '+' : ''}${profile.improvement.delta_accuracy}%`} icon={
                profile.improvement.direction === 'improving' ? TrendingUp : profile.improvement.direction === 'declining' ? TrendingDown : Minus
              } />
              <Card title="Average confidence" value={profile.confidence.average_confidence === null ? '-' : `${profile.confidence.average_confidence}/3`} sub={`Calibration gap ${profile.confidence.calibration_gap === null ? '-' : `${profile.confidence.calibration_gap > 0 ? '+' : ''}${profile.confidence.calibration_gap}`}`} icon={Target} />
              <Card title="Median response time" value={`${Math.round(profile.time_stats.median_time_ms / 1000)}s`} sub={`${profile.time_stats.average_time_ms ? Math.round(profile.time_stats.average_time_ms / 1000) : 0}s average across timed attempts`} icon={Clock} />
            </section>

            {/* SH!T 2.0: concept-specific mastery states */}
            {profile.gameplay && Object.keys(profile.gameplay.concepts || {}).length > 0 && (
              <Panel title="Concept-specific mastery">
                <p className="mb-4 text-xs text-neutral-600">
                  States advance with repeated evidence: <b>unseen</b> (&lt;2 attempts) → <b>learning</b> → <b>developing</b> (≥55% confidence, ≥50% accuracy) → <b>proficient</b> (≥3 attempts, 72% confidence, 70% accuracy, 2-streak) → <b>mastered</b> (≥4 attempts, 82% confidence, 80% accuracy, 3-streak, level ≥3).
                </p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {Object.entries(profile.gameplay.concepts)
                    .sort((a, b) => a[1].confidence - b[1].confidence)
                    .map(([id, c]) => (
                      <div key={id} className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-semibold truncate" title={id}>{id.replace(/^topic:/, '')}</p>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${STATE_STYLES[c.state] || STATE_STYLES.unseen}`}>{c.state}</span>
                        </div>
                        <div className="mt-2 h-1.5 rounded-full bg-neutral-200 overflow-hidden"><div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.max(0, Math.min(100, c.confidence))}%` }} /></div>
                        <p className="mt-1.5 text-[11px] text-neutral-600">{c.confidence}% confidence · Level {c.difficulty} · {c.correct}/{c.attempts} correct · streak {c.streak}</p>
                      </div>
                    ))}
                </div>
              </Panel>
            )}

            {/* Difficulty performance */}
            <Panel title="Performance by difficulty level">
              {profile.difficulty_performance.every((d) => d.attempts === 0) ? <Empty text="No attempts recorded yet. Complete a practice session to see level breakdown." /> : (
                <div className="grid gap-3 sm:grid-cols-5">
                  {profile.difficulty_performance.map((d) => (
                    <div key={d.level} className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-4">
                      <div className="flex items-center justify-between"><span className="text-xs font-bold uppercase tracking-wide text-neutral-600">L{d.level}</span><DifficultyBadge level={d.level} showLabel={false} /></div>
                      <p className="mt-2 text-sm font-semibold">{LEVEL_NAMES[d.level]}</p>
                      <p className="mt-1 text-2xl font-extrabold">{d.attempts > 0 ? `${d.accuracy}%` : '-'}</p>
                      <p className="text-[11px] text-neutral-600">{d.attempts} attempts · avg {d.average_score}/100</p>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <section className="grid gap-6 lg:grid-cols-2">
              <Panel title="Topic mastery (weakest first)">
                {profile.topic_mastery.length === 0 ? <Empty text="No topic mastery data yet." /> : (
                  <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                    {profile.topic_mastery.map((t, i) => (
                      <div key={`${t.project_id}-${t.topic}-${i}`} className="rounded-xl border border-neutral-200 p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0"><p className="text-sm font-semibold truncate">{t.topic}</p><p className="text-[11px] text-neutral-500 truncate">{t.project_title}</p></div>
                          <div className="flex items-center gap-2"><DifficultyBadge level={t.current_level} showLabel={false} /><span className="text-sm font-bold">{t.mastery_score}</span></div>
                        </div>
                        <div className="mt-2 h-1.5 rounded-full bg-neutral-100 overflow-hidden"><div className={`h-full rounded-full ${t.remediation_active ? 'bg-amber-500' : t.mastery_score >= 75 ? 'bg-emerald-500' : 'bg-violet-500'}`} style={{ width: `${Math.max(0, Math.min(100, t.mastery_score))}%` }} /></div>
                        <p className="mt-1.5 text-[11px] text-neutral-600">{t.attempts} attempts · {t.accuracy}% accuracy · trend {t.trend >= 0 ? '+' : ''}{t.trend}{t.remediation_active ? ' · remediation active' : ''}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>

              <Panel title="Recommended revision plan">
                {profile.revision_plan.length === 0 ? <Empty text="No remediation items right now. Keep practicing to surface weak concepts." /> : (
                  <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                    {profile.revision_plan.map((r) => (
                      <div key={r.id} className="rounded-xl border border-neutral-200 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${r.priority === 'high' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>{r.priority} priority</span>
                          <Link href={`/practice/${r.project_id}?mode=weakness_hunter`} className="text-xs font-semibold text-violet-700 hover:underline">Practice →</Link>
                        </div>
                        <p className="mt-2 text-sm font-bold">{r.concept}</p>
                        <p className="text-xs text-neutral-600">{r.project_title} · {r.topic} · recommended Level {r.recommended_level}</p>
                        <p className="mt-1.5 text-xs text-neutral-700">{r.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </section>

            <section className="grid gap-6 lg:grid-cols-2">
              <Panel title="Project-wise mastery">
                {profile.project_mastery.length === 0 ? <Empty text="Upload a resume to see project mastery." /> : (
                  <div className="space-y-3">
                    {profile.project_mastery.map((p) => (
                      <Link key={p.project_id} href={`/projects/${p.project_id}`} className="block rounded-xl border border-neutral-200 p-4 hover:border-violet-300 transition-colors">
                        <div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold">{p.title}</span><span className="text-sm font-bold">{p.mastery_score}/100</span></div>
                        <p className="mt-1 text-xs text-neutral-600">{p.attempts} attempts · {p.accuracy}% accuracy · Level {p.current_level} · {p.mastered_topics}/{p.total_topics} topics mastered · trend {p.trend >= 0 ? '+' : ''}{p.trend}</p>
                      </Link>
                    ))}
                  </div>
                )}
              </Panel>
              <Panel title="Repeated mistakes">
                {profile.repeated_mistakes.length === 0 ? <Empty text="No repeated mistakes detected yet." /> : (
                  <ul className="space-y-2">
                    {profile.repeated_mistakes.map((m, i) => (
                      <li key={i} className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                        <span><b>{m.concept}</b> ({m.topic}) missed {m.count} times · last {new Date(m.last_at).toLocaleDateString()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

function Card({ title, value, sub, icon: Icon }: { title: string; value: string; sub: string; icon: React.ComponentType<{ className?: string }> }) {
  return <div className="rounded-2xl border border-neutral-200 bg-white p-5"><div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-neutral-500"><span>{title}</span><Icon className="h-4 w-4 text-violet-600" /></div><p className="mt-2 text-2xl font-extrabold">{value}</p><p className="mt-1 text-xs text-neutral-600">{sub}</p></div>;
}
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-neutral-200 bg-white p-5"><h2 className="mb-4 text-sm font-bold uppercase tracking-wide text-neutral-700">{title}</h2>{children}</section>;
}
function Empty({ text }: { text: string }) { return <p className="text-sm text-neutral-500">{text}</p>; }
