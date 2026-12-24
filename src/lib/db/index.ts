import { getAdminFirestore } from '@/lib/firebase/server';
import { get, head, put } from '@vercel/blob';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  AnswerAttempt,
  AnswerEvaluation,
  DashboardMetrics,
  InterviewMode,
  MasteryProfile,
  MockInterviewReport,
  MockPhase,
  PracticeSession,
  Profile,
  Project,
  ProjectFile,
  Question,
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
  CorrectOption,
} from '@/types';
import { evaluateTopicPerformance, calculateStreakUpdate, applyManualDifficulty } from '@/lib/adaptive-engine/rules';
import { buildMasteryProfile, pickWeakTopics, summarizeSessions } from '@/lib/adaptive-engine/mastery';
import {
  buildFallbackQuestion,
  draftToQuestion,
  getProjectTopics,
  resolvePhase,
  generateQuestion,
} from '@/lib/ai/question-generator';
import { evaluateResponse } from '@/lib/ai/evaluator';
import { buildDeterministicReport, generateMockInterviewReport } from '@/lib/ai/report';
import { getModeConfig, type InterviewModeConfig } from '@/lib/interview/modes';
import { toExtractedContent, type GroundedProjectDraft } from '@/lib/ai/resume-analyzer';

const WORKSPACE_VERSION = 2 as const;
const BLOB_PREFIX = 'shit-app/workspaces/v2';
const LOCAL_ROOT = path.join(process.cwd(), '.data', 'workspaces');

interface WorkspaceMeta {
  url?: string;
}

interface StoreGlobals {
  __shit_workspaces?: Map<string, WorkspaceState>;
  __shit_workspace_meta?: Map<string, WorkspaceMeta>;
}

const g = globalThis as unknown as StoreGlobals;
if (!g.__shit_workspaces) g.__shit_workspaces = new Map();
if (!g.__shit_workspace_meta) g.__shit_workspace_meta = new Map();
const memoryWorkspaces = g.__shit_workspaces;
const workspaceMeta = g.__shit_workspace_meta;

function nowIso(): string {
  return new Date().toISOString();
}

function todayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function id(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}

function isBlobConfigured(): boolean {
  // Vercel OIDC is injected in production; static token is not required there.
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN ||
    (process.env.VERCEL && process.env.BLOB_STORE_ID)
  );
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
    created_at: raw.created_at || base.created_at,
    updated_at: raw.updated_at || base.updated_at,
  };
}
async function readBlobWorkspace(pathname: string, userId: string, access: 'private' | 'public'): Promise<{ state: WorkspaceState; url: string } | null> {
  const result = await get(pathname, {
    access,
    useCache: false,
    ...(process.env.BLOB_READ_WRITE_TOKEN ? { token: process.env.BLOB_READ_WRITE_TOKEN } : {}),
  });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  const text = await new Response(result.stream).text();
  const parsed = JSON.parse(text) as WorkspaceState;
  return { state: normalizeWorkspace(parsed, userId), url: result.blob.url };
}

function sanitizeBlobError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.slice(0, 200).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]');
}

async function readWorkspaceFromBlob(userId: string): Promise<WorkspaceState | null> {
  if (!isBlobConfigured()) return null;
  const pathname = workspacePath(userId);
  // Workspaces contain private resume text and answers: always prefer private blob reads.
  try {
    const privateResult = await readBlobWorkspace(pathname, userId, 'private');
    if (privateResult) {
      workspaceMeta.set(userId, { url: privateResult.url });
      return privateResult.state;
    }
  } catch (err) {
    console.warn('[workspace] private blob read failed:', sanitizeBlobError(err));
  }
  // Backward compatibility: read pre-existing public workspaces without losing user data.
  // The next write re-uploads the same pathname as private.
  try {
    const legacy = await readBlobWorkspace(pathname, userId, 'public');
    if (legacy) {
      workspaceMeta.set(userId, { url: legacy.url });
      return legacy.state;
    }
  } catch (err) {
    console.warn('[workspace] legacy public blob read failed:', sanitizeBlobError(err));
  }
  return null;
}

