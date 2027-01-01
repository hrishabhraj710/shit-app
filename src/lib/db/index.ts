import { getAdminFirestore } from '@/lib/firebase/server';
import { readPrivate, savePrivate, collision, namespace, sharedStore as isBlobConfigured } from './private-store';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  AnswerAttempt,
  ConceptMap,
  DashboardMetrics,
  InterviewMode,
  MasteryProfile,
  MockInterviewReport,
  MockPhase,
  PracticeSession,
  Profile,
  Project,
  Question,
  QuestionBlueprintItem,
  Resume,
  SubmitAnswerPayload,
  SubmitAnswerResponse,
  TopicMastery,
  UploadJob,
  UserStreak,
  WorkspaceState,
  HistoryPage,
  SessionSummary,
  AIResumeAnalysisResult,
  GitHubConnection,
  GitHubRepoSnapshot,
  ConceptProgress,
  GameplayState,
} from '@/types';
import { evaluateTopicPerformance, calculateStreakUpdate } from '@/lib/adaptive-engine/rules';
import { buildMasteryProfile, summarizeSessions } from '@/lib/adaptive-engine/mastery';
import {
  applyGameplayAnswer,
  emptyGameplay,
  normalizeGameplay,
  recommendNextChallenge,
  XP_PER_LEVEL,
} from '@/lib/adaptive-engine/gameplay';
import { getOrBuildConceptMap, projectFingerprint } from '@/lib/ai/resume-intelligence';
import { redactRepoText } from '@/lib/github/scanner';
import { buildQuestionBlueprint, buildRemediationBlueprintItem } from '@/lib/ai/question-blueprint';
import {
  buildFallbackQuestion,
  draftToQuestion,
  generateQuestionBatch,
  getProjectTopics,
  resolvePhase,
} from '@/lib/ai/question-generator';
import { coaching, evaluateCandidate, usesFiles } from '@/lib/ai/project-interview';
import { evaluateResponse } from '@/lib/ai/evaluator';
import { generateMockInterviewReport } from '@/lib/ai/report';
import { getModeConfig } from '@/lib/interview/modes';
import { toExtractedContent, type GroundedProjectDraft } from '@/lib/ai/resume-analyzer';

const WORKSPACE_VERSION = 2 as const;
const BLOB_PREFIX = `${namespace}/workspaces/v2`;
const LOCAL_ROOT = path.join(process.cwd(), '.data', 'workspaces');

interface StoreGlobals {
  __shit_workspaces?: Map<string, WorkspaceState>;
}

const g = globalThis as unknown as StoreGlobals;
if (!g.__shit_workspaces) g.__shit_workspaces = new Map();
const memoryWorkspaces = g.__shit_workspaces;

function nowIso(): string {
  return new Date().toISOString();
}

function todayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function id(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}

function workspacePath(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'user';
  return `${BLOB_PREFIX}/${safe}.json`;
}

function localWorkspacePath(userId: string): string {
  const safe = userId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'user';
  return path.join(LOCAL_ROOT, `${safe}.json`);
}

function defaultStreak(userId: string): UserStreak {
  return {
    id: `streak-${userId}`,
    user_id: userId,
    current_streak: 0,
    longest_streak: 0,
    last_activity_date: null,
    updated_at: nowIso(),
  };
}

function defaultProfile(userId: string, partial?: Partial<Profile>): Profile {
  const now = nowIso();
  return {
    id: userId,
    full_name: partial?.full_name?.trim() || (userId.startsWith('demo-') ? 'Demo Candidate' : 'Candidate'),
    email: partial?.email,
    avatar_url: partial?.avatar_url || '',
    created_at: partial?.created_at || now,
    updated_at: now,
  };
}

function emptyWorkspace(userId: string, profile?: Partial<Profile>): WorkspaceState {
  const now = nowIso();
  return {
    version: WORKSPACE_VERSION,
    profile: defaultProfile(userId, profile),
    resumes: [],
    projects: [],
    files: [],
    sessions: [],
    questions: {},
    attempts: [],
    topicMasteries: [],
    streaks: defaultStreak(userId),
    uploadJobs: [],
    daily_stats: {},
    conceptMaps: {},
    gameplay: emptyGameplay(now),
    githubConnection: null,
    githubSnapshots: {},
    githubJobs: [],
    created_at: now,
    updated_at: now,
  };
}

async function ensureLocalDir(): Promise<void> {
  await fs.mkdir(LOCAL_ROOT, { recursive: true });
}

function normalizeWorkspace(raw: WorkspaceState | null | undefined, userId: string): WorkspaceState {
  if (!raw || typeof raw !== 'object') return emptyWorkspace(userId);
  const base = emptyWorkspace(userId, raw.profile);
  return {
    ...base,
    ...raw,
    version: WORKSPACE_VERSION,
    profile: { ...base.profile, ...(raw.profile || {}), id: userId },
    resumes: Array.isArray(raw.resumes) ? raw.resumes : [],
    projects: Array.isArray(raw.projects) ? raw.projects : [],
    files: Array.isArray(raw.files) ? raw.files : [],
    sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
    questions: raw.questions && typeof raw.questions === 'object' ? raw.questions : {},
    attempts: Array.isArray(raw.attempts) ? raw.attempts : [],
    topicMasteries: Array.isArray(raw.topicMasteries) ? raw.topicMasteries : [],
    streaks: raw.streaks ? { ...base.streaks, ...raw.streaks, user_id: userId } : base.streaks,
    uploadJobs: Array.isArray(raw.uploadJobs) ? raw.uploadJobs : [],
    daily_stats: raw.daily_stats && typeof raw.daily_stats === 'object' ? raw.daily_stats : {},
    conceptMaps: raw.conceptMaps && typeof raw.conceptMaps === 'object' ? raw.conceptMaps : {},
    gameplay: normalizeGameplay(raw.gameplay),
    githubConnection: raw.githubConnection ?? null,
    githubSnapshots: raw.githubSnapshots && typeof raw.githubSnapshots === 'object' ? raw.githubSnapshots : {},
    githubJobs: Array.isArray(raw.githubJobs) ? raw.githubJobs : [],
    created_at: raw.created_at || base.created_at,
    updated_at: raw.updated_at || base.updated_at,
  };
}
async function readWorkspaceFromBlob(userId: string) {
  const stored = await readPrivate<WorkspaceState>(workspacePath(userId));
  if (stored && stored.value.profile?.id !== userId) throw new Error('Workspace unavailable');
  return { state: normalizeWorkspace(stored?.value, userId), etag: stored?.etag };
}

async function readWorkspaceFromDisk(userId: string): Promise<WorkspaceState | null> {
  try {
    const raw = await fs.readFile(localWorkspacePath(userId), 'utf8');
    return normalizeWorkspace(JSON.parse(raw) as WorkspaceState, userId);
  } catch {
    return null;
  }
}

async function writeWorkspaceToDisk(userId: string, state: WorkspaceState): Promise<void> {
  await ensureLocalDir();
  const file = localWorkspacePath(userId);
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state), 'utf8');
  await fs.rename(tmp, file);
}

async function readWorkspaceFromFirestoreLegacy(userId: string): Promise<WorkspaceState | null> {
  const db = await getAdminFirestore();
  if (!db) return null;
  try {
    const userRef = db.collection('users').doc(userId);
    const [profileSnap, resumesSnap, projectsSnap, streakSnap] = await Promise.all([
      userRef.get(),
      userRef.collection('resumes').get(),
      userRef.collection('projects').get(),
      userRef.collection('streaks').doc('current').get(),
    ]);
    if (!profileSnap.exists && resumesSnap.empty && projectsSnap.empty) return null;

    const state = emptyWorkspace(userId, profileSnap.exists ? (profileSnap.data() as Partial<Profile>) : undefined);
    state.resumes = resumesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Resume, 'id'>) }));
    state.projects = projectsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Project, 'id'>) }));
    if (streakSnap.exists) state.streaks = { ...state.streaks, ...(streakSnap.data() as UserStreak), user_id: userId };

    // Best-effort load of nested subcollections (sessions/questions/attempts/topicMastery).
    for (const project of state.projects) {
      const projectRef = userRef.collection('projects').doc(project.id);
      const [sessionsSnap, questionsSnap, attemptsSnap, tmSnap] = await Promise.all([
        projectRef.collection('sessions').get(),
        projectRef.collection('questions').get(),
        projectRef.collection('attempts').get(),
        projectRef.collection('topicMastery').get(),
      ]);
      for (const d of sessionsSnap.docs) state.sessions.push({ id: d.id, ...(d.data() as Omit<PracticeSession, 'id'>) });
      for (const d of questionsSnap.docs) {
        const q = { id: d.id, ...(d.data() as Omit<Question, 'id'>) } as Question;
        state.questions[q.id] = q;
      }
      for (const d of attemptsSnap.docs) state.attempts.push({ id: d.id, ...(d.data() as Omit<AnswerAttempt, 'id'>) });
      for (const d of tmSnap.docs) state.topicMasteries.push({ id: d.id, ...(d.data() as Omit<TopicMastery, 'id'>) });
    }
    state.updated_at = nowIso();
    return normalizeWorkspace(state, userId);
  } catch (err) {
    console.warn('[workspace] Firestore legacy read failed:', err);
    return null;
  }
}

async function loadWorkspace(userId: string): Promise<WorkspaceState> {
  if (isBlobConfigured()) return (await readWorkspaceFromBlob(userId)).state;
  if (process.env.VERCEL) throw new Error('Durable storage required');

  const mem = memoryWorkspaces.get(userId);
  if (mem) return normalizeWorkspace(mem, userId);

  const fromFirestore = await readWorkspaceFromFirestoreLegacy(userId);
  if (fromFirestore) {
    memoryWorkspaces.set(userId, fromFirestore);
    // Persist imported state to durable blob so future reads don't depend on Firestore.
    await writeWorkspace(userId, fromFirestore);
    return fromFirestore;
  }

  const fromDisk = await readWorkspaceFromDisk(userId);
  if (fromDisk) {
    memoryWorkspaces.set(userId, fromDisk);
    return fromDisk;
  }

  const fresh = emptyWorkspace(userId);
  memoryWorkspaces.set(userId, fresh);
  // Don't eagerly create blob files for unknown users; first real mutation will persist.
  return fresh;
}

async function writeWorkspace(userId: string, state: WorkspaceState): Promise<void> {
  state.updated_at = nowIso();
  if (isBlobConfigured() || process.env.VERCEL) throw new Error('Transactional write required');
  await writeWorkspaceToDisk(userId, state);
  memoryWorkspaces.set(userId, state);
}

