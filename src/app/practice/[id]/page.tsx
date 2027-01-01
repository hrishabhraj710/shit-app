'use client';

import React, { useEffect, useMemo, useRef, useState, Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft, CheckCircle2, XCircle, Loader2, Trophy, Target, ArrowRight,
  Brain, Clock, Flame, BarChart3, Zap, Pause, Play, Lightbulb, SkipForward,
  Sparkles, Award, ChevronDown, ChevronUp, RotateCcw, ShieldCheck,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import DifficultyBadge from '@/components/DifficultyBadge';
import { LEVEL_NAMES } from '@/lib/adaptive-engine/types';
import { ACHIEVEMENTS } from '@/lib/adaptive-engine/gameplay';
import type {
  AnswerEvaluation, CorrectOption, GameplayAward, InterviewMode, PracticeSession,
  Project, Question, SessionSummary, SubmitAnswerResponse,
} from '@/types';

function cn(...parts: Array<string | false | null | undefined>) { return parts.filter(Boolean).join(' '); }

const OPTION_LABELS: CorrectOption[] = ['A', 'B', 'C', 'D'];
const MODE_LABELS: Record<InterviewMode, string> = {
  adaptive: 'Adaptive Practice',
  interview_battle: 'Interview Battle',
  rapid_fire: 'Rapid Fire',
  claim_defender: 'Claim Defender',
  scenario_lab: 'Scenario Lab',
  weakness_hunter: 'Weakness Hunter',
  mock_interview: 'Mock Interview',
  project_technical: 'Project Technical Interview',
};
const STATE_COLORS: Record<string, string> = {
  unseen: 'text-neutral-600 bg-neutral-100 border-neutral-200',
  learning: 'text-amber-700 bg-amber-50 border-amber-200',
  developing: 'text-sky-700 bg-sky-50 border-sky-200',
  proficient: 'text-emerald-700 bg-emerald-50 border-emerald-200',
  mastered: 'text-violet-700 bg-violet-50 border-violet-200',
};

function formatTime(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function provenanceInfo(q: Question): { label: string; tone: string; detail?: string } {
  if (q.source_type === 'general_knowledge' || q.evidence_status === 'general') {
    return { label: 'Conceptual (not repo-specific)', tone: 'bg-info-soft text-info-ink border-blue-200' };
  }
  if (q.repo_full_name || (q.evidence_ids && q.evidence_ids.length > 0)) {
    return {
      label: 'GitHub code evidence',
      tone: 'bg-success-soft text-success-ink border-emerald-200',
      detail: [q.repo_full_name, q.repo_commit_sha?.slice(0, 7)].filter(Boolean).join(' @ '),
    };
  }
  const labels: Record<string, string> = {
    resume_claim: 'Resume claim',
    project_document: 'Uploaded document',
    implementation_detail: 'Project detail',
    skill: 'Listed skill',
    conversation_history: 'Prior answer follow-up',
  };
  return {
    label: labels[q.source_type || ''] || 'Grounded in your project',
    tone: q.evidence_status === 'verified'
      ? 'bg-success-soft text-success-ink border-emerald-200'
      : 'bg-surface-2 text-ink-secondary border-border',
    detail: q.evidence_status ? `Evidence: ${q.evidence_status.replaceAll('_', ' ')}` : undefined,
  };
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

type PracticeSessionPayload = { session: PracticeSession; questions: Question[]; resumed: boolean };

/**
 * Starts (or resumes) a practice session over NDJSON so the server can stream progress
 * heartbeats during generation and connections never sit idle. Falls back to plain JSON
 * transparently for older servers or non-stream mocks.
 */
async function fetchPracticeSessionPayload(
  projectId: string,
  mode: InterviewMode,
  onStage?: (message: string) => void
): Promise<PracticeSessionPayload> {
  const res = await fetch('/api/practice/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
    body: JSON.stringify({ project_id: projectId, mode, stream: true }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    const err = new Error(data.error || 'Failed to start practice session') as Error & { nonRetryable?: boolean };
    err.nonRetryable = res.status >= 400 && res.status < 500;
    throw err;
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/x-ndjson') || !res.body) {
    const data = (await res.json()) as PracticeSessionPayload & { error?: string };
    if (data.error) {
      const err = new Error(data.error) as Error & { nonRetryable?: boolean };
      err.nonRetryable = true;
      throw err;
    }
    return { session: data.session, questions: data.questions || [], resumed: Boolean(data.resumed) };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: PracticeSessionPayload | null = null;
  let streamError: string | null = null;

  const consumeLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line) return;
    let event: Record<string, unknown>;
    try { event = JSON.parse(line) as Record<string, unknown>; } catch { return; }
    if (event.type === 'stage' && typeof event.message === 'string') {
      onStage?.(event.message);
    } else if (event.type === 'error' && typeof event.error === 'string') {
      streamError = event.error;
    } else if (event.type === 'result' && event.result && typeof event.result === 'object') {
      result = event.result as PracticeSessionPayload;
    }
    // `ping` heartbeats and unknown event types are intentionally ignored.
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
    throw new Error('Practice session stream was interrupted.');
  }

  if (streamError) {
    const err = new Error(streamError) as Error & { nonRetryable?: boolean };
    err.nonRetryable = /not found|unauthorized|forbidden/i.test(streamError);
    throw err;
  }
  if (!result) throw new Error('Session ended before questions were ready. Please retry.');
  return result;
}

function PracticeContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const projectId = params.id as string;
  const modeParam = searchParams.get('mode') as InterviewMode | null;
  const requestedMode = modeParam && Object.hasOwn(MODE_LABELS, modeParam) ? modeParam : 'adaptive';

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
  const [retryNonce, setRetryNonce] = useState(0);
  const [sessionStats, setSessionStats] = useState({ correct: 0, total: 0, accuracy: 0, averageScore: 0 });
  const [sessionComplete, setSessionComplete] = useState(false);
  const [report, setReport] = useState<SessionSummary['report'] | null>(null);
  const [award, setAward] = useState<GameplayAward | null>(null);
  const [sessionXp, setSessionXp] = useState(0);
  const [achievements, setAchievements] = useState<string[]>([]);
  const [conceptsImproved, setConceptsImproved] = useState<string[]>([]);
  const [conceptsMastered, setConceptsMastered] = useState<string[]>([]);
  const [nextChallenge, setNextChallenge] = useState<string | null>(null);
  const [hintShown, setHintShown] = useState(false);
  const [detailsShown, setDetailsShown] = useState(false);
  const [paused, setPaused] = useState(false);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [questionElapsedMs, setQuestionElapsedMs] = useState(0);
  const startedAtRef = useRef<number | null>(null);
  const pausedAccumMsRef = useRef(0);
  const pauseStartedAtRef = useRef<number | null>(null);
  const questionStartedAtRef = useRef<number | null>(null);
  const questionPausedAccumMsRef = useRef(0);
  const questionPauseStartedAtRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function getQuestionElapsedMs() {
    const start = questionStartedAtRef.current ?? Date.now();
    const pausedTotal = questionPausedAccumMsRef.current
      + (questionPauseStartedAtRef.current !== null ? Date.now() - questionPauseStartedAtRef.current : 0);
    return Math.max(0, Date.now() - start - pausedTotal);
  }

  function startQuestionTimer() {
    questionStartedAtRef.current = Date.now();
    questionPausedAccumMsRef.current = 0;
    questionPauseStartedAtRef.current = null;
    setQuestionElapsedMs(0);
  }

  const currentQuestion = questions[currentIndex];
  const mode = (session?.mode || requestedMode) as InterviewMode;
  const fileInterview = mode === 'project_technical' || (mode === 'adaptive' &&
    Boolean(project?.project_metadata?.github_repo || project?.project_metadata?.document_excerpts?.length));
  const isTimed = (session?.time_limit_seconds || 0) > 0;
  const timeLimitMs = (session?.time_limit_seconds || 0) * 1000;
  const remainingMs = isTimed ? Math.max(0, timeLimitMs - elapsedMs) : null;
  const autoFinished = isTimed && remainingMs !== null && remainingMs <= 0 && !loading;
  const effectiveSessionComplete = sessionComplete || autoFinished;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const [projectRes, sData] = await Promise.all([
            fetch(`/api/projects/${projectId}`),
            fetchPracticeSessionPayload(projectId, requestedMode, (msg) => {
              if (!cancelled) setStreamStage(msg);
            }),
          ]);
          if (cancelled) return;
          if (!projectRes.ok) {
            const pe = new Error('Project not found') as Error & { nonRetryable?: boolean };
            pe.nonRetryable = true;
            throw pe;
          }
          const pData = await projectRes.json();
          if (cancelled) return;
          setProject(pData.project);
          setSession(sData.session);
          setSessionXp(sData.session.xp_earned || 0);
          setQuestions(sData.questions || []);
          const startIndex = Math.min(sData.session?.questions_attempted || 0, Math.max(0, (sData.questions?.length || 1) - 1));
          setCurrentIndex(startIndex);
          startQuestionTimer();
          const started = Date.parse(sData.session?.started_at || '') || Date.now();
          startedAtRef.current = started;
          setElapsedMs(Date.now() - started);
          setError('');
          setStreamStage('');
          setLoading(false);
          return;
        } catch (err) {
          if (cancelled) return;
          const e = err as Error & { nonRetryable?: boolean };
          if (attempt === 0 && !e.nonRetryable) {
            // Safe retry: server resumes an already-persisted active session instead of duplicating work.
            await new Promise((r) => setTimeout(r, 1200));
            if (cancelled) return;
            setStreamStage('Reconnecting and resuming your session…');
            continue;
          }
          setError(e instanceof Error ? e.message : 'Failed to load practice session');
          setLoading(false);
          return;
        }
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [projectId, requestedMode, retryNonce]);

  // Tick for timed modes and for visible per-question response timer.
  useEffect(() => {
    if (loading || effectiveSessionComplete || paused) {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      return;
    }
    const now = Date.now();
    if (startedAtRef.current === null) startedAtRef.current = now;
    if (questionStartedAtRef.current === null) questionStartedAtRef.current = now;
    const tick = () => {
      setElapsedMs(Date.now() - (startedAtRef.current ?? Date.now()) - pausedAccumMsRef.current);
      setQuestionElapsedMs(getQuestionElapsedMs());
    };
    tick();
    timerRef.current = setInterval(tick, 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [loading, effectiveSessionComplete, paused]);

  const progressPct = useMemo(() => {
    const total = session?.question_limit || questions.length || 1;
    return Math.min(100, Math.round(((sessionStats.total + skippedIds.length) / total) * 100));
  }, [session, questions.length, sessionStats.total, skippedIds.length]);

  const hintText = useMemo(() => {
    if (!currentQuestion) return '';
    return currentQuestion.rubric?.numeric?.formula_hint
      || currentQuestion.blueprint_objective
      || currentQuestion.learning_objective
      || currentQuestion.evidence_excerpt
      || 'Anchor your answer in the concrete implementation details from your own project.';
  }, [currentQuestion]);

  function togglePause() {
    if (paused) {
      if (pauseStartedAtRef.current !== null) pausedAccumMsRef.current += Date.now() - pauseStartedAtRef.current;
      pauseStartedAtRef.current = null;
      if (questionPauseStartedAtRef.current !== null) {
        questionPausedAccumMsRef.current += Date.now() - questionPauseStartedAtRef.current;
        questionPauseStartedAtRef.current = null;
      }
      setPaused(false);
      setQuestionElapsedMs(getQuestionElapsedMs());
    } else {
      pauseStartedAtRef.current = Date.now();
      questionPauseStartedAtRef.current = Date.now();
      setPaused(true);
    }
  }

  function handleSkip() {
    if (evaluation || submitting || paused || !currentQuestion) return;
    setSkippedIds((prev) => prev.includes(currentQuestion.id) ? prev : [...prev, currentQuestion.id]);
    if (currentIndex + 1 < questions.length) {
      setCurrentIndex(currentIndex + 1);
      setSelectedOption(null);
      setTextAnswer('');
      setNumericAnswer('');
      setConfidence(null);
      setHintShown(false);
      setDetailsShown(false);
      startQuestionTimer();
    }
  }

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
        return;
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
    if (!currentQuestion || !session || submitting || evaluation || paused) return;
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
        time_spent_ms: Math.round(getQuestionElapsedMs()),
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
      setSession(prev => prev ? {...prev, question_limit: data.session_stats.total_questions} : prev);
      setSessionStats({
        correct: data.session_stats.correct_answers,
        total: data.session_stats.questions_attempted,
        accuracy: data.session_stats.questions_attempted > 0 ? Math.round((data.session_stats.correct_answers / data.session_stats.questions_attempted) * 100) : 0,
        averageScore: data.session_stats.average_score || 0,
      });
      if (data.report) setReport(data.report);
      else if (session && data.session_stats.is_session_complete && mode === 'project_technical') {
        const saved = await fetch(`/api/sessions/${session.id}/report`, { cache: 'no-store' })
          .then(r => r.ok ? r.json() : null).catch(() => null);
        if (saved?.report) setReport(saved.report);
      }
      if (data.gameplay) {
        setAward(data.gameplay);
        setSessionXp((prev) => prev + (data.gameplay?.xp_gained || 0));
        if (data.gameplay.achievements_unlocked.length > 0) {
          setAchievements((prev) => Array.from(new Set([...prev, ...data.gameplay!.achievements_unlocked])));
        }
      }
      if (data.concepts_improved?.length) setConceptsImproved((prev) => Array.from(new Set([...prev, ...data.concepts_improved!])));
      if (data.concepts_mastered?.length) setConceptsMastered((prev) => Array.from(new Set([...prev, ...data.concepts_mastered!])));
      if (data.recommended_next_challenge) setNextChallenge(data.recommended_next_challenge);
      // The server can promote a queued question or insert a new guided step.
      if (data.next_question) {
        setQuestions((prev) => {
          const next = prev.filter(q => q.id !== data.next_question!.id);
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

  function handleRestartSession() {
    setSessionComplete(false);
    setSession(null);
    setQuestions([]);
    setEvaluation(null);
    setReport(null);
    setAward(null);
    setSessionXp(0);
    setAchievements([]);
    setConceptsImproved([]);
    setConceptsMastered([]);
    setNextChallenge(null);
    setSessionStats({ correct: 0, total: 0, accuracy: 0, averageScore: 0 });
    setCurrentIndex(0);
    setSelectedOption(null);
    setTextAnswer('');
    setNumericAnswer('');
    setConfidence(null);
    setHintShown(false);
    setDetailsShown(false);
    setPaused(false);
    setSkippedIds([]);
    setError('');
    setStreamStage('');
    setLoading(true);
    setRetryNonce((n) => n + 1);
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
      setHintShown(false);
      setDetailsShown(false);
      setEvaluation(null);
      startQuestionTimer();
    } else {
      setSessionComplete(true);
    }
  }

  // Keyboard shortcuts: A–D for MCQ, Enter to submit / advance.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (effectiveSessionComplete || loading || paused || submitting) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (evaluation) {
        if (e.key === 'Enter') { e.preventDefault(); handleNext(); }
        return;
      }
      if (currentQuestion?.response_format === 'multiple_choice') {
        const key = e.key.toLowerCase();
        const map: Record<string, number> = { a:0,b:1,c:2,d:3,'1':0,'2':1,'3':2,'4':3 };
        if (map[key] !== undefined) { e.preventDefault(); setSelectedOption(OPTION_LABELS[map[key]]); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); const cur = selectedOption ? OPTION_LABELS.indexOf(selectedOption) : -1; setSelectedOption(OPTION_LABELS[(cur + 1) % 4]); return; }
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); const cur = selectedOption ? OPTION_LABELS.indexOf(selectedOption) : 0; setSelectedOption(OPTION_LABELS[(cur + 3) % 4]); return; }
      }
      if (e.key === 'Enter') { e.preventDefault(); void handleSubmit(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex flex-col items-center justify-center pt-40 px-6 text-center gap-4">
          <Loader2 className="w-6 h-6 text-neon-green animate-spin" />
          <p className="text-sm text-text-secondary">{streamStage || 'Building your adaptive practice session…'}</p>
        </div>
      </div>
    );
  }

  if (error && (!project || !session || questions.length === 0)) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex flex-col items-center justify-center pt-40 px-6 text-center gap-4">
          <p className="text-danger max-w-md">{error}</p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => { setError(''); setStreamStage(''); setLoading(true); setRetryNonce((n) => n + 1); }}
              className="px-5 py-2.5 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-xl text-sm font-semibold hover:bg-neon-green/20 transition-all inline-flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" /> Retry
            </button>
            <Link href="/dashboard" className="text-neon-green hover:underline text-sm">Back to Dashboard</Link>
          </div>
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
              <h1 className="text-2xl font-bold text-text-primary mb-2">Challenge complete</h1>
              <p className="text-text-secondary mb-8">{project?.title} · {MODE_LABELS[mode]}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
              <div className="bg-surface-2 rounded-xl p-4 text-center"><p className="text-2xl font-bold text-text-primary">{sessionStats.correct}/{sessionStats.total}</p><p className="text-xs text-text-muted mt-1">Correct</p></div>
              <div className="bg-surface-2 rounded-xl p-4 text-center"><p className="text-2xl font-bold text-neon-green">{accuracy}%</p><p className="text-xs text-text-muted mt-1">Accuracy</p></div>
              <div className="bg-surface-2 rounded-xl p-4 text-center"><p className="text-2xl font-bold text-warning-ink">+{sessionXp} XP</p><p className="text-xs text-text-muted mt-1">Earned this run</p></div>
              <div className="bg-surface-2 rounded-xl p-4 text-center"><p className="text-2xl font-bold text-text-primary">{formatTime(elapsedMs)}</p><p className="text-xs text-text-muted mt-1">Time</p></div>
            </div>

            <div className="rounded-xl border border-border bg-surface-2 p-4 mb-6 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-text-muted">Level <b className="text-text-primary">{award?.level || 1}</b> · {award?.xp_total ?? 0} total XP · Best correct streak <b className="text-text-primary">{award?.best_correct_answer_streak ?? 0}</b></span>
              <span className="text-text-muted">Average score <b className="text-text-primary">{avg}</b>/100{skippedIds.length > 0 ? ` · ${skippedIds.length} skipped` : ''}</span>
            </div>

            {(conceptsImproved.length > 0 || conceptsMastered.length > 0 || achievements.length > 0) && (
              <div className="mb-6 space-y-3">
                {conceptsImproved.length > 0 && (
                  <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                    <p className="text-xs font-semibold text-success-ink mb-1.5 flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> Concepts leveled up</p>
                    <p className="text-sm text-text-secondary">{conceptsImproved.join(', ')}</p>
                  </div>
                )}
                {conceptsMastered.length > 0 && (
                  <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-4">
                    <p className="text-xs font-semibold text-accent-ink mb-1.5 flex items-center gap-1.5"><Award className="w-3.5 h-3.5" /> Concepts mastered</p>
                    <p className="text-sm text-text-secondary">{conceptsMastered.join(', ')}</p>
                  </div>
                )}
                {achievements.length > 0 && (
                  <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
                    <p className="text-xs font-semibold text-warning-ink mb-2 flex items-center gap-1.5"><Trophy className="w-3.5 h-3.5" /> Achievements unlocked</p>
                    <div className="flex flex-wrap gap-2">
                      {achievements.map((key) => (
                        <span key={key} className="text-xs px-2.5 py-1 rounded-lg bg-surface-2 border border-border text-text-primary">{ACHIEVEMENTS[key]?.title || key}</span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {nextChallenge && (
              <div className="mb-8 rounded-xl border border-neon-green/20 bg-neon-green/5 p-4 flex items-start gap-3">
                <Target className="w-4 h-4 text-neon-green mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-neon-green mb-0.5">Your next challenge</p>
                  <p className="text-sm text-text-secondary">{nextChallenge}</p>
                </div>
              </div>
            )}

            {report && (
              <div className="mb-8 space-y-4 text-left">
                <div className="bg-surface-2 rounded-xl p-5 border border-border">
                  <h2 className="text-sm font-semibold text-text-primary mb-2">{mode === 'project_technical' ? 'Project Mastery & Technical Report' : 'Mock interview report'}</h2>
                  <p className="text-sm text-text-secondary mb-2">Readiness: <span className="text-neon-green font-medium">{report.readiness.replaceAll('_',' ')}</span> ({report.overall_score}/100) · Accuracy {report.accuracy}% · Max difficulty L{report.difficulty_achieved} · XP +{report.xp_earned}</p>
                  <p className="text-sm text-text-secondary">{report.summary}</p>
                  <p className="mt-2 text-xs text-text-muted">Average response: {formatTime(report.average_response_time_ms)} · Dimension scores are estimates based on graded answers.</p>
                  {report.dimensions && (
                    <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                      {Object.entries(report.dimensions).map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-surface-1 px-2.5 py-1.5 flex items-center justify-between"><span className="text-text-muted">{k.replaceAll('_', ' ')}</span><b className="text-text-primary">{v}</b></div>
                      ))}
                    </div>
                  )}
                  {report.concept_mastery_changes?.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {report.concept_mastery_changes.map((c, i) => (
                        <span key={i} className="text-[11px] px-2 py-0.5 rounded-full bg-surface-1 border border-border text-text-secondary">{c.concept}: {c.before && `${c.before} → `}{c.after}</span>
                      ))}
                    </div>
                  )}
                  {report.recommended_next_challenges?.length > 0 && (
                    <p className="mt-2 text-xs text-text-muted">Recommended next: {report.recommended_next_challenges.slice(0, 2).join('; ')}</p>
                  )}
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="bg-surface-2 rounded-xl p-4 border border-border"><p className="text-xs text-text-muted mb-2">Strengths</p><ul className="text-sm text-text-secondary space-y-1">{report.strengths.slice(0,4).map((s,i)=><li key={i}>• {s}</li>)}</ul></div>
                  <div className="bg-surface-2 rounded-xl p-4 border border-border"><p className="text-xs text-text-muted mb-2">Gaps / next steps</p><ul className="text-sm text-text-secondary space-y-1">{report.gaps.slice(0,4).map((s: string,i: number)=><li key={i}>• {s}</li>)}</ul></div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link href="/history" className="text-sm text-neon-green hover:underline">View History</Link>
              <button onClick={() => router.push(`/projects/${projectId}`)} className="px-5 py-2.5 bg-surface-2 border border-border text-text-primary rounded-xl text-sm font-medium hover:bg-surface-3 transition-all flex items-center gap-2">
                <ArrowLeft className="w-4 h-4" /> Back to Project
              </button>
              <button onClick={handleRestartSession} className="px-5 py-2.5 bg-surface-2 border border-border text-text-primary rounded-xl text-sm font-medium hover:bg-surface-3 transition-all flex items-center gap-2">
                <RotateCcw className="w-4 h-4" /> Practice Again
              </button>
              <Link href="/mastery" className="px-5 py-2.5 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-xl text-sm font-semibold hover:bg-neon-green/20 transition-all">View Mastery →</Link>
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
  const canSubmit = !submitting && !evaluation && !paused && (
    (q?.response_format === 'multiple_choice' && !!selectedOption) ||
    (q?.response_format === 'numerical' && numericAnswer.trim() !== '' && Number.isFinite(Number(numericAnswer))) ||
    ((q?.response_format === 'open_text') && textAnswer.trim().length > 0)
  );
  const level = award?.level || 1;
  const streak = award?.correct_answer_streak || 0;
  const conceptState = award?.mastery_state || 'unseen';

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="max-w-3xl mx-auto px-6 pt-28 pb-16">
        <div className="flex flex-wrap items-center justify-between mb-6 animate-fade-in">
          <Link href={`/projects/${projectId}`} className="inline-flex items-center gap-2 text-sm text-text-muted hover:text-text-primary transition-colors">
            <ArrowLeft className="w-4 h-4" /> {project?.title || 'Project'}
          </Link>
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            <span className="px-2 py-1 rounded-md bg-surface-2 border border-border text-text-secondary">{MODE_LABELS[mode]}</span>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/20 text-warning-ink" title="Your XP and level">
              <Zap className="w-3 h-3" /> {award?.xp_total ?? 0} XP · Lv {level}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface-2 border border-border text-text-secondary" title="Correct-answer streak">
              <Flame className="w-3 h-3 text-warning" /> {streak}
            </span>
            {remainingMs !== null && (
              <span className={cn('inline-flex items-center gap-1 px-2 py-1 rounded-md border', remainingMs < 15000 ? 'text-danger border-red-500/30 bg-red-500/10' : 'text-text-secondary border-border bg-surface-2')}>
                <Clock className="w-3 h-3" /> {formatTime(remainingMs)}
              </span>
            )}
          </div>
        </div>

        <div className="mb-8 animate-fade-in">
          <div className="flex items-center justify-between text-xs text-text-muted mb-2">
            <span>Challenge {Math.min(currentIndex + 1, session?.question_limit || questions.length)} of {session?.question_limit || questions.length}</span>
            <span>{sessionStats.correct} correct · {progressPct}%</span>
          </div>
          <div className="h-1.5 bg-surface-2 rounded-full overflow-hidden">
            <div className="h-full bg-neon-green rounded-full transition-all duration-500" style={{ width: `${progressPct}%` }} />
          </div>
        </div>

        {q && (
          <div className="bg-surface-1 border border-border rounded-2xl p-6 sm:p-8 animate-fade-in [overflow-wrap:anywhere]" key={q.id}>
            <div className="flex items-center gap-2 mb-5 flex-wrap">
              <DifficultyBadge level={q.difficulty} />
              <span className="text-xs px-2 py-0.5 rounded-md bg-neon-green/10 text-neon-green border border-neon-green/20">{q.topic}</span>
              {q.is_remediation && <span className="text-xs px-2 py-0.5 rounded-md bg-amber-500/10 text-warning-ink border border-amber-500/20">Targeted repair · easier</span>}
              <span className={cn('text-xs px-2 py-0.5 rounded-md border', STATE_COLORS[conceptState] || STATE_COLORS.unseen)} title="Concept-specific mastery state">
                {conceptState} · {award?.concept_confidence ?? 0}% confidence
              </span>
              {!evaluation && !paused && (
                <span className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2 py-0.5 text-xs text-text-muted" title="MCQ speed bonus: under 30s +10 XP, 30–60s +5 XP, over 60s +0 XP. Accuracy stays primary.">
                  <Clock className="w-3 h-3" /> {formatTime(questionElapsedMs)} this question
                </span>
              )}
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-2 text-[11px]">
              {(() => {
                const info = provenanceInfo(q);
                return (
                  <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium ${info.tone}`}>
                    <ShieldCheck className="w-3 h-3" /> {info.label}
                    {info.detail && <span className="opacity-80">· {info.detail}</span>}
                  </span>
                );
              })()}
              {q.concept_id && (
                <span className="rounded-md border border-border bg-surface-2 px-2 py-0.5 text-text-muted">
                  Concept: {q.concept_id.replace(/^topic:/, '').replaceAll('_', ' ')}
                </span>
              )}
            </div>

            <h2 className="text-lg font-semibold text-text-primary leading-relaxed mb-6">{q.question_text}</h2>
            {mode === 'project_technical' && q.generation_source === 'deterministic_fallback' && (
              <p className="mb-3 text-xs text-text-muted">{q.is_remediation ? 'Guided practice' : 'Built-in project exercise'} · {q.source_reference}</p>
            )}
            {q.generation_source === 'ai' && q.generation_model && <p className="mb-3 text-xs text-text-muted">AI · {q.generation_model}</p>}
            {q.repo_commit_sha && q.evidence_excerpt && (evaluation || !showOptions) && (
              <details className="mb-4 text-xs text-text-secondary" open={!showOptions}>
                <summary className="cursor-pointer">Source · {q.source_reference}</summary>
                <pre className="mt-2 whitespace-pre-wrap">{q.evidence_excerpt}</pre>
              </details>
            )}

            {showOptions && (
              <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Answer options">
                {q.options!.map((option, i) => {
                  const label = OPTION_LABELS[i];
                  const isSelected = selectedOption === label;
                  const showResult = !!evaluation;
                  const isCorrectOption = evaluation?.correct_option === label;
                  const isWrongSelection = showResult && isSelected && !isCorrectOption;
                  return (
                    <button key={label} type="button" aria-pressed={isSelected} aria-label={`Option ${label}`} onClick={() => !evaluation && !paused && !submitting && setSelectedOption(label)} disabled={!!evaluation || paused || submitting}
                      className={cn(
                        'w-full text-left p-4 rounded-xl border-2 transition-all duration-200 flex items-start gap-3 min-h-[84px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neon-green/60',
                        !showResult && isSelected && 'border-neon-green/60 bg-neon-green/10 shadow-[0_0_0_1px_rgba(74,222,128,0.35)]',
                        !showResult && !isSelected && 'border-border bg-surface-2 hover:border-border-bright hover:bg-surface-3',
                        showResult && isCorrectOption && 'border-neon-green bg-neon-green/10',
                        showResult && isWrongSelection && 'border-red-500 bg-red-500/10',
                        showResult && !isCorrectOption && !isWrongSelection && 'border-border bg-surface-2 opacity-60',
                        (evaluation || paused || submitting) && 'cursor-default'
                      )}>
                      <span className={cn('flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold border',
                        !showResult && isSelected && 'bg-neon-green/20 text-neon-green border-neon-green/50',
                        !showResult && !isSelected && 'bg-surface-3 text-text-muted border-border',
                        showResult && isCorrectOption && 'bg-neon-green/20 text-neon-green border-neon-green/50',
                        showResult && isWrongSelection && 'bg-red-500/20 text-danger border-red-500/50',
                        showResult && !isCorrectOption && !isWrongSelection && 'bg-surface-3 text-text-muted border-border'
                      )}>
                        {showResult && isCorrectOption ? <CheckCircle2 className="w-4 h-4" /> : showResult && isWrongSelection ? <XCircle className="w-4 h-4" /> : label}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className={cn('block text-sm leading-relaxed pt-0.5', showResult && isCorrectOption ? 'text-neon-green' : showResult && isWrongSelection ? 'text-danger' : 'text-text-secondary')}>{option}</span>
                        {!showResult && isSelected && <span className="mt-1 inline-block text-[10px] font-semibold uppercase tracking-wide text-neon-green">Selected</span>}
                        {showResult && isCorrectOption && <span className="mt-1 inline-block text-[10px] font-semibold uppercase tracking-wide text-neon-green">Correct answer</span>}
                        {showResult && isWrongSelection && <span className="mt-1 inline-block text-[10px] font-semibold uppercase tracking-wide text-danger">Your answer</span>}
                      </span>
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
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-text-muted mb-2">Your answer</label>
                    <textarea value={textAnswer} onChange={(e) => setTextAnswer(e.target.value)} rows={5}
                      className="w-full bg-surface-2 border border-border rounded-xl px-4 py-3 text-sm text-text-primary outline-none focus:border-neon-green/40 resize-y"
                      placeholder="Be specific. Reference the actual project decisions, numbers, and trade-offs." />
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

            {hintShown && !evaluation && (
              <div className="mt-4 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3.5 flex items-start gap-2.5">
                <Lightbulb className="w-4 h-4 text-info-ink mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-info-ink mb-0.5">Hint</p>
                  <p className="text-sm text-text-secondary">{hintText}</p>
                </div>
              </div>
            )}

            {streamStage && submitting && (
              <p className="mt-4 text-xs text-text-muted flex items-center gap-2" role="status" aria-live="polite">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> {streamStage}
              </p>
            )}

            {error && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm text-danger">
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
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {!hintShown && (
                    <button type="button" onClick={() => setHintShown(true)} disabled={paused || submitting}
                      className="px-3 py-2 rounded-xl border border-border bg-surface-2 text-xs text-text-muted hover:text-text-primary hover:bg-surface-3 transition-colors inline-flex items-center gap-1.5 disabled:opacity-40">
                      <Lightbulb className="w-3.5 h-3.5" /> Hint
                    </button>
                  )}
                  <button type="button" onClick={handleSkip} disabled={fileInterview || paused || submitting || currentIndex + 1 >= questions.length}
                    className="px-3 py-2 rounded-xl border border-border bg-surface-2 text-xs text-text-muted hover:text-text-primary hover:bg-surface-3 transition-colors inline-flex items-center gap-1.5 disabled:opacity-40">
                    <SkipForward className="w-3.5 h-3.5" /> Skip
                  </button>
                  <button type="button" onClick={togglePause}
                    className="px-3 py-2 rounded-xl border border-border bg-surface-2 text-xs text-text-muted hover:text-text-primary hover:bg-surface-3 transition-colors inline-flex items-center gap-1.5">
                    {paused ? <><Play className="w-3.5 h-3.5" /> Resume</> : <><Pause className="w-3.5 h-3.5" /> Pause</>}
                  </button>
                </div>
                <button type="button" onClick={() => void handleSubmit()} disabled={!canSubmit}
                  className="px-6 py-2.5 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-xl text-sm font-semibold hover:bg-neon-green/20 transition-all disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-2">
                  {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Evaluating...</> : 'Submit Answer'}
                </button>
              </div>
            )}

            {paused && !evaluation && (
              <div className="mt-5 rounded-xl border border-border bg-surface-2/80 p-5 text-center">
                <p className="text-sm font-semibold text-text-primary">Session paused</p>
                <p className="text-xs text-text-muted mt-1">Your progress is saved. Resume when you&apos;re ready.</p>
                <button type="button" onClick={togglePause} className="mt-3 px-5 py-2 rounded-xl bg-neon-green/10 text-neon-green border border-neon-green/30 text-xs font-semibold inline-flex items-center gap-1.5">
                  <Play className="w-3.5 h-3.5" /> Resume challenge
                </button>
              </div>
            )}

            {evaluation && evalResult && (
              <div className="mt-6 space-y-4 animate-fade-in">
                <div className={cn('p-4 rounded-xl border', isCorrect ? 'bg-neon-green/5 border-neon-green/20' : 'bg-red-500/5 border-red-500/20')}>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                    <p className={cn('text-sm font-semibold', isCorrect ? 'text-neon-green' : 'text-danger')}>
                      {isCorrect ? 'Correct' : 'Gap detected'} · {evalResult.score}/100
                    </p>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/20 text-warning-ink">
                        <Zap className="w-3 h-3" /> +{evaluation.gameplay?.xp_gained ?? 0} XP
                      </span>
                      <span className="text-text-muted">{evaluation.gameplay?.achievements_unlocked?.length ? `${evaluation.gameplay.achievements_unlocked.length} achievement${evaluation.gameplay.achievements_unlocked.length > 1 ? 's' : ''} unlocked` : evalResult.evaluation_source === 'ai' ? 'AI eval' : 'Deterministic eval'}</span>
                    </div>
                  </div>
                  <p className="text-sm text-text-secondary leading-relaxed">{evaluation.explanation}</p>
                </div>

                {evaluation.gameplay && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]" aria-label="XP breakdown">
                    <div className="rounded-lg border border-border bg-surface-1 p-2"><p className="text-text-muted">Base XP</p><p className="font-semibold text-text-primary">+{evaluation.gameplay.base_xp ?? Math.max(0, (evaluation.gameplay.xp_gained || 0) - (evaluation.gameplay.speed_bonus_xp || 0))}</p></div>
                    <div className="rounded-lg border border-border bg-surface-1 p-2"><p className="text-text-muted">Speed bonus</p><p className="font-semibold text-warning-ink">+{evaluation.gameplay.speed_bonus_xp ?? 0}</p></div>
                    <div className="rounded-lg border border-border bg-surface-1 p-2"><p className="text-text-muted">Total XP</p><p className="font-semibold text-neon-green">+{evaluation.gameplay.xp_gained ?? 0}</p></div>
                    <div className="rounded-lg border border-border bg-surface-1 p-2"><p className="text-text-muted">Response time</p><p className="font-semibold text-text-primary">{evaluation.gameplay.response_time_ms != null ? `${(evaluation.gameplay.response_time_ms / 1000).toFixed(1)}s` : '—'}</p></div>
                  </div>
                )}

                {evaluation.gameplay?.reason && (
                  <div className="rounded-xl border border-border bg-surface-2 p-4 flex items-start gap-3">
                    <Brain className="w-4 h-4 text-neon-green mt-0.5 shrink-0" />
                    <div>
                      <p className="text-xs text-text-muted mb-0.5">Adaptive engine · {evaluation.gameplay.direction}</p>
                      <p className="text-sm text-text-secondary">{evaluation.gameplay.reason}</p>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button type="button" onClick={() => setDetailsShown((v) => !v)}
                    className="text-xs text-text-muted hover:text-text-primary inline-flex items-center gap-1.5">
                    {detailsShown ? <><ChevronUp className="w-3.5 h-3.5" /> Hide detailed breakdown</> : <><ChevronDown className="w-3.5 h-3.5" /> Show detailed breakdown</>}
                  </button>
                  <button onClick={handleNext} className="px-6 py-2.5 bg-neon-green/10 text-neon-green border border-neon-green/30 rounded-xl text-sm font-semibold hover:bg-neon-green/20 transition-all flex items-center gap-2">
                    {evaluation.session_stats.is_session_complete ? 'View Results' : evaluation.follow_up ? 'Repair the gap' : 'Next Challenge'} <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                {detailsShown && (
                  <div className="space-y-4 pt-2">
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
                        <Target className="w-4 h-4 text-neon-green mt-0.5" />
                        <div>
                          <p className="text-xs text-text-muted mb-1">Difficulty adjustment · {evaluation.difficulty_update.direction}</p>
                          <p className="text-sm text-text-secondary">{evaluation.difficulty_update.reason}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        <p className="mt-4 text-center text-[11px] text-text-muted">
          {LEVEL_NAMES[q?.difficulty || 1]} level · Press A–D / 1–4 or arrow keys to pick an option, Enter to submit{isTimed ? '' : ' · Untimed challenge'}
        </p>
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