async function writeWorkspaceToBlob(userId: string, state: WorkspaceState): Promise<void> {
  if (!isBlobConfigured()) return;
  const pathname = workspacePath(userId);
  const body = JSON.stringify(state);
  try {
    const result = await put(pathname, body, {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json; charset=utf-8',
      cacheControlMaxAge: 0,
      ...(process.env.BLOB_READ_WRITE_TOKEN ? { token: process.env.BLOB_READ_WRITE_TOKEN } : {}),
    });
    workspaceMeta.set(userId, { url: result.url });
  } catch (err) {
    console.warn('[workspace] blob write failed:', sanitizeBlobError(err));
    throw err;
  }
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
  // Serverless functions run in multiple independent containers: an in-memory cache
  // would serve stale workspaces after another container persists a mutation.
  // Always read durable Blob state first when configured; memory is only a fallback.
  if (isBlobConfigured()) {
    const fromBlob = await readWorkspaceFromBlob(userId);
    if (fromBlob) {
      memoryWorkspaces.set(userId, fromBlob);
      return fromBlob;
    }
    const memFallback = memoryWorkspaces.get(userId);
    if (memFallback) return normalizeWorkspace(memFallback, userId);
    const diskFallback = await readWorkspaceFromDisk(userId);
    if (diskFallback) {
      memoryWorkspaces.set(userId, diskFallback);
      return diskFallback;
    }
    const fresh = emptyWorkspace(userId);
    memoryWorkspaces.set(userId, fresh);
    return fresh;
  }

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
  memoryWorkspaces.set(userId, state);
  if (isBlobConfigured()) {
    await writeWorkspaceToBlob(userId, state);
  } else {
    await writeWorkspaceToDisk(userId, state);
  }
}