async function mutateWorkspace<T>(
  userId: string,
  mutator: (state: WorkspaceState) => T | Promise<T>
): Promise<T> {
  if (isBlobConfigured()) {
    // Each read carries its own ETag. Replay only pure workspace changes on a conflict.
    let epoch: string | undefined;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { state, etag } = await readWorkspaceFromBlob(userId);
      if (epoch && epoch !== state.created_at) throw new Error('Workspace changed');
      if (etag) epoch = state.created_at;
      const result = await mutator(state);
      state.updated_at = nowIso();
      try {
        await savePrivate(workspacePath(userId), state, etag);
        return result;
      } catch (e) {
        if (!collision(e)) throw new Error('Workspace save unavailable');
      }
    }
    throw new Error('Concurrent update. Retry.');
  }
  // Serialize mutations per user within this runtime instance.
  const key = `__shit_lock_${userId}`;
  const locks = (globalThis as unknown as Record<string, Promise<unknown>>);
  const prev = (locks[key] as Promise<void> | undefined) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = prev.then(() => current);
  locks[key] = queued;
  await prev.catch(() => undefined);
  try {
    const state = await loadWorkspace(userId);
    const result = await mutator(state);
    await writeWorkspace(userId, state);
    return result;
  } finally {
    release();
    if (locks[key] === queued) delete locks[key];
  }
}
function getSessionQuestions(state: WorkspaceState, sessionId: string): Question[] {
  return Object.values(state.questions)
    .filter((q) => q.session_id === sessionId)
    .sort((a, b) => a.order_index - b.order_index);
}

function getProjectAttempts(state: WorkspaceState, projectId: string): AnswerAttempt[] {
  return state.attempts.filter((a) => a.project_id === projectId);
}

function getSessionAttempts(state: WorkspaceState, sessionId: string): AnswerAttempt[] {
  return state.attempts.filter((a) => a.session_id === sessionId);
}

/**
 * Replays deterministic gameplay progression over the project's chronological attempts so the
 * persisted report shows real before/after concept mastery states (never one-shot labels).
 */
function replaySessionConceptProgress(
  state: WorkspaceState,
  project: Project,
  session: PracticeSession,
  sessionAttempts: AnswerAttempt[]
): { before: Record<string, ConceptProgress>; after: Record<string, ConceptProgress>; labels: Record<string, string>; keys: string[] } {
  const sessionIds = new Set(sessionAttempts.map((a) => a.id));
  const isThisSession = (a: AnswerAttempt) => sessionIds.has(a.id) || a.session_id === session.id;
  const projectAttempts = state.attempts
    .filter((a) => a.user_id === session.user_id && a.project_id === project.id)
    .map((a, idx) => ({ a, idx }))
    .sort((x, y) => new Date(x.a.answered_at).getTime() - new Date(y.a.answered_at).getTime() || x.idx - y.idx);

  const labels: Record<string, string> = {};
  const conceptMap = state.conceptMaps?.[project.id];
  const keyFor = (a: AnswerAttempt): { key: string; label: string; question?: Question } => {
    const q = state.questions[a.question_id];
    const topicLabel = a.topic || q?.topic || project.title;
    const blueprintConceptId = q ? state.sessions.find(s => s.id === a.session_id)?.blueprint?.items.find((it) => it.order_index === q.order_index)?.concept_id : undefined;
    const key = q?.concept_id || blueprintConceptId || `topic:${topicLabel.toLowerCase()}`;
    const nodeLabel = conceptMap?.concepts.find((n) => n.id === key)?.concept;
    return { key, label: nodeLabel || topicLabel, question: q };
  };

  const thisSessionKeys: string[] = [];
  for (const a of sessionAttempts) {
    const { key, label } = keyFor(a);
    labels[key] = label;
    if (!thisSessionKeys.includes(key)) thisSessionKeys.push(key);
  }

  let game: GameplayState = emptyGameplay(session.started_at || nowIso());
  let before: Record<string, ConceptProgress> | null = null;
  let historyCorrect = 0;
  let historyTotal = 0;

  for (const { a } of projectAttempts) {
    if (session.completed_at && a.answered_at > session.completed_at) break;
    if (!before && isThisSession(a)) {
      before = { ...game.concepts };
    }
    const { key, label, question: q } = keyFor(a);
    if (!labels[key]) labels[key] = label;
    const score = typeof a.score === 'number' ? a.score : (a.is_correct ? 100 : 0);
    const evaluation: NonNullable<AnswerAttempt['evaluation']> = a.evaluation || {
      score,
      is_correct: a.is_correct || score >= 65,
      verdict: (a.is_correct || score >= 65) ? 'adequate' : 'incorrect',
      correct_points: [],
      incorrect_points: [],
      missing_concepts: [],
      ideal_answer: '',
      concept_to_revise: '',
      next_recommended_question: '',
      evaluation_source: 'deterministic_fallback',
      rubric_version: 'replay',
      evaluated_at: a.answered_at,
      dimension_scores: {
        technical_correctness: score, conceptual_understanding: score, depth: score, practical_applicability: score,
        quantitative_accuracy: score, reasoning_quality: score, completeness: score, clarity: score,
      },
    };
    const questionForGame: Question = q || {
      id: a.question_id,
      user_id: a.user_id,
      project_id: project.id,
      session_id: a.session_id,
      question_text: '',
      options: [],
      explanation: '',
      topic: a.topic,
      difficulty: a.difficulty_at_attempt || 1,
      question_type: a.question_type || 'multiple_choice',
      order_index: 0,
      created_at: a.answered_at,
    };
    game = applyGameplayAnswer(
      {
        game,
        projectId: project.id,
        conceptId: key,
        topic: a.topic || q?.topic || topicFallback(a),
        question: questionForGame,
        evaluation,
        difficultyAfter: a.difficulty_after ?? a.difficulty_at_attempt ?? questionForGame.difficulty ?? 1,
        timeSpentMs: a.response_time_ms ?? a.time_spent_ms,
        now: a.answered_at,
      },
      { historyCorrect, historyTotal }
    ).game;
    historyTotal += 1;
    if (a.is_correct || score >= 65) historyCorrect += 1;
  }

  if (!before) before = { ...game.concepts };
  return {
    before,
    after: { ...game.concepts },
    labels,
    keys: thisSessionKeys.length > 0 ? thisSessionKeys : Object.keys(game.concepts),
  };
}

function topicFallback(a: AnswerAttempt): string {
  return a.topic || 'Project';
}

function computeProjectStats(state: WorkspaceState, project: Project): Project {
  const attempts = getProjectAttempts(state, project.id);
  const questionsAttempted = attempts.length;
  const correctCount = attempts.filter((a) => a.is_correct).length;
  const accuracyRate = questionsAttempted > 0 ? Math.round((correctCount / questionsAttempted) * 100) : 0;
  const averageScore =
    questionsAttempted > 0
      ? Math.round(attempts.reduce((sum, a) => sum + (typeof a.score === 'number' ? a.score : a.is_correct ? 100 : 0), 0) / questionsAttempted)
      : 0;
  const last = [...attempts].sort((a, b) => new Date(b.answered_at).getTime() - new Date(a.answered_at).getTime())[0];
  const topicCount = new Set(getProjectTopics(project)).size;
  return {
    ...project,
    questions_attempted: questionsAttempted,
    accuracy_rate: accuracyRate,
    average_score: averageScore,
    last_practiced_at: last?.answered_at || null,
    topic_count: topicCount,
  };
}

function findUnansweredQuestions(state: WorkspaceState, sessionId: string): Question[] {
  const answered = new Set(getSessionAttempts(state, sessionId).map((a) => a.question_id));
  return getSessionQuestions(state, sessionId).filter((q) => !answered.has(q.id));
}

function buildFallbackForTopic(params: {
  state: WorkspaceState;
  project: Project;
  session: PracticeSession;
  topic: string;
  difficulty: number;
  orderIndex: number;
  phase: MockPhase | null;
  previousAttempt?: { question: Question; attempt: AnswerAttempt } | null;
  blueprint?: QuestionBlueprintItem | null;
  conceptMap?: ConceptMap | null;
  followUpDepth?: number;
}): Question {
  const { state, project, session, topic, difficulty, orderIndex, phase, previousAttempt } = params;
  const history = Object.values(state.questions)
    .filter((q) => q.project_id === project.id)
    .map((q) => q.question_text);
  const recentAttempts = getSessionAttempts(state, session.id).slice(-5);
  const draft = buildFallbackQuestion({
    project,
    mode: session.mode || 'adaptive',
    questionIndex: orderIndex - 1,
    totalQuestions: session.question_limit || 10,
    targetTopic: topic,
    targetDifficulty: difficulty,
    phase,
    previousAttempt: previousAttempt
      ? {
          question: previousAttempt.question,
          response: previousAttempt.attempt.response || { selected_option: previousAttempt.attempt.selected_option || undefined },
          evaluation: previousAttempt.attempt.evaluation || {
            score: previousAttempt.attempt.score ?? (previousAttempt.attempt.is_correct ? 100 : 0),
            is_correct: previousAttempt.attempt.is_correct,
            verdict: previousAttempt.attempt.is_correct ? 'strong' : 'incorrect',
            dimension_scores: {
              technical_correctness: previousAttempt.attempt.is_correct ? 100 : 0,
              conceptual_understanding: previousAttempt.attempt.is_correct ? 90 : 20,
              depth: previousAttempt.attempt.is_correct ? 80 : 10,
              practical_applicability: previousAttempt.attempt.is_correct ? 85 : 10,
              quantitative_accuracy: previousAttempt.attempt.is_correct ? 90 : 20,
              reasoning_quality: previousAttempt.attempt.is_correct ? 85 : 10,
              completeness: previousAttempt.attempt.is_correct ? 90 : 10,
              clarity: previousAttempt.attempt.is_correct ? 90 : 40,
            },
            correct_points: [],
            missing_concepts: [],
            incorrect_points: [],
            ideal_answer: previousAttempt.question.explanation,
            concept_to_revise: previousAttempt.question.topic,
            next_recommended_question: '',
            evaluation_source: 'deterministic_fallback',
            rubric_version: 'v2.0',
            evaluated_at: nowIso(),
          },
        }
      : null,
    history,
    recentAttempts,
    coveredClaims: session.covered_claims || [],
    followUpDepth: params.followUpDepth ?? (session.follow_up_depth || 0),
    parentQuestionId: previousAttempt?.question.id || null,
    blueprint: params.blueprint || null,
    conceptMap: params.conceptMap || null,
    seed: `${session.id}:${orderIndex}:${topic}:${difficulty}:${params.blueprint?.remediation_for || 'plan'}`,
  });
  return draftToQuestion(draft, {
    id: id('q'),
    userId: session.user_id,
    projectId: session.project_id,
    sessionId: session.id,
    orderIndex,
  });
}

