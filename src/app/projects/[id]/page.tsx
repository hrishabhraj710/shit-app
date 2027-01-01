'use client';

import React, { useState, useEffect, Suspense, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, Code, FileText, GitBranch, Play,
  RefreshCw, RotateCcw, ShieldCheck, Target, TrendingUp, MessageSquarePlus,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import DifficultyBadge from '@/components/DifficultyBadge';
import ResetModal from '@/components/ResetModal';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LinkButton, PageHeader, ProgressBar, SectionHeading, Skeleton } from '@/components/ui';
import type { Project, TopicMastery, ClaimVerificationRecord, ProjectIntelligenceFinding, ProjectIntelligenceEvidenceRef } from '@/types';

function EvidenceLink({ source }: { source: Pick<ProjectIntelligenceEvidenceRef, 'repo' | 'commit_sha' | 'path' | 'start_line' | 'end_line'> }) {
  const { repo, commit_sha, path, start_line, end_line } = source;
  const lines = start_line ? `#L${start_line}${end_line ? `-L${end_line}` : ''}` : '';
  if (!repo || !commit_sha) return <span>{path}</span>;
  return <a className="block break-all font-mono text-[11px] text-accent hover:underline" target="_blank" rel="noopener noreferrer"
    href={`https://github.com/${repo}/blob/${commit_sha}/${path.split('/').map(encodeURIComponent).join('/')}${lines}`}>
    {path}{lines} · {commit_sha.slice(0,7)} ↗
  </a>;
}

