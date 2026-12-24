'use client';

import React, { useEffect, useMemo, useRef, useState, Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, XCircle, Loader2, Trophy, Target, ArrowRight, Brain, Clock, Flame, BarChart3 } from 'lucide-react';
import Navbar from '@/components/Navbar';
import DifficultyBadge from '@/components/DifficultyBadge';
function cn(...parts: Array<string | false | null | undefined>) { return parts.filter(Boolean).join(' '); }
import type { AnswerEvaluation, CorrectOption, InterviewMode, PracticeSession, Project, Question, SessionSummary, SubmitAnswerResponse } from '@/types';

const OPTION_LABELS: CorrectOption[] = ['A', 'B', 'C', 'D'];
const MODE_LABELS: Record<InterviewMode, string> = {
  adaptive: 'Adaptive Practice',
  interview_battle: 'Interview Battle',
  rapid_fire: 'Rapid Fire',
  claim_defender: 'Claim Defender',
  scenario_lab: 'Scenario Lab',
  weakness_hunter: 'Weakness Hunter',
  mock_interview: 'Mock Interview',
};

function formatTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-text-muted">
        <span>{label.replaceAll('_', ' ')}</span>
        <span className="text-text-primary font-medium">{value}</span>
      </div>
      <div className="h-1.5 bg-surface-2 rounded-full overflow-hidden">
        <div className="h-full bg-neon-green rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

function PracticeContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const projectId = params.id as string;
  const requestedMode = (searchParams.get('mode') as InterviewMode) || 'adaptive';

  const [project, setProject] = useState<Project | null>(null);
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<CorrectOption | null>(null);
  const [textAnswer, setTextAnswer] = useState('');
  const [numericAnswer, setNumericAnswer] = useState('');
  const [confidence, setConfidence] = useState<'low' | 'medium' | 'high' | null>(null);
  const [evaluation, setEvaluation] = useState<SubmitAnswerResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [streamStage, setStreamStage] = useState('');
  const [retryPayload, setRetryPayload] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sessionStats, setSessionStats] = useState({ correct: 0, total: 0, accuracy: 0, averageScore: 0 });
  const [sessionComplete, setSessionComplete] = useState(false);
  const [report, setReport] = useState<SessionSummary['report'] | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const questionStartedAtRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const currentQuestion = questions[currentIndex];
  const mode = (session?.mode || requestedMode) as InterviewMode;
  const isRapidFire = mode === 'rapid_fire';
  const timeLimitMs = (session?.time_limit_seconds || (isRapidFire ? 90 : 0)) * 1000;
  const remainingMs = timeLimitMs > 0 ? Math.max(0, timeLimitMs - elapsedMs) : null;
  const autoFinished = isRapidFire && remainingMs !== null && remainingMs <= 0 && !loading;
  const effectiveSessionComplete = sessionComplete || autoFinished;

  useEffect(() => {
    async function load() {
      try {
        const [projectRes, sessionRes] = await Promise.all([
          fetch(`/api/projects/${projectId}`),
          fetch('/api/practice/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ project_id: projectId, mode: requestedMode }),
          }),
        ]);
        if (!projectRes.ok) throw new Error('Project not found');
        const pData = await projectRes.json();
        setProject(pData.project);

        if (!sessionRes.ok) {
          const err = await sessionRes.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to start practice session');
        }
        const sData = await sessionRes.json();
        setSession(sData.session);
        setQuestions(sData.questions || []);
        const startIndex = Math.min(sData.session?.questions_attempted || 0, Math.max(0, (sData.questions?.length || 1) - 1));
        setCurrentIndex(startIndex);
        questionStartedAtRef.current = Date.now();
        const started = Date.parse(sData.session?.started_at || '') || Date.now();
        startedAtRef.current = started;
        setElapsedMs(Date.now() - started);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load practice session');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [projectId, requestedMode]);

  useEffect(() => {
    if (loading || effectiveSessionComplete) return;
    const now = Date.now();
    if (startedAtRef.current === null) startedAtRef.current = now;
    if (questionStartedAtRef.current === null) questionStartedAtRef.current = now;
    timerRef.current = setInterval(() => setElapsedMs(Date.now() - (startedAtRef.current ?? Date.now())), 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [loading, effectiveSessionComplete]);

  const progressPct = useMemo(() => {
    const total = session?.question_limit || questions.length || 1;
    const done = sessionStats.total;
    return Math.round((done / total) * 100);
  }, [session, questions.length, sessionStats.total]);

  async function sendSubmission(payload: Record<string, unknown>) {
    const res = await fetch('/api/practice/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify({ ...payload, stream: true }),
    });

    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Failed to evaluate answer');
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/x-ndjson') || !res.body) {
      // Graceful fallback for proxies that buffer/strip streaming responses.
      const data = (await res.json()) as SubmitAnswerResponse & { error?: string };
      if (data.error) throw new Error(data.error);
      return data;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result: SubmitAnswerResponse | null = null;
    let streamError: string | null = null;
    let malformed = 0;

    const consumeLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        malformed += 1;
        return; // tolerate malformed chunks without losing the submitted answer
      }
      if (event.type === 'stage' && typeof event.message === 'string') {
        setStreamStage(event.message);
      } else if (event.type === 'error' && typeof event.error === 'string') {
        streamError = event.error;
      } else if (event.type === 'result' && event.result) {
        result = event.result as SubmitAnswerResponse;
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx = buffer.indexOf('\n');
        while (idx >= 0) {
          consumeLine(buffer.slice(0, idx));
          buffer = buffer.slice(idx + 1);
          idx = buffer.indexOf('\n');
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) consumeLine(buffer);
    } catch {
      throw new Error('Evaluation stream was interrupted. Retry safely; your answer will not be scored twice.');
    }

    if (streamError) throw new Error(streamError);
    if (!result) throw new Error('Evaluation finished without a result. Retry safely; duplicate scoring is prevented.');
    if (malformed > 0) console.warn(`[practice] ignored ${malformed} malformed NDJSON chunk(s)`);
    return result;
  }

  async function handleSubmit(payloadOverride?: Record<string, unknown>) {
    if (!currentQuestion || !session || submitting) return;
    let payload = payloadOverride || null;
    if (!payload) {
      const response: { selected_option?: CorrectOption; text?: string; numeric_value?: number; unit?: string } = {};
      if (currentQuestion.response_format === 'multiple_choice') {
        if (!selectedOption) return;
        response.selected_option = selectedOption;
      } else if (currentQuestion.response_format === 'numerical') {
        const v = Number(numericAnswer);
        if (!Number.isFinite(v)) return;
        response.numeric_value = v;
        if (currentQuestion.rubric?.numeric?.unit) response.unit = currentQuestion.rubric.numeric.unit;
      } else {
        if (!textAnswer.trim()) return;
        response.text = textAnswer.trim();
      }
      payload = {
        session_id: session.id,
        project_id: projectId,
        question_id: currentQuestion.id,
        selected_option: response.selected_option,
        response,
        confidence,
        time_spent_ms: Math.max(0, Date.now() - (questionStartedAtRef.current ?? Date.now())),
      };
    }

    setSubmitting(true);
    setError('');
    setStreamStage('Validating answer…');
    setRetryPayload(payload);
    try {
      const data = await sendSubmission(payload);
      setRetryPayload(null);
      setEvaluation(data);
      setSessionStats({
        correct: data.session_stats.correct_answers,
        total: data.session_stats.questions_attempted,
        accuracy: data.session_stats.questions_attempted > 0 ? Math.round((data.session_stats.correct_answers / data.session_stats.questions_attempted) * 100) : 0,
        averageScore: data.session_stats.average_score || 0,
      });
      if (data.report) setReport(data.report);
      // If a follow-up question was generated, append/replace next slot.
      if (data.next_question) {
        setQuestions((prev) => {
          const exists = prev.some((q) => q.id === data.next_question!.id);
          if (exists) return prev;
          const next = [...prev];
          next.splice(currentIndex + 1, 0, data.next_question!);
          return next;
        });
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to submit answer');
    } finally {
      setSubmitting(false);
      setStreamStage('');
    }
  }

  function handleNext() {
    if (!evaluation) return;
    if (evaluation.session_stats.is_session_complete) {
      setSessionComplete(true);
      return;
    }
    const nextIndex = currentIndex + 1;
    if (nextIndex < questions.length) {
      setCurrentIndex(nextIndex);
      setSelectedOption(null);
      setTextAnswer('');
      setNumericAnswer('');
      setConfidence(null);
      setEvaluation(null);
      questionStartedAtRef.current = Date.now();
    } else {
      setSessionComplete(true);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex items-center justify-center pt-40"><Loader2 className="w-6 h-6 text-neon-green animate-spin" /></div>
      </div>
    );
  }

  if (error && !project) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex flex-col items-center justify-center pt-40 gap-4">
          <p className="text-red-400">{error}</p>
          <Link href="/dashboard" className="text-neon-green hover:underline text-sm">Back to Dashboard</Link>
        </div>
      </div>
    );
  }

  if (effectiveSessionComplete) {
    const accuracy = sessionStats.accuracy;
    const avg = sessionStats.averageScore;
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="max-w-3xl mx-auto px-6 pt-28 pb-16">
          <div className="bg-surface-1 border border-border rounded-2xl p-8 animate-fade-in">
            <div className="text-center">
              <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-neon-green/10 border border-neon-green/20 flex items-center justify-center">
                <Trophy className="w-8 h-8 text-neon-green" />
              </div>
              <h1 className="text-2xl font-bold text-text-primary mb-2">Session complete</h1>
              <p className="text-text-secondary mb-8">{project?.title} · {MODE_LABELS[mode]}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8">
              <div className="bg-surface-2 rounded-xl p-4 text-center"><p className="text-2xl font-bold text-text-primary">{sessionStats.correct}/{sessionStats.total}</p><p className="text-xs text-text-muted mt-1">Correct</p></div>
              <div className="bg-surface-2 rounded-xl p-4 text-center"><p className="text-2xl font-bold text-neon-green">{accuracy}%</p><p className="text-xs text-text-muted mt-1">Accuracy</p></div>
              <div className="bg-surface-2 rounded-xl p-4 text-center"><p className="text-2xl font-bold text-text-primary">{avg}</p><p className="text-xs text-text-muted mt-1">Avg score</p></div>
              <div className="bg-surface-2 rounded-xl p-4 text-center"><p className="text-2xl font-bold text-text-primary">{formatTime(elapsedMs)}</p><p className="text-xs text-text-muted mt-1">Time</p></div>
            </div>

            {report && (
              <div className="mb-8 space-y-4 text-left">
                <div className="bg-surface-2 rounded-xl p-5 border border-border">
                  <h2 className="text-sm font-semibold text-text-primary mb-2">Mock interview report</h2>
                  <p className="text-sm text-text-secondary mb-2">Readiness: <span className="text-neon-green font-medium">{report.readiness.replaceAll('_',' ')}</span> ({report.overall_score}/100)</p>
                  <p className="text-sm text-text-secondary">{report.summary}</p>
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="bg-surface-2 rounded-xl p-4 border border-border"><p className="text-xs text-text-muted mb-2">Strengths</p><ul className="text-sm text-text-secondary space-y-1">{report.strengths.slice(0,4).map((s,i)=><li key={i}>• {s}</li>)}</ul></div>
                  <div className="bg-surface-2 rounded-xl p-4 border border-border"><p className="text-xs text-text-muted mb-2">Gaps / next steps</p><ul className="text-sm text-text-secondary space-y-1">{report.gaps.slice(0,4).map((s: string,i: number)=><li key={i}>• {s}</li>)}</ul></div>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <button onClick={() => { router.push(`/projects/${projectId}`); }} className="px-6 py-2.5 bg-surface-2 border border-border text-text-primary rounded-xl text-sm font-medium hover:bg-surface-3 transition-all">Back to Project</button>
              <Link href="/dashboard" className="px-6 py-2.5 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-xl text-sm font-semibold hover:bg-neon-green/20 transition-all">Dashboard</Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const q = currentQuestion;
  const evalResult = evaluation?.evaluation as AnswerEvaluation | undefined;
  const isCorrect = evaluation?.is_correct === true;
  const showOptions = q?.response_format === 'multiple_choice' && Array.isArray(q.options);
  const canSubmit = !submitting && !evaluation && (
    (q?.response_format === 'multiple_choice' && !!selectedOption) ||
    (q?.response_format === 'numerical' && numericAnswer.trim() !== '' && Number.isFinite(Number(numericAnswer))) ||
    ((q?.response_format === 'open_text') && textAnswer.trim().length > 0)
  );

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="max-w-3xl mx-auto px-6 pt-28 pb-16">
        <div className="flex items-center justify-between mb-6 animate-fade-in">
          <Link href={`/projects/${projectId}`} className="inline-flex items-center gap-2 text-sm text-text-muted hover:text-text-primary transition-colors">
            <ArrowLeft className="w-4 h-4" /> {project?.title || 'Project'}
          </Link>
          <div className="flex items-center gap-3 text-xs text-text-muted">
            <span className="px-2 py-1 rounded-md bg-surface-2 border border-border text-text-secondary">{MODE_LABELS[mode]}</span>
            {remainingMs !== null && (
              <span className={cn('inline-flex items-center gap-1 px-2 py-1 rounded-md border', remainingMs < 15000 ? 'text-red-400 border-red-500/30 bg-red-500/10' : 'text-text-secondary border-border bg-surface-2')}>
                <Clock className="w-3 h-3" /> {formatTime(remainingMs)}
              </span>
            )}
            <span>{sessionStats.correct}/{sessionStats.total} correct</span>
          </div>
        </div>

        <div className="mb-8 animate-fade-in">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2">
            <span>Question {Math.min(currentIndex + 1, session?.question_limit || questions.length)} of {session?.question_limit || questions.length}</span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-1.5 bg-surface-2 rounded-full overflow-hidden">
            <div className="h-full bg-neon-green rounded-full transition-all duration-500" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        {q && (
          <div className="bg-surface-1 border border-border rounded-2xl p-6 sm:p-8 animate-fade-in" key={q.id}>
            <div className="flex items-center gap-2 mb-5 flex-wrap">
              <DifficultyBadge level={q.difficulty} />
              <span className="text-xs px-2 py-0.5 rounded-md bg-neon-green/10 text-neon-green border border-neon-green/20">{q.topic}</span>
              <span className="text-xs px-2 py-0.5 rounded-md bg-surface-2 text-text-muted border border-border">{q.question_type.replaceAll('_',' ')}</span>
              {q.source_type && <span className="text-xs px-2 py-0.5 rounded-md bg-surface-2 text-text-muted border border-border">source: {q.source_type}</span>}
              {q.evidence_status && <span className={cn('text-xs px-2 py-0.5 rounded-md border', q.evidence_status === 'verified' ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' : q.evidence_status === 'unverified' ? 'bg-amber-500/10 text-amber-300 border-amber-500/20' : 'bg-surface-2 text-text-muted border-border')}>{q.evidence_status.replaceAll('_',' ')}</span>}
            </div>

            <h2 className="text-lg font-semibold text-text-primary leading-relaxed mb-6">{q.question_text}</h2>

            {showOptions && (
              <div className="space-y-3">
                {q.options!.map((option, i) => {
                  const label = OPTION_LABELS[i];
                  const isSelected = selectedOption === label;
                  const showResult = !!evaluation;
                  const isCorrectOption = evaluation?.correct_option === label;
                  const isWrongSelection = showResult && isSelected && !isCorrectOption;
                  return (
                    <button key={label} onClick={() => !evaluation && setSelectedOption(label)} disabled={!!evaluation}
                      className={cn(
                        'w-full text-left p-4 rounded-xl border transition-all duration-200 flex items-start gap-3',
                        !showResult && isSelected && 'border-neon-green/50 bg-neon-green/5',
                        !showResult && !isSelected && 'border-border bg-surface-2 hover:border-border-bright hover:bg-surface-3',
                        showResult && isCorrectOption && 'border-neon-green/50 bg-neon-green/10',
                        showResult && isWrongSelection && 'border-red-500/50 bg-red-500/10',
                        showResult && !isCorrectOption && !isWrongSelection && 'border-border bg-surface-2 opacity-50',
                        evaluation && 'cursor-default'
                      )}>
                      <span className={cn('flex-shrink-0 w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold border',
                        !showResult && isSelected && 'bg-neon-green/20 text-neon-green border-neon-green/30',
                        !showResult && !isSelected && 'bg-surface-3 text-text-muted border-border',
                        showResult && isCorrectOption && 'bg-neon-green/20 text-neon-green border-neon-green/30',
                        showResult && isWrongSelection && 'bg-red-500/20 text-red-400 border-red-500/30',
                        showResult && !isCorrectOption && !isWrongSelection && 'bg-surface-3 text-text-muted border-border'
                      )}>
                        {showResult && isCorrectOption ? <CheckCircle2 className="w-4 h-4" /> : showResult && isWrongSelection ? <XCircle className="w-4 h-4" /> : label}
                      </span>
                      <span className={cn('text-sm leading-relaxed pt-0.5', showResult && isCorrectOption ? 'text-neon-green' : showResult && isWrongSelection ? 'text-red-400' : 'text-text-secondary')}>{option}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {!showOptions && !evaluation && (
              <div className="space-y-3">
                {q.response_format === 'numerical' ? (
                  <div>
                    <label className="block text-xs text-text-muted mb-2">Your answer {q.rubric?.numeric?.unit ? `(${q.rubric.numeric.unit})` : ''}</label>
                    <input type="number" step="any" value={numericAnswer} onChange={(e) => setNumericAnswer(e.target.value)}
                      className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-sm text-text-primary outline-none focus:border-neon-green/40" placeholder="Enter a number" />
                    {q.rubric?.numeric?.formula_hint && <p className="mt-2 text-xs text-text-muted">Hint: {q.rubric.numeric.formula_hint}</p>}
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-text-muted mb-2">Your answer</label>
                    <textarea value={textAnswer} onChange={(e) => setTextAnswer(e.target.value)} rows={7}
                      className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-sm text-text-primary outline-none focus:border-neon-green/40 resize-y"
                      placeholder="Explain your reasoning. Reference the actual project decisions, numbers, and trade-offs." />
                    <p className="mt-2 text-xs text-text-muted">Tip: be specific. Unsupported claims will be flagged.</p>
                  </div>
                )}
                <div>
                  <label className="block text-xs text-text-muted mb-2">Confidence (used for calibration)</label>
                  <div className="flex gap-2">
                    {(['low','medium','high'] as const).map((c) => (
                      <button key={c} type="button" onClick={() => setConfidence(c)}
                        className={cn('px-3 py-1.5 rounded-lg text-xs border transition-colors', confidence===c ? 'bg-neon-green/10 text-neon-green border-neon-green/30' : 'bg-surface-2 text-text-muted border-border hover:text-text-primary')}>
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {streamStage && submitting && (
              <p className="mt-4 text-xs text-text-muted flex items-center gap-2" role="status" aria-live="polite">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> {streamStage}
              </p>
            )}

            {error && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-400">
                <span>{error}</span>
                {retryPayload && !submitting && (
                  <button type="button" onClick={() => void handleSubmit(retryPayload)}
                    className="rounded-lg border border-red-500/40 px-3 py-1 text-xs font-semibold hover:bg-red-500/10">
                    Retry evaluation
                  </button>
                )}
              </div>
            )}

            {!evaluation && (
              <div className="mt-6 flex justify-end">
                <button onClick={() => void handleSubmit()} disabled={!canSubmit}
                  className="px-6 py-2.5 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-xl text-sm font-semibold hover:bg-neon-green/20 transition-all disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-2">
                  {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Evaluating...</> : 'Submit Answer'}
                </button>
              </div>
            )}

            {evaluation && evalResult && (
              <div className="mt-6 space-y-4 animate-fade-in">
                <div className={cn('p-4 rounded-xl border', isCorrect ? 'bg-neon-green/5 border-neon-green/20' : 'bg-red-500/5 border-red-500/20')}>
                  <div className="flex items-center justify-between gap-4 mb-2">
                    <p className={cn('text-sm font-semibold', isCorrect ? 'text-neon-green' : 'text-red-400')}>
                      {isCorrect ? 'Strong answer' : 'Needs work'} · {evalResult.score}/100
                    </p>
                    <span className="text-xs text-text-muted">{evalResult.evaluation_source === 'ai' ? 'AI eval' : 'Deterministic eval'}</span>
                  </div>
                  <p className="text-sm text-text-secondary leading-relaxed">{evaluation.explanation}</p>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="bg-surface-2 rounded-xl p-4 border border-border">
                    <p className="text-xs text-text-muted mb-3 flex items-center gap-2"><BarChart3 className="w-3.5 h-3.5" /> Score breakdown</p>
                    <div className="space-y-2">
                      {Object.entries(evalResult.dimension_scores).map(([k,v]) => <ScoreBar key={k} label={k} value={v} />)}
                    </div>
                  </div>
                  <div className="bg-surface-2 rounded-xl p-4 border border-border space-y-3">
                    <div><p className="text-xs text-text-muted mb-1">What was correct</p><p className="text-sm text-text-secondary">{evalResult.correct_points?.length ? evalResult.correct_points.join(' ') : '—'}</p></div>
                    <div><p className="text-xs text-text-muted mb-1">What was missing</p><p className="text-sm text-text-secondary">{evalResult.missing_concepts?.length ? evalResult.missing_concepts.join(', ') : '—'}</p></div>
                    <div><p className="text-xs text-text-muted mb-1">What to revise</p><p className="text-sm text-text-secondary">{evalResult.concept_to_revise || '—'}</p></div>
                  </div>
                </div>

                <div className="bg-surface-2 rounded-xl p-4 border border-border">
                  <p className="text-xs text-text-muted mb-1">Model answer</p>
                  <p className="text-sm text-text-secondary leading-relaxed">{evalResult.ideal_answer}</p>
                </div>

                {evaluation.difficulty_update && (
                  <div className="bg-surface-2 rounded-xl p-4 border border-border flex items-start gap-3">
                    <Brain className="w-4 h-4 text-neon-green mt-0.5" />
                    <div>
                      <p className="text-xs text-text-muted mb-1">Adaptive engine</p>
                      <p className="text-sm text-text-secondary">{evaluation.difficulty_update.reason}</p>
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button onClick={handleNext} className="px-6 py-2.5 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-xl text-sm font-semibold hover:bg-neon-green/20 transition-all flex items-center gap-2">
                    {evaluation.session_stats.is_session_complete ? 'View Results' : 'Next Question'} <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default function PracticePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background flex items-center justify-center"><Loader2 className="w-6 h-6 text-neon-green animate-spin" /></div>}>
      <PracticeContent />
    </Suspense>
  );
}