function capArray<T>(arr: T[], max: number): T[] {
  if (arr.length <= max) return arr;
  return arr.slice(arr.length - max);
}
export class DataRepository {
  static async generationFailed(userId:string, projectId:string){
    await mutateWorkspace(userId,state=>{
      if(state.projects.some(p=>p.id===projectId&&p.user_id===userId)&&state.usage)state.usage.failures++;
    });
  }
  static async quickQuiz<T>(
    userId: string,
    readOnly: boolean,
    fn: (book: NonNullable<WorkspaceState['quickQuiz']>, resume: Resume | undefined, epoch: string) => T,
    mark: (name: string) => void
  ) {
    if (!isBlobConfigured() && (process.env.VERCEL || process.env.FIREBASE_SERVICE_ACCOUNT_KEY)) {
      throw new Error('Unsupported quiz store');
    }
    const run = (state: WorkspaceState) => {
      mark('read');
      const book = structuredClone(state.quickQuiz ?? {});
      const result = fn(book, state.resumes.find(r => r.user_id === userId), state.created_at);
      mark('plan');
      if (!readOnly) {
        if (state.usage?.deleted) throw new Error('Workspace deleted');
        state.quickQuiz = book;
      }
      return result;
    };
    if (readOnly) return run(await loadWorkspace(userId));
    const result = await mutateWorkspace(userId, run);
    mark('write');
    return result;
  }
  static async getResumes(userId: string): Promise<Resume[]> {
    const state = await loadWorkspace(userId);
    return state.resumes
      .filter((r) => r.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((r) => ({
        ...r,
        // Never send full resume text to the browser; metadata is enough for the dashboard.
        extracted_text: '',
      }));
  }

  static async getUserProfile(userId: string): Promise<Profile> {
    const state = await loadWorkspace(userId);
    return state.profile;
  }

  static async upsertUserProfile(userId: string, data: Partial<Profile>): Promise<Profile> {
    return mutateWorkspace(userId, (state) => {
      const now = nowIso();
      if (data.email) {
        const day=now.slice(0,10);
        const prior=state.usage;
        state.usage={firstDay:prior?.firstDay??day,lastDay:day,returned:!!prior&&!prior.deleted,failures:prior?.failures??0};
      }
      state.profile = {
        ...state.profile,
        ...data,
        id: userId,
        full_name: (data.full_name || state.profile.full_name || 'Candidate').trim(),
        email: data.email ?? state.profile.email,
        avatar_url: data.avatar_url ?? state.profile.avatar_url ?? '',
        created_at: state.profile.created_at || now,
        updated_at: now,
      };
      return state.profile;
    });
  }

  static async saveResumeAndProjects(
    userId: string,
    resumeData: { fileName: string; text: string; storagePath: string },
    analysis: AIResumeAnalysisResult | { projects: GroundedProjectDraft[]; analysis_source?: string },
    files: Array<{ fileName: string; text: string; storagePath: string; fileType: string }>
  ): Promise<{ resumeId: string; projectIds: string[] }> {
    return mutateWorkspace(userId, (state) => {
      const createdAt = nowIso();
      const resumeId = id('resume');
      const resumeRecord: Resume = {
        id: resumeId,
        user_id: userId,
        file_name: resumeData.fileName,
        storage_path: resumeData.storagePath,
        extracted_text: resumeData.text.slice(0, 50000),
        analysis_status: 'completed',
        created_at: createdAt,
      };
      state.resumes.unshift(resumeRecord);
      if(state.quickQuiz)state.quickQuiz={counts:state.quickQuiz.counts,acquisition:state.quickQuiz.acquisition};

      const rawProjects = Array.isArray((analysis as { projects?: unknown[] }).projects) ? ((analysis as { projects: unknown[] }).projects) : [];
      const projectIds: string[] = [];

      for (const raw of rawProjects as Array<Record<string, unknown>>) {
        const p = raw as unknown as GroundedProjectDraft & Record<string, unknown>;
        const projectId = id('proj');
        projectIds.push(projectId);
        const metadata: Project['project_metadata'] = ((p as { metadata?: Project['project_metadata'] }).metadata as Project['project_metadata'] | undefined) || ({
          raw_bullet_points: p.implementation_details || [],
          associated_file_names: ((p as Record<string, unknown>).associated_file_names as string[] | undefined) || [],
          explicit_resume_claims: p.quantitative_claims || [],
          supported_by_docs: [],
          inferred_by_ai: [],
          unverified_points: [],
          claim_assessments: (((p as Record<string, unknown>).claim_assessments as unknown[]) || []) as unknown as Project['project_metadata']['claim_assessments'],
          document_excerpts: [],
          analysis_source: (analysis as { analysis_source?: string }).analysis_source,
        } as Project['project_metadata']);
        const project: Project = {
          id: projectId,
          user_id: userId,
          resume_id: resumeId,
          title: p.title || 'Technical Project',
          category: p.category || 'Software Engineering',
          description: p.description || '',
          technologies: Array.isArray(p.technologies) ? p.technologies : [],
          extracted_content: p.problem_statement !== undefined || p.technical_stack !== undefined
            ? {
                problem_statement: p.problem_statement,
                objective: p.objective,
                technical_stack: (p.technical_stack as string[] | undefined) || p.technologies || [],
                tools_used: p.tools_used || [],
                methodologies: p.methodologies || [],
                implementation_details: p.implementation_details || [],
                important_concepts: p.important_concepts || [],
                quantitative_claims: p.quantitative_claims || [],
                numerical_values: p.numerical_values || [],
                results: p.results || [],
                assumptions: p.assumptions || [],
                interview_topics: p.interview_topics || [],
                knowledge_areas: p.important_concepts || [],
              }
            : toExtractedContent(p as GroundedProjectDraft),
          project_metadata: metadata,
          current_difficulty: 1,
          created_at: createdAt,
          updated_at: createdAt,
        };
        state.projects.unshift(project);

        for (const f of files) {
          const associated = ((metadata as { associated_file_names?: string[] }).associated_file_names || []).includes(f.fileName);
          state.files.unshift({
            id: id('file'),
            user_id: userId,
            project_id: associated ? projectId : null,
            file_name: f.fileName,
            storage_path: f.storagePath,
            extracted_text: (f.text || '').slice(0, 20000),
            file_type: f.fileType,
            created_at: createdAt,
          });
        }
      }

      state.resumes = capArray(state.resumes, 20);
      state.projects = capArray(state.projects, 60);
      state.files = capArray(state.files, 300);
      return { resumeId, projectIds };
    });
  }

  static async getProjects(userId: string): Promise<Project[]> {
    const state = await loadWorkspace(userId);
    return state.projects
      .filter((p) => p.user_id === userId)
      .map((p) => computeProjectStats(state, p))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  /** SH!T 3.0 additive: single workspace read returning projects plus their session summaries. */
  static async getProjectsWithSessions(userId: string): Promise<{ projects: Project[]; sessions: import('@/types').SessionSummary[] }> {
    const state = await loadWorkspace(userId);
    const projects = state.projects
      .filter((p) => p.user_id === userId)
      .map((p) => computeProjectStats(state, p))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const sessions = summarizeSessions(
      state.sessions.filter((s) => s.user_id === userId),
      state.projects.filter((p) => p.user_id === userId)
    ).sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime());
    return { projects, sessions };
  }

  static async getProjectById(userId: string, projectId: string): Promise<Project | null> {
    const state = await loadWorkspace(userId);
    const project = state.projects.find((p) => p.id === projectId && p.user_id === userId);
    return project ? computeProjectStats(state, project) : null;
  }

  static async getTopicMasteryForProject(userId: string, projectId: string): Promise<TopicMastery[]> {
    const state = await loadWorkspace(userId);
    return state.topicMasteries.filter((m) => m.user_id === userId && m.project_id === projectId);
  }

  static async getWorkspaceSummary(userId: string): Promise<{
    profile: Profile;
    projects: Project[];
    streak: UserStreak;
    masteries: TopicMastery[];
    recentAttempts: AnswerAttempt[];
  }> {
    const state = await loadWorkspace(userId);
    const projects = state.projects.filter((p) => p.user_id === userId).map((p) => computeProjectStats(state, p));
    const masteries = state.topicMasteries.filter((m) => m.user_id === userId);
    const recentAttempts = state.attempts
      .filter((a) => a.user_id === userId)
      .sort((a, b) => new Date(b.answered_at).getTime() - new Date(a.answered_at).getTime())
      .slice(0, 20);
    return { profile: state.profile, projects, streak: state.streaks, masteries, recentAttempts };
  }
    static async getOrCreatePracticeSession(
    userId: string,
    projectId: string,
    options: { mode?: InterviewMode; manualLevel?: number | null; topic?: string | null; questionLimit?: number; projectAI?: boolean } = {},
    hooks?: { signal?: AbortSignal; deadlineMs?: number; onProgress?: (completed: number, total: number) => void }
  ): Promise<{ session: PracticeSession; questions: Question[]; resumed: boolean }> {
    const requestedMode = options.mode || 'adaptive';
    const config = getModeConfig(requestedMode);

    // 1) Reuse existing active session if it still has unanswered questions.
    const state = await loadWorkspace(userId);
    const project = state.projects.find((p) => p.id === projectId && p.user_id === userId);
    if (!project) throw new Error('Project not found');

    const existing = [...state.sessions]
      .filter((s) => s.user_id === userId && s.project_id === projectId && s.status === 'active' && (s.mode || 'adaptive') === requestedMode)
      .sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime())[0];
    const nextBatchNumber = Math.max(0, ...state.sessions
      .filter((s) => s.user_id === userId && s.project_id === projectId)
      .map((s) => s.batch_number || 0)) + 1;
    if (existing) {
      const unanswered = findUnansweredQuestions(state, existing.id);
      if (unanswered.length > 0) {
        return { session: existing, questions: getSessionQuestions(state, existing.id), resumed: true };
      }
      await mutateWorkspace(userId, (s) => {
        const live = s.sessions.find((x) => x.id === existing.id);
        if (live) { live.status = 'completed'; live.completed_at = live.completed_at || nowIso(); }
        return null;
      });
    }

    // 2) Stage A/B/C: reuse cached resume intelligence and build a structured question blueprint.
    const questionLimit = Math.max(5, Math.min(15, options.questionLimit || config.question_count));
    const manualLevel = typeof options.manualLevel === 'number' ? Math.max(1, Math.min(5, Math.round(options.manualLevel))) : null;
    const masteries = state.topicMasteries.filter((m) => m.user_id === userId && m.project_id === projectId);
    const sessionId = id('sess');
    const { map: conceptMap, reused: reusedConceptMap } = getOrBuildConceptMap({
      cached: state.conceptMaps?.[projectId],
      project,
      masteries,
      gameplay: state.gameplay,
    });
    const blueprint = buildQuestionBlueprint({
      project_id: projectId,
      session_id: sessionId,
      map: conceptMap,
      masteries,
      gameplay: state.gameplay,
      questionLimit,
      mode: requestedMode,
      manualLevel,
      selectedTopic: options.topic,
    });

    // 3) Stage D/E: bounded-parallel generation with deterministic validation & fallback.
    const session: PracticeSession = {
      id: sessionId,
      user_id: userId,
      project_id: projectId,
      status: 'active',
      mode: requestedMode,
      batch_number: nextBatchNumber,
      question_limit: questionLimit,
      time_limit_seconds: config.time_limit_seconds,
      questions_attempted: 0,
      correct_answers: 0,
      total_score_sum: 0,
      started_at: nowIso(),
      updated_at: nowIso(),
      current_question_id: null,
      current_phase: config.phases?.[0] || null,
      manual_level: manualLevel,
      selected_topic: options.topic || null,
      follow_up_depth: 0,
      follow_up_parent_ids: [],
      blueprint,
      xp_earned: 0,
      concepts_improved: [],
      concepts_mastered: [],
      recommended_next_challenge: null,
      covered_claims: [],
      report: null,
    };

    const history = Object.values(state.questions).filter((q) => q.project_id === projectId).map((q) => q.question_text);
    const recentAttempts = state.attempts.filter((a) => a.project_id === projectId).slice(-8);
    const contexts = blueprint.items.map((item, i) => ({
      projectAI: options.projectAI,
      project,
      mode: requestedMode,
      questionIndex: i,
      totalQuestions: questionLimit,
      targetTopic: item.topic,
      targetDifficulty: item.difficulty,
      phase: resolvePhase(requestedMode, i, questionLimit),
      blueprint: item,
      conceptMap,
      history,
      recentAttempts,
      seed: `${sessionId}:${item.order_index}:${item.concept_id || item.topic}`,
      cacheKey: reusedConceptMap ? `q:${userId}:${projectId}:${project.project_metadata?.github_repo?.commit_sha || ''}:${requestedMode}:${conceptMap.fingerprint}:${item.order_index}:${item.difficulty}:${item.response_format}:${item.question_type}:${item.concept_id || item.topic}` : undefined,
    }));
    const drafts = await generateQuestionBatch(contexts, {
      concurrency: 4,
      signal: hooks?.signal,
      deadlineMs: hooks?.deadlineMs ?? Date.now() + 42_000,
      onProgress: hooks?.onProgress,
    });
    const questions: Question[] = drafts.map((draft, i) => draftToQuestion(draft, {
      id: id('q'),
      userId,
      projectId,
      sessionId,
      orderIndex: i + 1,
    }));

    if (!questions.length) throw new Error('No usable project evidence. Add a project file or refresh the repository scan.');
    session.question_limit = questions.length;
    session.current_question_id = questions[0]?.id || null;

    // 4) Persist.
    const concurrent = await mutateWorkspace(userId, (s) => {
      const liveProject = s.projects.find((p) => p.id === projectId && p.user_id === userId);
      if (!liveProject || s.created_at!==state.created_at) throw new Error('Project unavailable');
      const active=s.sessions.find(x=>x.user_id===userId&&x.project_id===projectId&&x.status==='active'&&(x.mode||'adaptive')===requestedMode&&findUnansweredQuestions(s,x.id).length);
      if(active)return {session:active,questions:getSessionQuestions(s,active.id),resumed:true};
      if (liveProject) {
        liveProject.updated_at = nowIso();
        if (manualLevel) liveProject.current_difficulty = Math.max(liveProject.current_difficulty || 1, manualLevel);
      }
      s.conceptMaps = { ...(s.conceptMaps || {}), [projectId]: conceptMap };
      s.sessions.unshift(session);
      s.sessions = s.sessions.slice(0, 120);
      for (const q of questions) s.questions[q.id] = q;
      return null;
    });

    return concurrent ?? { session, questions, resumed: false };
  }
/**
 * Server-side timing validation: client-reported duration can never exceed the wall-clock
 * window in which the question could have been visible, plus a small network slack.
 * Prevents inflated/deflated self-reported times from farming speed XP.
 */
static validateTimeSpentMs(params: {
  reportedMs?: number;
  questionCreatedAt?: string;
  sessionStartedAt?: string;
  priorAttempts: Array<{ answered_at?: string; time_spent_ms?: number }>;
  nowMs: number;
}): number {
  const reported = typeof params.reportedMs === 'number' && Number.isFinite(params.reportedMs)
    ? Math.max(0, Math.min(params.reportedMs, 30 * 60 * 1000))
    : 0;
  const created = Date.parse(params.questionCreatedAt || '') || Date.parse(params.sessionStartedAt || '') || params.nowMs;
  const lastAnswered = params.priorAttempts.reduce((max, a) => Math.max(max, Date.parse(a.answered_at || '') || 0), 0);
  const servedAt = Math.max(created, lastAnswered);
  const maxPlausible = Math.max(0, params.nowMs - servedAt + 2000);
  return Math.round(Math.min(reported, maxPlausible));
}

static async submitAnswer(
    userId: string,
    payload: SubmitAnswerPayload,
    hooks?: { onEvaluating?: () => void; onPersisting?: () => void }
  ): Promise<SubmitAnswerResponse> {
    // Single workspace read before async evaluation (removes duplicate full-document load).
    const preState = await loadWorkspace(userId);
    const project = preState.projects.find((p) => p.id === payload.project_id && p.user_id === userId);
    if (!project) throw new Error('Project not found');

    // Evaluate outside the mutation (async/AI) then persist atomically.
    const question = preState.questions[payload.question_id];
    if (!question || question.user_id !== userId) throw new Error('Question not found');
    const session = preState.sessions.find((s) => s.id === payload.session_id && s.user_id === userId);
    if (!session || question.session_id !== session.id || question.project_id !== project.id || session.project_id !== project.id) throw new Error('Session not found');
    const mode = session.mode || 'adaptive';
    const config = getModeConfig(mode);

    // Prevent duplicate scoring for the same question in a session.
    const existingAttempt = preState.attempts.find((a) => a.session_id === session.id && a.question_id === question.id && a.user_id === userId);
    if (existingAttempt && existingAttempt.evaluation) {
      const answered = getSessionAttempts(preState, session.id).filter((a) => a.evaluation || typeof a.score === 'number').length;
      const next = findUnansweredQuestions(preState, session.id)[0] || null;
      return {
        is_correct: existingAttempt.is_correct,
        correct_option: question.correct_option,
        explanation: question.explanation,
        learning_objective: question.learning_objective,
        concept_gap: existingAttempt.evaluation.concept_gap,
        evaluation: existingAttempt.evaluation,
        session_stats: {
          questions_attempted: session.questions_attempted,
          correct_answers: session.correct_answers,
          total_questions: session.question_limit || 10,
          average_score: session.questions_attempted > 0 ? Math.round((session.total_score_sum || 0) / session.questions_attempted) : 0,
          is_batch_complete: answered >= (session.question_limit || 10),
          is_session_complete: session.status === 'completed',
        },
        next_question: next,
        follow_up: null,
        report: session.report || null,
      };
    }

    if (session.status !== 'active') throw new Error('Session is no longer active');
    const response = payload.response || (payload.selected_option ? { selected_option: payload.selected_option } : { text: '' });
    const nowMs = Date.now();
    const validatedTimeSpentMs = DataRepository.validateTimeSpentMs({
      reportedMs: payload.time_spent_ms,
      questionCreatedAt: question.created_at,
      sessionStartedAt: session.started_at,
      priorAttempts: preState.attempts.filter((a) => a.session_id === session.id),
      nowMs,
    });
    hooks?.onEvaluating?.();
    const evaluation = await evaluateResponse({
      project,
      question,
      response,
      mode,
      confidence: payload.confidence || null,
      timeSpentMs: validatedTimeSpentMs,
    });

    hooks?.onPersisting?.();
    return mutateWorkspace(userId, (state) => {
      const now = nowIso();
      const liveSession = state.sessions.find((s) => s.id === payload.session_id && s.user_id === userId);
      const liveQuestion = state.questions[payload.question_id];
      const liveProject = state.projects.find((p) => p.id === payload.project_id && p.user_id === userId);
      if (!liveSession || !liveQuestion || !liveProject) throw new Error('Session, question, or project missing');

      // Idempotency: if saved in the meantime, return saved.
      const dup = state.attempts.find((a) => a.session_id === liveSession.id && a.question_id === liveQuestion.id);
      if (dup) {
        const nextQ = findUnansweredQuestions(state, liveSession.id)[0] || null;
        return {
          is_correct: dup.is_correct,
          correct_option: liveQuestion.correct_option,
          explanation: liveQuestion.explanation,
          learning_objective: liveQuestion.learning_objective,
          concept_gap: dup.evaluation?.concept_gap,
          evaluation: dup.evaluation || evaluation,
          session_stats: {
            questions_attempted: liveSession.questions_attempted,
            correct_answers: liveSession.correct_answers,
            total_questions: liveSession.question_limit || 10,
            average_score: liveSession.questions_attempted > 0 ? Math.round((liveSession.total_score_sum || 0) / liveSession.questions_attempted) : 0,
            is_batch_complete: liveSession.questions_attempted >= (liveSession.question_limit || 10),
            is_session_complete: liveSession.status === 'completed',
          },
          next_question: nextQ,
          follow_up: null,
          report: liveSession.report || null,
        };
      }

      if (usesFiles(liveProject,mode) && (liveSession.status!=='active'||liveSession.current_question_id!==liveQuestion.id))
        throw new Error('This interview has moved on. Resume the current question.');
      const attempt: AnswerAttempt = {
        id: id('att'),
        user_id: userId,
        project_id: payload.project_id,
        session_id: payload.session_id,
        question_id: payload.question_id,
        mode,
        response,
        selected_option: response.selected_option,
        is_correct: evaluation.is_correct,
        score: evaluation.score,
        difficulty_at_attempt: liveQuestion.difficulty,
        topic: liveQuestion.topic,
        question_type: liveQuestion.question_type,
        evaluation,
        time_spent_ms: validatedTimeSpentMs,
        confidence: payload.confidence || null,
        answered_at: now,
      };
      state.attempts.push(attempt);
      state.attempts = capArray(state.attempts, 3000);

      // Daily stats for improvement chart.
      const day = todayKey(new Date(now));
      const dayStat = state.daily_stats[day] || { attempts: 0, score_sum: 0, correct: 0 };
      dayStat.attempts += 1;
      dayStat.score_sum += evaluation.score;
      dayStat.correct += evaluation.is_correct ? 1 : 0;
      state.daily_stats[day] = dayStat;

      // Session stats.
      liveSession.questions_attempted += 1;
      if (evaluation.is_correct) liveSession.correct_answers += 1;
      liveSession.total_score_sum = (liveSession.total_score_sum || 0) + evaluation.score;
      liveSession.updated_at = now;

      // Topic mastery update.
      const topicKey = (liveQuestion.topic || 'General').trim();
      let tm = state.topicMasteries.find((m) => m.user_id === userId && m.project_id === liveProject.id && m.topic.toLowerCase() === topicKey.toLowerCase());
      if (!tm) {
        tm = {
          id: id('tm'),
          user_id: userId,
          project_id: liveProject.id,
          topic: topicKey,
          current_difficulty: liveQuestion.difficulty,
          mastery_score: 0,
          correct_count: 0,
          incorrect_count: 0,
          consecutive_correct: 0,
          consecutive_incorrect: 0,
          accuracy: 0,
          attempts: 0,
          total_score_sum: 0,
          average_score: 0,
          total_time_ms: 0,
          average_time_ms: 0,
          confidence_sum: 0,
          confidence_count: 0,
          remediation: null,
          mistake_patterns: [],
          score_history: [],
          last_practiced_at: null,
          updated_at: now,
        };
        state.topicMasteries.push(tm);
      }

      const evalResult = evaluateTopicPerformance(tm, {
        score: evaluation.score,
        isCorrect: evaluation.is_correct,
        timeMs: validatedTimeSpentMs,
        confidence: payload.confidence || null,
        missingConcept: evaluation.missing_concepts?.[0] || evaluation.concept_to_revise,
        concept: topicKey,
        now,
      });
      Object.assign(tm, {
        current_difficulty: evalResult.new_difficulty,
        consecutive_correct: evalResult.new_consecutive_correct,
        consecutive_incorrect: evalResult.new_consecutive_incorrect,
        correct_count: evalResult.new_correct_count,
        incorrect_count: evalResult.new_incorrect_count,
        accuracy: evalResult.new_accuracy,
        mastery_score: evalResult.new_mastery_score,
        attempts: evalResult.new_attempts,
        average_score: evalResult.new_average_score,
        total_score_sum: evalResult.new_total_score_sum,
        total_time_ms: evalResult.new_total_time_ms,
        average_time_ms: evalResult.new_average_time_ms,
        confidence_sum: evalResult.new_confidence_sum,
        confidence_count: evalResult.new_confidence_count,
        remediation: evalResult.remediation,
        mistake_patterns: evalResult.mistake_patterns,
        score_history: evalResult.score_history,
        last_practiced_at: evalResult.last_practiced_at,
        updated_at: now,
      });

      // Sync project difficulty.
      const projectMasteries = state.topicMasteries.filter((m) => m.project_id === liveProject.id);
      liveProject.current_difficulty = Math.max(liveProject.current_difficulty || 1, ...projectMasteries.map((m) => m.current_difficulty), 1);
      liveProject.updated_at = now;

      // SH!T 2.0: deterministic gameplay, concept-specific mastery and XP.
      const conceptKey = liveQuestion.concept_id || liveSession.blueprint?.items[Math.max(0, liveSession.questions_attempted - 1)]?.concept_id || `topic:${topicKey.toLowerCase()}`;
      const historyCorrect = state.attempts.filter((a) => a.project_id === liveProject.id && a.is_correct).length;
      const { game: nextGameplay, award } = applyGameplayAnswer(
        {
          game: state.gameplay || emptyGameplay(now),
          projectId: liveProject.id,
          conceptId: conceptKey,
          topic: topicKey,
          question: liveQuestion,
          evaluation,
          difficultyAfter: evalResult.new_difficulty,
          timeSpentMs: validatedTimeSpentMs,
          now,
        },
        {
          sessionTotal: liveSession.questions_attempted,
          sessionCorrect: liveSession.correct_answers,
          sessionComplete: liveSession.questions_attempted >= (liveSession.question_limit || 10),
          historyCorrect,
          historyTotal: state.attempts.filter((a) => a.project_id === liveProject.id).length,
        }
      );
      attempt.base_xp = award.base_xp;
      attempt.difficulty_after = evalResult.new_difficulty;
      attempt.speed_bonus_xp = award.speed_bonus_xp;
      attempt.response_time_ms = award.response_time_ms;
      const prevConceptState = (state.gameplay || emptyGameplay(now)).concepts[conceptKey]?.state;
      state.gameplay = nextGameplay;
      liveSession.xp_earned = (liveSession.xp_earned || 0) + award.xp_gained;
      if (award.mastery_state !== prevConceptState && ['proficient', 'mastered'].includes(award.mastery_state)) {
        liveSession.concepts_improved = Array.from(new Set([...(liveSession.concepts_improved || []), topicKey]));
      }
      if (award.mastery_state === 'mastered') {
        liveSession.concepts_mastered = Array.from(new Set([...(liveSession.concepts_mastered || []), topicKey]));
      }
      liveSession.recommended_next_challenge = recommendNextChallenge(nextGameplay, liveProject.title);

      // Preserve daily activity streak (consecutive days) alongside the correct-answer streak.
      const streakUpdate = calculateStreakUpdate(state.streaks.current_streak, state.streaks.longest_streak, state.streaks.last_activity_date, new Date(now));
      state.streaks = {
        ...state.streaks,
        current_streak: streakUpdate.current_streak,
        longest_streak: streakUpdate.longest_streak,
        last_activity_date: now.split('T')[0],
        updated_at: now,
      };

      // Session completion / follow-up.
      const answered = getSessionAttempts(state, liveSession.id).length;
      let limit = liveSession.question_limit || 10;
      let isBatchComplete = answered >= limit;
      let nextQuestion: Question | null = findUnansweredQuestions(state, liveSession.id)[0] || null;
      let followUp: Question | null = null;

      // File-backed sessions commit selection only after grading. Persist the
      // same order that resume, retry and the browser will see.
      const fileMode = usesFiles(liveProject,mode);
      if(fileMode){
        const queue=findUnansweredQuestions(state,liveSession.id);
        const all=getSessionQuestions(state,liveSession.id);
        const solved=evaluation.is_correct;
        const desired=Math.max(1,Math.min(5,liveQuestion.difficulty+(solved?1:-1)));
        const extra=coaching(liveQuestion,solved,response.selected_option,liveQuestion.id);
        if(extra && all.filter(q=>q.parent_question_id).length<6 &&
            evaluateCandidate(extra,liveProject,all)==='pass'){
          const child=draftToQuestion(extra,{id:id('q'),userId,projectId:liveProject.id,
            sessionId:liveSession.id,orderIndex:answered+1});
          state.questions[child.id]=child;
          queue.unshift(child);
          liveSession.question_limit=++limit;
          isBatchComplete=false;
          if(!solved) followUp=child;
        } else if(!liveSession.manual_level){
          const rank=(q:Question)=>Math.abs(q.difficulty-desired)*10+Number(q.difficulty>desired)*12+
            Number(q.source_reference!==liveQuestion.source_reference);
          const best=[...queue].sort((a,b)=>rank(a)-rank(b))[0];
          if(best)queue.unshift(...queue.splice(queue.indexOf(best),1));
        }
        queue.forEach((q,i)=>{q.order_index=answered+i+1;});
        nextQuestion=queue[0]||null;
        if(nextQuestion) evaluation.next_recommended_question=nextQuestion.learning_objective||nextQuestion.topic;
      }
      // Retain the original policy for other interview modes.
      const parentIds = new Set(liveSession.follow_up_parent_ids || []);
      const isFollowUp = Boolean(
        liveQuestion.is_remediation ||
        (liveQuestion.follow_up_depth || 0) > 0 ||
        liveQuestion.parent_question_id
      );
      const remediationAllowed =
        !fileMode &&
        config.follow_up_policy !== 'brief' &&
        !isBatchComplete &&
        !isFollowUp &&
        !parentIds.has(liveQuestion.id) &&
        evaluation.score < 65;

      if (remediationAllowed) {

        const conceptMap = state.conceptMaps?.[liveProject.id] || getOrBuildConceptMap({ project: liveProject, masteries: state.topicMasteries }).map;
        const remediationBlueprint = buildRemediationBlueprintItem({
          map: conceptMap,
          topic: topicKey,
          conceptId: liveQuestion.concept_id,
          currentDifficulty: evalResult.new_difficulty,
          parentQuestionId: liveQuestion.id,
          misconception: award.misconception,
        });
        const phase = resolvePhase(mode, answered, limit);
        followUp = buildFallbackForTopic({
          state,
          project: liveProject,
          session: liveSession,
          topic: remediationBlueprint.topic,
          difficulty: remediationBlueprint.difficulty,
          orderIndex: answered + 1,
          phase,
          previousAttempt: { question: liveQuestion, attempt },
          blueprint: remediationBlueprint,
          conceptMap,
          followUpDepth: 1,
        });
        followUp.parent_question_id = liveQuestion.id;
        followUp.follow_up_depth = 1;
        followUp.order_index = answered + 0.5;
        followUp.is_remediation = true;
        if (mode !== 'project_technical') followUp.concept_id = remediationBlueprint.concept_id;
        followUp.blueprint_objective = remediationBlueprint.learning_objective;
        state.questions[followUp.id] = followUp;
        parentIds.add(liveQuestion.id);
        liveSession.follow_up_parent_ids = Array.from(parentIds).slice(-100);
        liveSession.follow_up_depth = 1;
        nextQuestion = followUp;
      }

      if (isBatchComplete) {
        liveSession.status = 'completed';
        liveSession.completed_at = now;
        liveSession.current_question_id = null;
        liveSession.current_phase = null;
      } else {
        liveSession.current_question_id = nextQuestion?.id || null;
        liveSession.current_phase = resolvePhase(mode, answered, limit);
      }

      const responsePayload: SubmitAnswerResponse = {
        is_correct: evaluation.is_correct,
        correct_option: liveQuestion.correct_option,
        explanation: liveQuestion.explanation,
        learning_objective: liveQuestion.learning_objective,
        concept_gap: evaluation.concept_gap,
        evaluation,
        difficulty_update: {
          topic: topicKey,
          old_difficulty: liveQuestion.difficulty,
          new_difficulty: evalResult.new_difficulty,
          direction: evalResult.direction,
          reason: evalResult.reason,
        },
        session_stats: {
          questions_attempted: liveSession.questions_attempted,
          correct_answers: liveSession.correct_answers,
          total_questions: limit,
          average_score: Math.round((liveSession.total_score_sum || 0) / Math.max(1, liveSession.questions_attempted)),
          is_batch_complete: isBatchComplete,
          is_session_complete: liveSession.status === 'completed',
        },
        next_question: nextQuestion,
        follow_up: followUp,
        report: liveSession.report || null,
        gameplay: award,
        concepts_improved: liveSession.concepts_improved || [],
        concepts_mastered: liveSession.concepts_mastered || [],
        recommended_next_challenge: liveSession.recommended_next_challenge || null,
      };

      return responsePayload;
    });
  }
  static async completeSessionReport(userId: string, sessionId: string): Promise<MockInterviewReport | null> {
    const state = await loadWorkspace(userId);
    const session = state.sessions.find((s) => s.id === sessionId && s.user_id === userId);
    if (!session) return null;
    if (session.report) return session.report;
    if (session.status !== 'completed') return null;

    const project = state.projects.find((p) => p.id === session.project_id && p.user_id === userId);
    if (!project) return null;
    const attempts = getSessionAttempts(state, sessionId);
    const questions = getSessionQuestions(state, sessionId);
    const conceptProgress = replaySessionConceptProgress(state, project, session, attempts);
    const report = await generateMockInterviewReport({ session, project, attempts, questions, conceptProgress });

    await mutateWorkspace(userId, (s) => {
      const live = s.sessions.find((x) => x.id === sessionId && x.user_id === userId);
      if (live) {
        live.report = report;
        live.status = 'completed';
        live.completed_at = live.completed_at || nowIso();
        live.updated_at = nowIso();
      }
      return null;
    });
    return report;
  }