function FindingList({ items, empty }: { items: (ProjectIntelligenceFinding | undefined)[]; empty: string }) {
  const findings = items.filter((f): f is ProjectIntelligenceFinding => !!f);
  if (!findings.length) return <p className="text-xs text-ink-muted">{empty}</p>;
  return <div className="space-y-2 max-h-80 overflow-auto">
    {findings.map((f, i) => <div key={i} className="rounded-lg border border-border bg-surface-subtle p-2.5 [overflow-wrap:anywhere]">
      <div className="flex items-start justify-between gap-2"><p className="text-xs font-medium text-ink">{f.summary}</p><Badge tone={f.confidence==='verified'?'success':f.confidence==='inferred'?'warning':'neutral'}>{f.confidence}</Badge></div>
      {f.evidence.map((source,j) => <EvidenceLink key={j} source={source} />)}
    </div>)}
  </div>;
}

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
  const router = useRouter();
  const params = useParams();
  const projectId = params.id as string;

  const [project, setProject] = useState<Project | null>(null);
  const [topicMasteries, setTopicMasteries] = useState<TopicMastery[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isResetOpen, setIsResetOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clarifyId, setClarifyId] = useState<string | null>(null);
  const [clarifyText, setClarifyText] = useState('');
  const [savingClarify, setSavingClarify] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [startingAI, setStartingAI] = useState(false);
  const [aiError, setAIError] = useState('');

  async function startWithAI() {
    setStartingAI(true);
    setAIError('');
    try {
      const res = await fetch('/api/practice/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: projectId, mode: 'project_technical', project_ai: true }),
      });
      if (!res.ok) throw new Error();
      router.push(`/practice/${encodeURIComponent(projectId)}?mode=project_technical`);
    } catch {
      setAIError('Could not start this interview. Check your project files and retry.');
      setStartingAI(false);
    }
  }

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
          {(gh || !!project.project_metadata?.document_excerpts?.length) && (
            <div className="space-y-2">
              <LinkButton href={`/practice/${project.id}?mode=project_technical`} variant="outline">
                <ShieldCheck className="h-4 w-4" /> Start Technical Interview
              </LinkButton>
              <p className="text-xs text-ink-muted">Optional AI questions share file references and excerpts with free providers (Gemini, Groq or OpenRouter). Only use files you can share. Existing sessions resume unchanged. Built-in exercises fill any gaps.</p>
              <Button disabled={startingAI} onClick={startWithAI}>{startingAI ? 'Preparing interview…' : 'Start with AI questions'}</Button>
              {aiError && <p role="alert">{aiError}</p>}
            </div>
          )}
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
              title="Project Intelligence"
              description={`Read-only analysis of ${gh.full_name} on ${gh.branch} @ ${gh.commit_sha?.slice(0, 7)}.`}
            />
            {(() => {
              const profile = project.project_metadata?.project_intelligence;
              const list = (...vals: (ProjectIntelligenceFinding | undefined)[]) => vals;
              return (
                <div className="grid gap-5 lg:grid-cols-2 items-start [&>*]:min-w-0">
                  <Card>
                    <CardHeader title="Purpose & Architecture" subtitle="Evidence-backed understanding of what this repo does and how it is built." icon={Code} />
                    <div className="mt-4 space-y-4">
                      <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">Purpose / users</p><FindingList items={list(profile?.purpose, profile?.users)} empty="No purpose evidence extracted." /></div>
                      <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">Architecture / core logic</p>
                        <div className="mb-2 flex flex-wrap gap-1.5">{intelligence.architecture.length ? intelligence.architecture.map((a, i) => <Badge key={i} tone="accent">{a}</Badge>) : <span className="text-xs text-ink-muted">No specific signals detected.</span>}</div>
                        <FindingList items={list(profile?.architecture?.overview, profile?.architecture?.frontend, profile?.architecture?.backend, ...(profile?.architecture?.modules || []), ...(profile?.core_logic?.workflows || []))} empty="No architecture evidence extracted." />
                      </div>
                      <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">Stack / APIs / integrations</p>
                        <div className="flex flex-wrap gap-1.5 mb-2">{intelligence.stack.length ? intelligence.stack.map((s, i) => <Badge key={i} tone="neutral">{s}</Badge>) : <span className="text-xs text-ink-muted">No stack detected.</span>}</div>
                        <FindingList items={list(...(profile?.stack?.findings || []), ...(profile?.apis_integrations?.items || []))} empty="No stack evidence extracted." />
                      </div>
                      <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">Data / auth / security / quality</p><FindingList items={list(profile?.data_flow?.schema, profile?.auth_security?.auth, profile?.quality?.testing, profile?.quality?.error_handling, profile?.deployment?.config)} empty="No evidence extracted." /></div>
                      {profile && ((profile.decisions_tradeoffs?.length || 0) + (profile.limitations_improvements?.length || 0)) > 0 && <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted mb-2">Decisions / trade-offs / limitations</p><FindingList items={[...(profile.decisions_tradeoffs || []), ...(profile.limitations_improvements || [])]} empty="No explicit trade-off evidence found." /></div>}
                    </div>
                  </Card>
                  <Card>
                    <CardHeader title="Components & Evidence" subtitle={`${evidence.length} bounded source excerpts (commit-pinned).`} icon={FileText} />
                    <div className="mt-4 space-y-2 max-h-72 overflow-y-auto pr-1">
                      {intelligence.components.length === 0 ? (
                        <p className="text-xs text-ink-muted">No component files were extracted.</p>
                      ) : intelligence.components.map((c, i) => (
                        <div key={i} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-subtle px-3 py-2 text-xs">
                          <span className="truncate font-semibold text-ink">{c.label}</span>
                          <span className="truncate font-mono text-[11px] text-ink-muted">{c.evidence_path}</span>
                        </div>
                      ))}
                      {evidence.map(ev=> (
                        <details key={ev.id} className="rounded-lg border border-border bg-surface-subtle px-3 py-2 text-xs">
                          <summary className="cursor-pointer font-mono text-[11px] text-ink-secondary truncate">{ev.path}{ev.start_line ? `:${ev.start_line}-${ev.end_line}` : ''}</summary>
                          <EvidenceLink source={{...ev, repo: ev.repo_full_name || gh.full_name, commit_sha: ev.commit_sha || gh.commit_sha}} />
                          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-[10px] text-ink-secondary">{ev.excerpt}</pre>
                        </details>
                      ))}
                    </div>
                    {profile && <div className="mt-5 space-y-2">
                      <h3 className="text-xs font-semibold">Data flow, algorithms & operational risks</h3>
                      <FindingList items={[...profile.data_flow.entities, profile.data_flow.state_management, ...profile.core_logic.algorithms, ...profile.auth_security.sensitive_areas, profile.quality.edge_cases, profile.deployment.observability]} empty="No further evidence." />
                    </div>}
                  </Card>
                </div>
              );
            })()}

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
              <CardHeader title="Resume ↔ GitHub cross-validation" subtitle="Each claim is classified against analyzed repository evidence. Absence of evidence is not proof a claim is false." icon={ShieldCheck} />
              <div className="mt-4">
                {(() => {
                  const records = project.project_metadata?.claim_verifications || [];
                  const items: ClaimVerificationRecord[] = records.length > 0 ? records : intelligence.cross_validation.map((c, i) => ({ id: `legacy-${i}`, claim: c.claim, original_claim: c.claim, status: c.status, assessment: c.status, supporting_file_paths: c.evidence_paths || [], evidence: [], explanation: c.reason, clarification_prompt: '' }));
                  if (items.length === 0) return <EmptyState title="No resume claims to cross-check yet" description="Upload a resume alongside a GitHub repository to compare your claims against code evidence." />;
                  return (
                    <div className="space-y-2.5">
                      {items.map(item => (
                        <div key={item.id} className="rounded-xl border border-border bg-surface-subtle p-3.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-ink flex-1 min-w-0">{item.original_claim || item.claim}</p>
                            <Badge tone={CROSS_TONES[item.status as CrossStatus] || 'neutral'}>{CROSS_LABELS[item.status as CrossStatus] || item.status}</Badge>
                          </div>
                          <p className="mt-1 text-[11px] text-ink-muted">{item.assessment} · {item.explanation}</p>
                          {item.supporting_file_paths?.length > 0 && <p className="mt-1 font-mono text-[10px] text-ink-secondary">Evidence: {item.supporting_file_paths.join(', ')}</p>}
                          {item.evidence.map((source,i) => <EvidenceLink key={i} source={source} />)}
                          <p className="text-xs text-ink-secondary">{item.clarification_prompt}</p>
                          {item.user_clarification ? (
                            <p className="mt-2 text-[11px] text-accent">Your clarification (original claim unchanged): {item.user_clarification}</p>
                          ) : records.length && item.status !== 'verified' ? (
                            <div className="mt-2">
                              {clarifyId === item.id ? (
                                <div className="space-y-2">
                                  <textarea value={clarifyText} onChange={(e)=>setClarifyText(e.target.value)} className="w-full rounded-lg border border-border bg-surface-1 p-2 text-xs text-ink" rows={2} placeholder="Add context/clarification (does not rewrite the original resume claim)" />
                                  <div className="flex gap-2">
                                    {saveError && <p role="alert">{saveError}</p>}
                                    <Button size="sm" disabled={savingClarify || !clarifyText.trim() || clarifyText.length > 1000} onClick={async ()=>{
                                      setSavingClarify(true);
                                      setSaveError('');
                                      try {
                                        const res = await fetch(`/api/projects/${projectId}/claims`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ claim_id: item.id, clarification: clarifyText })});
                                        if (!res.ok) throw new Error();
                                        setClarifyText(''); setClarifyId(null); await loadProject();
                                      } catch { setSaveError('Could not save. Please retry.'); }
                                      finally { setSavingClarify(false); }
                                    }}>{savingClarify ? 'Saving…' : 'Save clarification'}</Button>
                                    <Button size="sm" variant="outline" onClick={()=>{setClarifyId(null); setClarifyText('');}}>Cancel</Button>
                                  </div>
                                </div>
                              ) : (
                                <button className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline" onClick={()=>{setClarifyId(item.id); setClarifyText(item.user_clarification||'');}}><MessageSquarePlus className="h-3 w-3"/>Add clarification</button>
                              )}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  );
                })()}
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
