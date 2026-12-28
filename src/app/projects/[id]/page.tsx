'use client';

import React, { useState, useEffect, Suspense, useCallback } from 'react';
import { useParams } from 'next/navigation';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Code, FileText, GitBranch, Play,
  RefreshCw, RotateCcw, ShieldCheck, Target, TrendingUp,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import DifficultyBadge from '@/components/DifficultyBadge';
import ResetModal from '@/components/ResetModal';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LinkButton, PageHeader, ProgressBar, SectionHeading, Skeleton } from '@/components/ui';
import { Project, TopicMastery } from '@/types';

type CrossStatus = 'verified' | 'partially_supported' | 'unverified' | 'requires_clarification';
const CROSS_TONES: Record<CrossStatus, 'success' | 'warning' | 'danger' | 'info'> = {
  verified: 'success',
  partially_supported: 'warning',
  unverified: 'danger',
  requires_clarification: 'info',
};
const CROSS_LABELS: Record<CrossStatus, string> = {
  verified: 'Verified',
  partially_supported: 'Partially supported',
  unverified: 'Unverified',
  requires_clarification: 'Requires clarification',
};

function ProjectDetailsContent() {
  const params = useParams();
  const projectId = params.id as string;

  const [project, setProject] = useState<Project | null>(null);
  const [topicMasteries, setTopicMasteries] = useState<TopicMastery[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProject = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, { cache: 'no-store', signal });
      const data = (await res.json().catch(() => ({}))) as {
        project?: Project; masteries?: TopicMastery[]; topicMasteries?: TopicMastery[]; error?: string;
      };
      if (!res.ok || !data.project) throw new Error(data.error || 'Project not found');
      setProject(data.project);
      setTopicMasteries(data.masteries || data.topicMasteries || []);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Failed to load project details');
    } finally {
      setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    let cancelled = false;
    fetch(`/api/projects/${encodeURIComponent(projectId)}`, { cache: 'no-store', signal: controller.signal })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          project?: Project; masteries?: TopicMastery[]; topicMasteries?: TopicMastery[]; error?: string;
        };
        if (!res.ok || !data.project) throw new Error(data.error || 'Project not found');
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setProject(data.project!);
        setTopicMasteries(data.masteries || data.topicMasteries || []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled && (err as Error)?.name !== 'AbortError') {
          setError(err instanceof Error ? err.message : 'Failed to load project details');
        }
      })
      .finally(() => { if (!cancelled) setIsLoading(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [projectId]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col bg-canvas text-ink">
        <Navbar />
        <div className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 space-y-6" role="status" aria-label="Loading project">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-48 rounded-2xl" />
          <div className="grid gap-6 md:grid-cols-2"><Skeleton className="h-56 rounded-2xl" /><Skeleton className="h-56 rounded-2xl" /></div>
        </div>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="min-h-screen flex flex-col bg-canvas text-ink">
        <Navbar />
        <main className="mx-auto w-full max-w-lg flex-1 px-4 py-16">
          <Card className="text-center">
            <EmptyState
              icon={AlertTriangle}
              title="Project Not Found"
              description={error || 'This module does not exist or you do not have access to it.'}
              action={<LinkButton href="/dashboard" variant="outline"><ArrowLeft className="h-4 w-4" /> Return to Dashboard</LinkButton>}
            />
          </Card>
        </main>
      </div>
    );
  }

  const gh = project.project_metadata?.github_repo;
  const intelligence = project.project_metadata?.github_intelligence;
  const evidence = project.project_metadata?.github_evidence || [];
  const claims = project.extracted_content?.quantitative_claims || [];
  const details = project.extracted_content?.implementation_details || [];

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
        <PageHeader
          backHref="/dashboard"
          eyebrow={project.category}
          title={project.title}
          description={project.description}
          actions={
            <>
              <LinkButton href={`/practice/${project.id}`}><Play className="h-4 w-4 fill-current" /> Start Practice</LinkButton>
              <Button variant="outline" onClick={() => setIsResetOpen(true)}><RotateCcw className="h-4 w-4" /> Reset Progress</Button>
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          <DifficultyBadge level={project.current_difficulty || 1} />
          {gh && (
            <Badge tone="info" dot>
              <GitBranch className="h-3.5 w-3.5" /> {gh.full_name} @ {gh.commit_sha?.slice(0, 7)}
            </Badge>
          )}
          {project.technologies?.map((t, i) => (
            <Badge key={i} tone="neutral">{t}</Badge>
          ))}
        </div>

        {gh && intelligence?.tree_truncated && (
          <Alert tone="warning" title="Bounded repository scan">
            GitHub truncated the recursive tree for this repository. Analysis covers the scanned subset only; statuses reflect available evidence.
          </Alert>
        )}

        {gh && intelligence && (
          <section className="space-y-4">
            <SectionHeading
              icon={GitBranch}
              title="GitHub project intelligence"
              description={`Read-only analysis of ${gh.full_name} on ${gh.branch} @ ${gh.commit_sha?.slice(0, 7)}.`}
            />
            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader title="Architecture & Stack" subtitle="Detected from source, configuration, and dependency files." icon={Code} />
                <div className="mt-4 space-y-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Architecture signals</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {intelligence.architecture.length ? intelligence.architecture.map((a, i) => <Badge key={i} tone="accent">{a}</Badge>) : <span className="text-xs text-ink-muted">No specific signals detected.</span>}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Stack</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {intelligence.stack.length ? intelligence.stack.map((s, i) => <Badge key={i} tone="neutral">{s}</Badge>) : <span className="text-xs text-ink-muted">No stack detected.</span>}
                    </div>
                  </div>
                  {intelligence.challenges.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-warning-soft/50 p-3 text-xs text-warning-ink">
                      <p className="font-semibold">Interview focus &amp; claims to defend</p>
                      <ul className="mt-1.5 space-y-1 list-inside list-disc">
                        {intelligence.challenges.map((c, i) => <li key={i}>{c}</li>)}
                      </ul>
                    </div>
                  )}
                </div>
              </Card>

              <Card>
                <CardHeader title="Components & Evidence" subtitle={`${evidence.length} bounded source excerpts with line spans.`} icon={FileText} />
                <div className="mt-4 space-y-2 max-h-72 overflow-y-auto pr-1">
                  {intelligence.components.length === 0 ? (
                    <p className="text-xs text-ink-muted">No component files were extracted.</p>
                  ) : intelligence.components.map((c, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-subtle px-3 py-2 text-xs">
                      <span className="truncate font-semibold text-ink">{c.label}</span>
                      <span className="truncate font-mono text-[11px] text-ink-muted">{c.evidence_path}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            {intelligence.concepts.length > 0 && (
              <Card>
                <CardHeader title="Verified concepts" subtitle="Concepts inferred from detected repository evidence, never from invented claims." icon={Target} />
                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {intelligence.concepts.map((c, i) => (
                    <div key={i} className="rounded-xl border border-border bg-surface-subtle p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-ink">{c.concept}</p>
                        <Badge tone={c.confidence === 'verified' ? 'success' : 'warning'}>{c.confidence}</Badge>
                      </div>
                      <p className="mt-1 text-[11px] text-ink-muted">{c.why}</p>
                    </div>
                  ))}
                </div>
              </Card>
            )}

            <Card>
              <CardHeader title="Resume ↔ GitHub cross-validation" subtitle="Each claim is classified against the analyzed repository evidence." icon={ShieldCheck} />
              <div className="mt-4">
                {intelligence.cross_validation.length === 0 ? (
                  <EmptyState
                    title="No resume claims to cross-check yet"
                    description="Upload a resume alongside a GitHub repository to compare your claims against code evidence."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {intelligence.cross_validation.map((item, i) => (
                      <div key={i} className="rounded-xl border border-border bg-surface-subtle p-3.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-ink flex-1 min-w-0">{item.claim}</p>
                          <Badge tone={CROSS_TONES[item.status]}>{CROSS_LABELS[item.status]}</Badge>
                        </div>
                        <p className="mt-1 text-[11px] text-ink-muted">{item.reason}</p>
                        {item.evidence_paths.length > 0 && (
                          <p className="mt-1 font-mono text-[10px] text-ink-secondary">Evidence: {item.evidence_paths.join(', ')}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          </section>
        )}

        <section className="grid gap-5 md:grid-cols-2">
          <Card>
            <CardHeader title="Quantitative claims & metrics" subtitle="Extracted from your uploaded documents." icon={TrendingUp} />
            <div className="mt-4">
              {claims.length === 0 ? (
                <p className="text-xs italic text-ink-muted">No quantitative claims detected in resume.</p>
              ) : (
                <ul className="space-y-2">
                  {claims.map((claim, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 rounded-xl border border-indigo-200 bg-accent-soft/40 p-3 text-xs text-ink-secondary">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-accent text-[10px] font-bold text-white">#{idx + 1}</span>
                      <span className="leading-relaxed">{claim}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Implementation details" subtitle="Bullet points extracted from your documents or code evidence." icon={Code} />
            <div className="mt-4">
              {details.length === 0 ? (
                <p className="text-xs italic text-ink-muted">No bullet points extracted.</p>
              ) : (
                <ul className="space-y-2 text-xs leading-relaxed text-ink-secondary">
                  {details.map((detail, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="font-bold text-accent">•</span><span>{detail}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </section>

        {project.project_metadata?.associated_file_names && project.project_metadata.associated_file_names.length > 0 && (
          <Card>
            <CardHeader title="Associated project documents" subtitle="Files linked to this practice module." icon={FileText} />
            <div className="mt-4 flex flex-wrap gap-2">
              {project.project_metadata.associated_file_names.map((fn, idx) => (
                <span key={idx} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-subtle px-3 py-1.5 text-xs text-ink-secondary">
                  <FileText className="h-3.5 w-3.5 text-ink-muted" /> {fn}
                </span>
              ))}
            </div>
          </Card>
        )}

        <Card padded={false}>
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-sm font-semibold text-ink">Topic Mastery Progression</h2>
            <p className="mt-0.5 text-xs text-ink-muted">Adaptive difficulty adapts independently across each topic.</p>
          </div>
          <div className="p-5">
            {topicMasteries.length === 0 ? (
              <EmptyState icon={CheckCircle2} title="No topic mastery yet" description="Answer questions in this module to unlock topic-level mastery." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="pb-2.5">Topic</th>
                      <th className="pb-2.5">Level</th>
                      <th className="pb-2.5">Mastery</th>
                      <th className="pb-2.5">Accuracy</th>
                      <th className="pb-2.5">Attempts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {topicMasteries.map((tm) => (
                      <tr key={tm.id} className="hover:bg-surface-subtle">
                        <td className="py-3 font-medium text-ink">{tm.topic}</td>
                        <td className="py-3"><DifficultyBadge level={tm.current_difficulty} /></td>
                        <td className="py-3 w-40">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold tabular-nums text-ink">{tm.mastery_score}</span>
                            <ProgressBar value={tm.mastery_score} label={`${tm.topic} mastery`} />
                          </div>
                        </td>
                        <td className="py-3 font-semibold tabular-nums text-ink">{tm.accuracy}%</td>
                        <td className="py-3 text-ink-muted">{tm.correct_count} correct · {tm.incorrect_count} missed</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      </main>

      <ResetModal
        isOpen={isResetOpen}
        onClose={() => setIsResetOpen(false)}
        projectTitle={project.title}
        projectId={project.id}
        onResetComplete={() => void loadProject()}
      />
    </div>
  );
}

export default function ProjectDetailsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex flex-col items-center justify-center bg-canvas text-ink">
          <Navbar />
          <RefreshCw className="h-6 w-6 animate-spin text-accent" />
          <p className="mt-2 text-xs font-medium text-ink-muted">Loading Project Details…</p>
        </div>
      }
    >
      <ProjectDetailsContent />
    </Suspense>
  );
}