  static async resetProject(userId: string, projectId: string, resetType: 'difficulty_only' | 'full_practice'): Promise<boolean> {
    return mutateWorkspace(userId, (state) => {
      const project = state.projects.find((p) => p.id === projectId && p.user_id === userId);
      if (!project) return false;
      project.current_difficulty = 1;
      project.updated_at = nowIso();

      for (let i = state.topicMasteries.length - 1; i >= 0; i--) {
        const tm = state.topicMasteries[i];
        if (tm.user_id !== userId || tm.project_id !== projectId) continue;
        if (resetType === 'difficulty_only') {
          state.topicMasteries[i] = {
            ...tm,
            current_difficulty: 1,
            consecutive_correct: 0,
            consecutive_incorrect: 0,
            remediation: tm.remediation ? { ...tm.remediation, active: false } : null,
            updated_at: nowIso(),
          };
        } else {
          state.topicMasteries.splice(i, 1);
        }
      }

      if (resetType === 'full_practice') {
        state.attempts = state.attempts.filter((a) => !(a.user_id === userId && a.project_id === projectId));
        const sessionIds = new Set(state.sessions.filter((s) => s.user_id === userId && s.project_id === projectId).map((s) => s.id));
        state.sessions = state.sessions.filter((s) => !(s.user_id === userId && s.project_id === projectId));
        for (const qid of Object.keys(state.questions)) {
          if (sessionIds.has(state.questions[qid].session_id)) delete state.questions[qid];
        }
        project.questions_attempted = 0;
        project.accuracy_rate = 0;
        project.average_score = 0;
        project.last_practiced_at = null;
      }
      return true;
    });
  }