async function mutateWorkspace<T>(
  userId: string,
  mutator: (state: WorkspaceState) => T | Promise<T>
): Promise<T> {
  // Serialize mutations per user within this runtime instance.
  const key = `__shit_lock_${userId}`;
  const locks = (globalThis as unknown as Record<string, Promise<unknown>>);
  const prev = (locks[key] as Promise<void> | undefined) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  locks[key] = prev.then(() => current);
  await prev.catch(() => undefined);
  try {
    const state = await loadWorkspace(userId);
    const result = await mutator(state);
    await writeWorkspace(userId, state);
    return result;
  } finally {
    release();
    if (locks[key] === current) delete locks[key];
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

function chooseTargetTopic(
  project: Project,
  masteries: TopicMastery[],
  mode: InterviewMode,
  selectedTopic?: string | null
): string {
  const topics = getProjectTopics(project);
  if (selectedTopic && topics.some((t) => t.toLowerCase() === selectedTopic.toLowerCase())) {
    return topics.find((t) => t.toLowerCase() === selectedTopic.toLowerCase()) || selectedTopic;
  }
  if (mode === 'weakness_hunter') {
    return pickWeakTopics(masteries, project, 6)[0] || topics[0] || project.title;
  }
  if (masteries.length > 0) {
    const byTopic = [...masteries]
      .filter((m) => m.project_id === project.id)
      .sort((a, b) => {
        const aPri = (a.remediation?.active ? -50 : 0) + a.mastery_score;
        const bPri = (b.remediation?.active ? -50 : 0) + b.mastery_score;
        return aPri - bPri;
      });
    if (byTopic[0]) return byTopic[0].topic;
  }
  return topics[0] || `${project.title} Architecture`;
}

function pickDifficultyForTopic(
  state: WorkspaceState,
  project: Project,
  topic: string,
  mode: InterviewMode,
  config: InterviewModeConfig,
  manualLevel?: number | null
): number {
  if (typeof manualLevel === 'number' && Number.isFinite(manualLevel)) {
    return Math.max(1, Math.min(5, Math.round(manualLevel)));
  }
  const existing = state.topicMasteries.find((m) => m.project_id === project.id && m.topic.toLowerCase() === topic.toLowerCase());
  if (existing) return Math.max(1, Math.min(5, existing.current_difficulty || 1));
  if (config.starts_at_level === 'analytical') return Math.max(3, Math.min(5, project.current_difficulty || 3));
  return Math.max(1, Math.min(5, project.current_difficulty || 1));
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
    followUpDepth: session.follow_up_depth || 0,
    parentQuestionId: previousAttempt?.question.id || null,
    seed: `${session.id}:${orderIndex}:${topic}:${difficulty}`,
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
    options: { mode?: InterviewMode; manualLevel?: number | null; topic?: string | null; questionLimit?: number } = {}
  ): Promise<{ session: PracticeSession; questions: Question[]; resumed: boolean }> {
    const requestedMode = options.mode || 'adaptive';
    const config = getModeConfig(requestedMode);

    // 1) Reuse existing active session if it still has unanswered questions.
    const state = await loadWorkspace(userId);
    const project = state.projects.find((p) => p.id === projectId && p.user_id === userId);
    if (!project) throw new Error('Project not found');

    const existing = [...state.sessions]
      .filter((s) => s.user_id === userId && s.project_id === projectId && s.status === 'active')
      .sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime())[0];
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

    // 2) Build question plans.
    const questionLimit = Math.max(5, Math.min(15, options.questionLimit || config.question_count));
    const manualLevel = typeof options.manualLevel === 'number' ? Math.max(1, Math.min(5, Math.round(options.manualLevel))) : null;
    const masteries = state.topicMasteries.filter((m) => m.user_id === userId && m.project_id === projectId);
    const plans: Array<{ topic: string; difficulty: number; phase: MockPhase | null; orderIndex: number }> = [];
    const usedTopics: string[] = [];
    for (let i = 0; i < questionLimit; i++) {
      const topic = chooseTargetTopic(project, masteries, requestedMode, i === 0 ? options.topic || null : null);
      let chosenTopic = topic;
      if (usedTopics.filter((t) => t === topic).length >= 2) {
        const alternatives = getProjectTopics(project).filter((t) => !usedTopics.includes(t));
        chosenTopic = alternatives[0] || topic;
      }
      usedTopics.push(chosenTopic);
      const difficulty = pickDifficultyForTopic(state, project, chosenTopic, requestedMode, config, manualLevel);
      const phase = resolvePhase(requestedMode, i, questionLimit);
      plans.push({ topic: chosenTopic, difficulty, phase, orderIndex: i + 1 });
    }

    // 3) Generate questions (async, outside lock). Use deterministic fallback per-question on failure.
    const sessionId = id('sess');
    const session: PracticeSession = {
      id: sessionId,
      user_id: userId,
      project_id: projectId,
      status: 'active',
      mode: requestedMode,
      batch_number: (existing?.batch_number || 0) + 1,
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
      covered_claims: [],
      report: null,
    };

    const history = Object.values(state.questions).filter((q) => q.project_id === projectId).map((q) => q.question_text);
    const recentAttempts = state.attempts.filter((a) => a.project_id === projectId).slice(-8);
    const questions: Question[] = [];
    for (const plan of plans) {
      try {
        const draft = await generateQuestion({
          project,
          mode: requestedMode,
          questionIndex: plan.orderIndex - 1,
          totalQuestions: questionLimit,
          targetTopic: plan.topic,
          targetDifficulty: plan.difficulty,
          phase: plan.phase,
          history: [...history, ...questions.map((q) => q.question_text)],
          recentAttempts,
          seed: `${sessionId}:${plan.orderIndex}:${plan.topic}`,
        });
        questions.push(draftToQuestion(draft, {
          id: id('q'),
          userId,
          projectId,
          sessionId,
          orderIndex: plan.orderIndex,
        }));
      } catch {
        questions.push(buildFallbackForTopic({
          state,
          project,
          session,
          topic: plan.topic,
          difficulty: plan.difficulty,
          orderIndex: plan.orderIndex,
          phase: plan.phase,
        }));
      }
    }

    session.current_question_id = questions[0]?.id || null;

    // 4) Persist.
    await mutateWorkspace(userId, (s) => {
      const liveProject = s.projects.find((p) => p.id === projectId && p.user_id === userId);
      if (liveProject) {
        liveProject.updated_at = nowIso();
        if (manualLevel) liveProject.current_difficulty = Math.max(liveProject.current_difficulty || 1, manualLevel);
      }
      s.sessions.unshift(session);
      s.sessions = capArray(s.sessions, 120);
      for (const q of questions) s.questions[q.id] = q;
      return null;
    });

    return { session, questions, resumed: false };
  }
static async submitAnswer(
    userId: string,
    payload: SubmitAnswerPayload,
    hooks?: { onEvaluating?: () => void; onPersisting?: () => void }
  ): Promise<SubmitAnswerResponse> {
    const project = await this.getProjectById(userId, payload.project_id);
    if (!project) throw new Error('Project not found');

    // Evaluate outside the mutation (async/AI) then persist atomically.
    const preState = await loadWorkspace(userId);
    const question = preState.questions[payload.question_id];
    if (!question || question.user_id !== userId) throw new Error('Question not found');
    const session = preState.sessions.find((s) => s.id === payload.session_id && s.user_id === userId);
    if (!session) throw new Error('Session not found');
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

    const response = payload.response || (payload.selected_option ? { selected_option: payload.selected_option } : { text: '' });
    hooks?.onEvaluating?.();
    const evaluation = await evaluateResponse({
      project,
      question,
      response,
      mode,
      confidence: payload.confidence || null,
      timeSpentMs: payload.time_spent_ms,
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
        time_spent_ms: Math.max(0, payload.time_spent_ms || 0),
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
      liveSession.follow_up_depth = 0;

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
        timeMs: payload.time_spent_ms || 0,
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

      // Streak update.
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
      const limit = liveSession.question_limit || 10;
      const isBatchComplete = answered >= limit;
      let nextQuestion: Question | null = findUnansweredQuestions(state, liveSession.id)[0] || null;
      let followUp: Question | null = null;

      // Dynamic follow-up: only when not at the end and policy allows.
      if (!isBatchComplete && evaluation.score < 92) {
        const allowFollowUp = config.follow_up_policy !== 'brief' && (config.follow_up_policy === 'always' || (config.follow_up_policy === 'progressive' && evaluation.score < 80));
        if (allowFollowUp) {
          const followUpDepth = (liveSession.follow_up_depth || 0) + 1;
          if (followUpDepth <= config.max_follow_up_depth) {
            const nextDifficulty = evalResult.new_difficulty;
            const phase = resolvePhase(mode, answered, limit);
            followUp = buildFallbackForTopic({
              state,
              project: liveProject,
              session: { ...liveSession, follow_up_depth: followUpDepth },
              topic: topicKey,
              difficulty: nextDifficulty,
              orderIndex: answered + 1,
              phase,
              previousAttempt: { question: liveQuestion, attempt },
            });
            followUp.parent_question_id = liveQuestion.id;
            followUp.follow_up_depth = followUpDepth;
            state.questions[followUp.id] = followUp;
            liveSession.follow_up_depth = followUpDepth;
            // Replace the next unanswered question in-place by making it next in order (keep original around for history).
            nextQuestion = followUp;
          }
        }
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
      };

      return responsePayload;
    });
  }
  static async completeSessionReport(userId: string, sessionId: string): Promise<MockInterviewReport | null> {
    const state = await loadWorkspace(userId);
    const session = state.sessions.find((s) => s.id === sessionId && s.user_id === userId);
    if (!session) return null;
    if (session.report) return session.report;

    const project = state.projects.find((p) => p.id === session.project_id && p.user_id === userId);
    if (!project) return null;
    const attempts = getSessionAttempts(state, sessionId);
    const questions = getSessionQuestions(state, sessionId);
    const report = await generateMockInterviewReport({ session, project, attempts, questions });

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
    };
  }

  static async getMasteryProfile(userId: string): Promise<MasteryProfile> {
    const state = await loadWorkspace(userId);
    return buildMasteryProfile(state, userId);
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

  static async deleteUserData(userId: string): Promise<void> {
    await mutateWorkspace(userId, (state) => {
      const fresh = emptyWorkspace(userId, { full_name: state.profile.full_name, email: state.profile.email });
      Object.assign(state, fresh);
      return null;
    });
  }
}