  static async getDashboardMetrics(userId: string): Promise<DashboardMetrics> {
    const state = await loadWorkspace(userId);
    const attempts = state.attempts.filter((a) => a.user_id === userId);
    const projects = state.projects.filter((p) => p.user_id === userId);
    const totalQuestions = attempts.length;
    const correctAnswers = attempts.filter((a) => a.is_correct).length;
    const overallAccuracy = totalQuestions > 0 ? Math.round((correctAnswers / totalQuestions) * 100) : 0;
    const averageScore = totalQuestions > 0 ? Math.round(attempts.reduce((s, a) => s + (typeof a.score === 'number' ? a.score : a.is_correct ? 100 : 0), 0) / totalQuestions) : 0;
    const highestDifficulty = Math.max(1, ...projects.map((p) => p.current_difficulty || 1));

    const topicStats = new Map<string, { correct: number; total: number; level: number; scoreSum: number }>();
    for (const a of attempts) {
      const t = topicStats.get(a.topic) || { correct: 0, total: 0, level: a.difficulty_at_attempt, scoreSum: 0 };
      t.total += 1;
      t.scoreSum += typeof a.score === 'number' ? a.score : a.is_correct ? 100 : 0;
      if (a.is_correct) t.correct += 1;
      t.level = Math.max(t.level, a.difficulty_at_attempt);
      topicStats.set(a.topic, t);
    }
    const topicRankings = Array.from(topicStats.entries()).map(([topic, s]) => ({ topic, accuracy: Math.round((s.correct / s.total) * 100), level: s.level }));
    const strongest = [...topicRankings].sort((a, b) => b.accuracy - a.accuracy).slice(0, 4);
    const weakest = [...topicRankings].sort((a, b) => a.accuracy - b.accuracy).slice(0, 4);

    const sessions = state.sessions.filter((s) => s.user_id === userId);
    const sessionsCompleted = sessions.filter((s) => s.status === 'completed').length;
    const mockInterviewsCompleted = sessions.filter((s) => s.status === 'completed' && s.mode === 'mock_interview').length;

    return {
      total_questions_answered: totalQuestions,
      highest_difficulty_unlocked: highestDifficulty,
      current_streak: state.streaks.current_streak || 0,
      overall_accuracy: overallAccuracy,
      total_projects: projects.length,
      average_score: averageScore,
      strongest_topics: strongest,
      weakest_topics: weakest,
      sessions_completed: sessionsCompleted,
      mock_interviews_completed: mockInterviewsCompleted,
      gameplay: state.gameplay || null,
    };
  }

  /**
   * SH!T 3.0: one workspace read powers the entire dashboard (no API waterfalls).
   * Every value is derived from persisted user data; missing data yields honest zeros/nulls.
   */
  static async getDashboardOverview(userId: string): Promise<import('@/types').DashboardOverview> {
    const state = await loadWorkspace(userId);
    const profile = state.profile as Profile | undefined;
    const attempts = state.attempts.filter((a) => a.user_id === userId);
    const projects = state.projects.filter((p) => p.user_id === userId);
    const resumes = (state.resumes || []).filter((r) => r.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const sessions = state.sessions.filter((s) => s.user_id === userId)
      .sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime());

    // Reuse canonical metrics computation without a second workspace read.
    const totalQuestions = attempts.length;
    const correctAnswers = attempts.filter((a) => a.is_correct).length;
    const overallAccuracy = totalQuestions > 0 ? Math.round((correctAnswers / totalQuestions) * 100) : 0;
    const averageScore = totalQuestions > 0 ? Math.round(attempts.reduce((s, a) => s + (typeof a.score === 'number' ? a.score : a.is_correct ? 100 : 0), 0) / totalQuestions) : 0;
    const highestDifficulty = Math.max(1, ...projects.map((p) => p.current_difficulty || 1));

    const topicStats = new Map<string, { correct: number; total: number; level: number }>();
    for (const a of attempts) {
      const t = topicStats.get(a.topic) || { correct: 0, total: 0, level: a.difficulty_at_attempt };
      t.total += 1;
      if (a.is_correct) t.correct += 1;
      t.level = Math.max(t.level, a.difficulty_at_attempt);
      topicStats.set(a.topic, t);
    }
    const topicRankings = Array.from(topicStats.entries()).map(([topic, s]) => ({
      topic,
      accuracy: Math.round((s.correct / s.total) * 100),
      level: s.level,
    }));
    const metrics: DashboardMetrics = {
      total_questions_answered: totalQuestions,
      highest_difficulty_unlocked: highestDifficulty,
      current_streak: state.streaks.current_streak || 0,
      overall_accuracy: overallAccuracy,
      total_projects: projects.length,
      average_score: averageScore,
      strongest_topics: [...topicRankings].sort((a, b) => b.accuracy - a.accuracy).slice(0, 4),
      weakest_topics: [...topicRankings].sort((a, b) => a.accuracy - b.accuracy).slice(0, 4),
      sessions_completed: sessions.filter((s) => s.status === 'completed').length,
      mock_interviews_completed: sessions.filter((s) => s.status === 'completed' && s.mode === 'mock_interview').length,
      gameplay: state.gameplay || null,
    };

    const timed = attempts.filter((a) => typeof a.time_spent_ms === 'number' && a.time_spent_ms >= 0);
    const average_response_time_ms = timed.length > 0
      ? Math.round(timed.reduce((sum, a) => sum + (a.time_spent_ms || 0), 0) / timed.length)
      : null;
    const total_speed_bonus_xp = attempts.reduce(
      (sum, a) => sum + Math.max(0, Number(a.speed_bonus_xp || 0)), 0
    );
    const total_base_xp = attempts.reduce(
      (sum, a) => sum + Math.max(0, Number(a.base_xp || 0)), 0
    );

    const conceptValues = Object.values(state.gameplay?.concepts || {});
    const concept_mastery = {
      mastered: conceptValues.filter((c) => c.state === 'mastered').length,
      proficient: conceptValues.filter((c) => c.state === 'proficient').length,
      developing: conceptValues.filter((c) => c.state === 'developing').length,
      learning: conceptValues.filter((c) => c.state === 'learning').length,
      unseen: conceptValues.filter((c) => c.state === 'unseen').length,
      total: conceptValues.length,
    };
    const xp_total = Math.max(0, Number(state.gameplay?.xp_total || 0));
    const level = Math.max(1, Math.floor(xp_total / XP_PER_LEVEL) + 1);
    const level_progress = {
      level,
      xp_total,
      xp_into_level: xp_total % XP_PER_LEVEL,
      xp_per_level: XP_PER_LEVEL,
      xp_to_next: XP_PER_LEVEL - (xp_total % XP_PER_LEVEL),
    };

    const masteryProfile = buildMasteryProfile(state, userId);
    const mastery: MasteryProfile = {
      ...masteryProfile,
      gameplay: state.gameplay || null,
      concept_maps: state.conceptMaps || {},
    };
    const firstRevision = mastery.revision_plan[0];
    const recommended_next_challenge = firstRevision
      ? {
          concept: firstRevision.concept,
          project_id: firstRevision.project_id,
          project_title: firstRevision.project_title,
          reason: firstRevision.reason,
          mode: (firstRevision.action === 'remedial_question' ? 'weakness_hunter' : 'adaptive') as InterviewMode,
        }
      : null;

    const conn = state.githubConnection as GitHubConnection | null | undefined;
    const snapshots = Object.values((state.githubSnapshots || {}) as Record<string, GitHubRepoSnapshot>)
      .filter((s) => s && s.user_id === userId)
      .sort((a, b) => new Date(b.analyzed_at).getTime() - new Date(a.analyzed_at).getTime());

    return {
      user: {
        full_name: profile?.full_name || 'Developer',
        email: profile?.email || '',
        is_demo: Boolean((profile as unknown as { is_demo?: boolean } | undefined)?.is_demo),
      },
      metrics,
      mastery,
      projects,
      resumes,
      recentAttempts: [...attempts]
        .sort((a, b) => new Date(b.answered_at).getTime() - new Date(a.answered_at).getTime())
        .slice(0, 6)
        .map((a) => {
          const proj = projects.find((p) => p.id === a.project_id);
          return {
            id: a.id,
            project_id: a.project_id,
            project_title: proj?.title || 'Project',
            question_id: a.question_id,
            question_type: a.question_type || 'multiple_choice',
            topic: a.topic,
            difficulty: a.difficulty_at_attempt,
            is_correct: a.is_correct,
            score: typeof a.score === 'number' ? a.score : a.is_correct ? 100 : 0,
            verdict: a.evaluation?.verdict || (a.is_correct ? 'strong' : 'incorrect'),
            time_spent_ms: a.time_spent_ms || 0,
            confidence: a.confidence || null,
            answered_at: a.answered_at,
            mode: a.mode,
            question_preview: a.response?.text || a.response?.selected_option || a.topic,
          };
        }),
      sessions: summarizeSessions(sessions.slice(0, 6), projects),
      summary: {
        average_response_time_ms,
        total_speed_bonus_xp,
        total_base_xp,
        concept_mastery,
        level_progress,
        recommended_next_challenge,
        resume_status: {
          count: resumes.length,
          latest_file_name: resumes[0]?.file_name || null,
          latest_status: resumes[0]?.analysis_status || null,
          uploaded_at: resumes[0]?.created_at || null,
        },
        github_status: {
          configured: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
          connected: Boolean(conn?.connected && !conn.revoked_at && conn.token_ciphertext),
          username: conn?.username || null,
          snapshot_count: snapshots.length,
          latest_repo: snapshots[0]?.repo.full_name || null,
          latest_analyzed_at: snapshots[0]?.analyzed_at || null,
        },
      },
    };
  }

  static async getMasteryProfile(userId: string): Promise<MasteryProfile> {
    const state = await loadWorkspace(userId);
    const profile = buildMasteryProfile(state, userId);
    return {
      ...profile,
      gameplay: state.gameplay || null,
      concept_maps: state.conceptMaps || {},
    };
  }

  static async getSessionSummary(userId: string, sessionId: string): Promise<SessionSummary | null> {
    const state = await loadWorkspace(userId);
    const session = state.sessions.find((s) => s.id === sessionId && s.user_id === userId);
    if (!session) return null;
    const project = state.projects.find((p) => p.id === session.project_id);
    return {
      id: session.id,
      project_id: session.project_id,
      project_title: project?.title || 'Project',
      mode: session.mode || 'adaptive',
      status: session.status,
      questions_attempted: session.questions_attempted,
      correct_answers: session.correct_answers,
      average_score: session.questions_attempted > 0 ? Math.round((session.total_score_sum || 0) / session.questions_attempted) : 0,
      started_at: session.started_at,
      completed_at: session.completed_at || null,
      report: session.report || null,
    };
  }

  static async getHistory(userId: string, options: { limit?: number; cursor?: string | null; projectId?: string | null }): Promise<HistoryPage> {
    const state = await loadWorkspace(userId);
    const limit = Math.max(1, Math.min(50, options.limit || 20));
    let items = state.attempts
      .filter((a) => a.user_id === userId)
      .filter((a) => (options.projectId ? a.project_id === options.projectId : true))
      .sort((a, b) => new Date(b.answered_at).getTime() - new Date(a.answered_at).getTime());

    if (options.cursor) {
      const idx = items.findIndex((a) => a.id === options.cursor);
      if (idx >= 0) items = items.slice(idx + 1);
    }

    const page = items.slice(0, limit).map((a) => {
      const project = state.projects.find((p) => p.id === a.project_id);
      const question = state.questions[a.question_id];
      const score = typeof a.score === 'number' ? a.score : a.is_correct ? 100 : 0;
      return {
        id: a.id,
        project_id: a.project_id,
        project_title: project?.title || 'Project',
        question_id: a.question_id,
        topic: a.topic,
        question_type: a.question_type || question?.question_type || 'open_ended',
        difficulty: a.difficulty_at_attempt,
        score,
        is_correct: a.is_correct,
        verdict: a.evaluation?.verdict || (score >= 65 ? 'adequate' : 'incorrect'),
        time_spent_ms: a.time_spent_ms || 0,
        confidence: a.confidence || null,
        answered_at: a.answered_at,
        mode: a.mode,
        question_preview: (question?.question_text || '').slice(0, 180),
      };
    });

    const nextCursor = items.length > limit ? items[limit - 1].id : null;
    return { items: page, next_cursor: nextCursor, total: items.length };
  }

  static async createUploadJob(userId: string, input: { fileName: string; projectFileNames: string[] }): Promise<UploadJob> {
    return mutateWorkspace(userId, (state) => {
      const job: UploadJob = {
        id: id('upload'),
        user_id: userId,
        file_name: input.fileName,
        project_file_names: input.projectFileNames,
        status: 'queued',
        stage: 'Queued',
        progress: 5,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      state.uploadJobs.unshift(job);
      state.uploadJobs = capArray(state.uploadJobs, 40);
      return job;
    });
  }

  static async updateUploadJob(userId: string, jobId: string, patch: Partial<UploadJob>): Promise<UploadJob | null> {
    return mutateWorkspace(userId, (state) => {
      const job = state.uploadJobs.find((j) => j.id === jobId && j.user_id === userId);
      if (!job) return null;
      Object.assign(job, patch, { updated_at: nowIso() });
      return job;
    });
  }

  static async getUploadJob(userId: string, jobId: string): Promise<UploadJob | null> {
    const state = await loadWorkspace(userId);
    return state.uploadJobs.find((j) => j.id === jobId && j.user_id === userId) || null;
  }

  static async getRecentSessions(userId: string, limit = 6): Promise<SessionSummary[]> {
    const state = await loadWorkspace(userId);
    const sessions = state.sessions.filter((s) => s.user_id === userId)
      .sort((a,b)=> new Date(b.started_at).getTime() - new Date(a.started_at).getTime())
      .slice(0, limit);
    const projects = state.projects.filter((p) => p.user_id === userId);
    return summarizeSessions(sessions, projects);
  }

  static async getProjectSessionHistory(userId: string, projectId: string): Promise<SessionSummary[]> {
    const state = await loadWorkspace(userId);
    const sessions = state.sessions.filter((s) => s.user_id === userId && s.project_id === projectId);
    const projects = state.projects.filter((p) => p.user_id === userId);
    return summarizeSessions(sessions, projects).sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime());
  }

  static async getSessionQuestionsForUser(userId: string, sessionId: string): Promise<Question[]> {
    const state = await loadWorkspace(userId);
    return getSessionQuestions(state, sessionId).filter((q) => q.user_id === userId);
  }


  // ---------------- GitHub (additive, read-only) ----------------
  static async getGitHubConnection(userId: string): Promise<import('@/types').GitHubConnection | null> {
    const state = await loadWorkspace(userId);
    return (state.githubConnection as import('@/types').GitHubConnection | null) || null;
  }

  static async setGitHubConnection(userId: string, conn: import('@/types').GitHubConnection | null): Promise<void> {
    await mutateWorkspace(userId, (state) => { state.githubConnection = conn; return null; });
  }

  static async getGitHubState(userId: string) {
    const state = await loadWorkspace(userId);
    const conn = state.githubConnection as import('@/types').GitHubConnection | null | undefined;
    const snapshots = Object.values((state.githubSnapshots || {}) as Record<string, import('@/types').GitHubRepoSnapshot>)
      .filter((s) => s && s.user_id === userId)
      .sort((a,b)=> new Date(b.analyzed_at).getTime() - new Date(a.analyzed_at).getTime());
    const jobs = ((state.githubJobs || []) as import('@/types').GitHubIngestionJob[])
      .filter((j)=>j.user_id===userId)
      .sort((a,b)=> new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0,20);
    return {
      configured: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
      appInstallUrl: process.env.GITHUB_APP_SLUG ? `https://github.com/apps/${process.env.GITHUB_APP_SLUG}/installations/new` : null,
      connection: conn ? {
        connected: Boolean(conn.connected && !conn.revoked_at),
        username: conn.username,
        avatar_url: conn.avatar_url,
        scopes: conn.scopes || [],
        updated_at: conn.updated_at,
        last_error: conn.last_error || null,
        hasToken: Boolean(conn.token_ciphertext),
      } : { connected: false },
      snapshots: snapshots.map((s)=>({ id:s.id, repo:s.repo, branch:s.branch, commit_sha:s.commit_sha, analyzed_at:s.analyzed_at, file_count_scanned:s.file_count_scanned, files_skipped:s.files_skipped, concept_count:s.concepts.length, evidence_count:s.evidence.length, summary:s.summary })),
      jobs,
    };
  }

  static async createGitHubIngestionJob(userId: string, repoFullName: string): Promise<import('@/types').GitHubIngestionJob> {
    const job: import('@/types').GitHubIngestionJob = {
      id: id('ghjob'), user_id: userId, repo_full_name: repoFullName,
      status: 'queued', stage: 'Queued', progress: 0, cancel_requested: false,
      created_at: nowIso(), updated_at: nowIso(), started_at: null, completed_at: null, error: null,
    };
    await mutateWorkspace(userId, (state) => {
      const jobs = ((state.githubJobs || []) as import('@/types').GitHubIngestionJob[]);
      jobs.unshift(job);
      state.githubJobs = jobs.slice(0, 100);
      return null;
    });
    return job;
  }

  static async updateGitHubIngestionJob(userId: string, jobId: string, patch: Partial<import('@/types').GitHubIngestionJob>): Promise<import('@/types').GitHubIngestionJob | null> {
    return mutateWorkspace(userId, (state) => {
      const jobs = ((state.githubJobs || []) as import('@/types').GitHubIngestionJob[]);
      const idxj = jobs.findIndex((j)=>j.id===jobId && j.user_id===userId);
      if (idxj === -1) return null;
      jobs[idxj] = { ...jobs[idxj], ...patch, updated_at: nowIso() };
      state.githubJobs = jobs;
      return jobs[idxj];
    });
  }

  static async getGitHubIngestionJob(userId: string, jobId: string): Promise<import('@/types').GitHubIngestionJob | null> {
    const state = await loadWorkspace(userId);
    return (((state.githubJobs || []) as import('@/types').GitHubIngestionJob[]).find((j)=>j.id===jobId && j.user_id===userId) || null);
  }

  static async requestCancelGitHubJob(userId: string, jobId: string): Promise<boolean> {
    const job = await DataRepository.updateGitHubIngestionJob(userId, jobId, { cancel_requested: true, stage: 'Cancel requested?' });
    return Boolean(job);
  }

  static async saveGitHubSnapshot(userId: string, snapshot: import('@/types').GitHubRepoSnapshot): Promise<void> {
    await mutateWorkspace(userId, (state) => {
      const snapshots = { ...((state.githubSnapshots || {}) as Record<string, import('@/types').GitHubRepoSnapshot>) };
      snapshots[snapshot.id] = { ...snapshot, user_id: userId };
      state.githubSnapshots = snapshots;
      return null;
    });
  }

  static async getGitHubSnapshotForProject(userId: string, snapshotId: string): Promise<import('@/types').GitHubRepoSnapshot | null> {
    const state = await loadWorkspace(userId);
    const snap = ((state.githubSnapshots || {}) as Record<string, import('@/types').GitHubRepoSnapshot>)[snapshotId];
    return snap && snap.user_id === userId ? snap : null;
  }
  static async importGitHubSnapshotAsProject(userId: string, snapshotId: string): Promise<{ projectId: string } | null> {
    const state = await loadWorkspace(userId);
    const snap = ((state.githubSnapshots || {}) as Record<string, import('@/types').GitHubRepoSnapshot>)[snapshotId];
    if (!snap || snap.user_id !== userId) return null;
    const existing = state.projects.find((p) => p.user_id === userId && (p.project_metadata as unknown as { github_repo?: { full_name?: string; commit_sha?: string } })?.github_repo?.full_name === snap.repo.full_name && (p.project_metadata as unknown as { github_repo?: { full_name?: string; commit_sha?: string } })?.github_repo?.commit_sha === snap.commit_sha);
    if (existing) return { projectId: existing.id };

    const title = snap.repo.name || snap.repo.full_name;
    const description = snap.summary.readme_summary || snap.repo.description || ('Imported from GitHub repository ' + snap.repo.full_name + '.');
    const technologies = Array.from(new Set([...(snap.summary.languages||[]), ...(snap.summary.frameworks||[]), ...(snap.summary.dependencies||[])]));
    const evidenceNotes = (snap.evidence || []).slice(0, 12).map((e) => e.path + ': ' + e.excerpt.slice(0, 180));
    const interviewTopics = Array.from(new Set([...(snap.concepts||[]).map((c)=>c.concept), ...snap.summary.architecture_signals, ...snap.summary.api_signals, ...snap.summary.data_signals, ...snap.summary.auth_signals].filter(Boolean))).slice(0, 16);
    // Cross-validate only genuine resume-backed claims from other resume projects (never GitHub-derived
    // implementation notes or bare technology tags against themselves).
    const isGitHubProject = (p: Project) => p.category === 'GitHub Repository' || Boolean(p.project_metadata?.github_repo);
    const resumeClaims = Array.from(new Set(state.projects
      .filter((p) => p.user_id === userId && !isGitHubProject(p))
      .flatMap((p) => [
        ...(p.project_metadata?.explicit_resume_claims || []),
        ...(p.extracted_content?.quantitative_claims || []),
        ...(p.resume_id ? (p.extracted_content?.implementation_details || []) : []),
      ])
      .map((c) => redactRepoText(String(c || '').trim()))
      .filter((c) => c.length >= 12))).slice(0, 20);
    const { crossValidateResumeAgainstGitHub, buildClaimVerificationRecords } = await import('@/lib/github/cross-validation');
    const cross_validation = crossValidateResumeAgainstGitHub(resumeClaims, snap);
    const claim_verifications = buildClaimVerificationRecords(resumeClaims, snap);
    const intelligenceProfile = (snap as unknown as { intelligence_profile?: import('@/types').ProjectIntelligenceProfile }).intelligence_profile;
    const githubIntelligence = {
      architecture: [...snap.summary.architecture_signals, ...snap.summary.api_signals, ...snap.summary.data_signals, ...snap.summary.auth_signals].slice(0, 12),
      stack: Array.from(new Set([...snap.summary.languages, ...snap.summary.frameworks, ...snap.summary.dependencies])).slice(0, 16),
      components: (snap.evidence || []).filter((e) => e.kind !== 'readme').slice(0, 12).map((e) => ({
        label: e.path.split('/').pop() || e.path,
        evidence_path: [e.path, e.start_line && e.end_line ? `L${e.start_line}-${e.end_line}` : ''].filter(Boolean).join(':'),
      })),
      concepts: (snap.concepts || []).slice(0, 16).map((c) => ({
        concept: c.concept, role: c.role, confidence: c.confidence, why: c.why, evidence_ids: c.evidence_ids || [],
      })),
      challenges: [...snap.summary.risky_claim_signals, ...snap.summary.testing_signals].slice(0, 8),
      tree_truncated: snap.tree_truncated,
      cross_validation,
    };
    const now = nowIso();
    const project: Project = {
      id: id('proj'),
      user_id: userId,
      resume_id: undefined,
      title,
      category: 'GitHub Repository',
      description,
      technologies,
      extracted_content: {
        problem_statement: description,
        objective: 'Understand and defend implementation decisions in ' + snap.repo.full_name + '.',
        technical_stack: technologies,
        tools_used: Array.from(new Set([...(snap.summary.scripts||[]), ...(snap.summary.infra_signals||[])])),
        methodologies: snap.summary.testing_signals || [],
        implementation_details: evidenceNotes,
        important_concepts: interviewTopics,
        quantitative_claims: [],
        numerical_values: [],
        results: [],
        assumptions: [],
        interview_topics: interviewTopics,
        knowledge_areas: interviewTopics,
      },
      project_metadata: {
        raw_bullet_points: [],
        associated_file_names: (snap.evidence || []).map((e)=>e.path).slice(0, 30),
        explicit_resume_claims: [],
        supported_by_docs: evidenceNotes,
        inferred_by_ai: [],
        unverified_points: snap.summary.risky_claim_signals || [],
        claim_assessments: [],
        document_excerpts: (snap.evidence || []).slice(0, 12).map((e)=>({ file_name: e.path, excerpt: e.excerpt.slice(0, 500) })),
        analysis_source: 'deterministic_fallback',
        github_repo: { full_name: snap.repo.full_name, branch: snap.branch, commit_sha: snap.commit_sha, analyzed_at: snap.analyzed_at, html_url: snap.repo.html_url, private: snap.repo.private },
        github_evidence: (snap.evidence || []).slice(0, 120).map((e)=>({
          id: e.id,
          path: e.path,
          start_line: e.start_line,
          end_line: e.end_line,
          excerpt: redactRepoText(e.excerpt || '').slice(0, 500),
          kind: e.kind,
          commit_sha: e.commit_sha || snap.commit_sha,
          branch: e.branch || snap.branch,
          repo_full_name: e.repo_full_name || snap.repo.full_name,
        })),
        github_snapshot_id: snap.id,
        github_intelligence: githubIntelligence,
        project_intelligence: intelligenceProfile,
        claim_verifications,
      } as Project['project_metadata'],
      current_difficulty: 1,
      created_at: now,
      updated_at: now,
      questions_attempted: 0,
      accuracy_rate: 0,
      average_score: 0,
      last_practiced_at: null,
      topic_count: interviewTopics.length,
    };

    const { map: conceptMap } = getOrBuildConceptMap({ project, masteries: [] });
    const enrichedMap: ConceptMap = {
      ...conceptMap,
      fingerprint: projectFingerprint(project),
      generated_at: now,
    };

    await mutateWorkspace(userId, (st) => {
      st.projects.push(project);
      st.conceptMaps = { ...(st.conceptMaps || {}), [project.id]: enrichedMap };
      return null;
    });
    return { projectId: project.id };
  }

  static async saveClaimClarification(userId: string, projectId: string, claimId: string, clarification: string): Promise<import('@/types').ClaimVerificationRecord | null> {
    const cleaned = String(clarification || '').trim().slice(0, 1000);
    if (!cleaned) return null;
    return mutateWorkspace(userId, (state) => {
      const project = state.projects.find((p) => p.id === projectId && p.user_id === userId);
      if (!project) return null;
      const meta: Project['project_metadata'] = project.project_metadata || { raw_bullet_points: [] };
      const records = (meta.claim_verifications || []).map((r) => ({ ...r }));
      const rec = records.find((r) => r.id === claimId);
      if (!rec) return null;
      // Store user clarification only; NEVER rewrite original claim, status, assessment, or explanation.
      rec.user_clarification = cleaned;
      rec.clarified_at = rec.clarified_at || nowIso();
      meta.claim_verifications = records;
      project.project_metadata = meta;
      project.updated_at = nowIso();
      return { ...rec };
    });
  }

  static async deleteUserData(userId: string): Promise<void> {
    await mutateWorkspace(userId, (state) => {
      const fresh = emptyWorkspace(userId, { full_name: state.profile.full_name, email: state.profile.email });
      // Object.assign only overwrites keys present on `fresh`; delete every own property first so
      // optional fields (gameplay XP/mastery, conceptMaps, GitHub tokens/snapshots/jobs) cannot survive deletion.
      for (const key of Object.keys(state)) {
        delete (state as unknown as Record<string, unknown>)[key];
      }
      Object.assign(state, fresh);
      state.usage={firstDay:todayKey(),lastDay:todayKey(),returned:false,failures:0,deleted:true};
      return null;
    });
  }
}



