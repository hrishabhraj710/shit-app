export type AnalysisStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type SessionStatus = 'active' | 'completed' | 'abandoned';
export type CorrectOption = 'A' | 'B' | 'C' | 'D';

export type InterviewMode =
  | 'adaptive'
  | 'interview_battle'
  | 'rapid_fire'
  | 'claim_defender'
  | 'scenario_lab'
  | 'weakness_hunter'
  | 'mock_interview'
  | 'project_technical';

export type QuestionResponseFormat = 'multiple_choice' | 'open_text' | 'numerical';

/** SH!T 2.0: transparent, evidence-based concept mastery states. */
export type MasteryState = 'unseen' | 'learning' | 'developing' | 'proficient' | 'mastered';

export type ConceptRole =
  | 'fundamental'
  | 'supporting'
  | 'implementation'
  | 'dependency'
  | 'quantitative'
  | 'failure_point'
  | 'optimization'
  | 'advanced';

export type QuestionType =
  | 'multiple_choice'
  | 'open_ended'
  | 'numerical'
  | 'debugging'
  | 'architecture'
  | 'business_case'
  | 'simulation'
  | 'what_if'
  | 'compare_defend'
  | 'reverse_engineering'
  | 'cross_questioning'
  | 'claim_verification';

export type SourceType =
  | 'resume_claim'
  | 'project_document'
  | 'implementation_detail'
  | 'skill'
  | 'general_knowledge'
  | 'conversation_history';

export type EvidenceStatus = 'verified' | 'inferred' | 'resume_only' | 'unverified' | 'general';

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export type MockPhase = 'warmup' | 'technical' | 'deep_dive' | 'pressure' | 'reflection';

export type EvaluationSource = 'ai' | 'exact_mcq' | 'exact_numeric' | 'deterministic_fallback';

export interface Profile {
  id: string;
  full_name: string;
  email?: string;
  avatar_url?: string;
  created_at: string;
  updated_at: string;
}

export interface Resume {
  id: string;
  user_id: string;
  file_name: string;
  storage_path: string;
  extracted_text?: string;
  analysis_status: AnalysisStatus;
  analysis_error?: string;
  created_at: string;
}

export interface ExtractedProjectContent {
  problem_statement?: string;
  objective?: string;
  technical_stack?: string[];
  tools_used?: string[];
  methodologies?: string[];
  implementation_details?: string[];
  important_concepts?: string[];
  quantitative_claims?: string[];
  numerical_values?: string[];
  results?: string[];
  assumptions?: string[];
  interview_topics?: string[];
  knowledge_areas?: string[];
}

export interface ClaimAssessment {
  claim: string;
  status: 'verified_by_docs' | 'resume_only' | 'inferred' | 'unverified';
  evidence?: string;
  interviewer_risk: 'low' | 'medium' | 'high';
}

export interface ProjectIntelligenceEvidenceRef {
  repo: string;
  branch: string;
  commit_sha: string;
  path: string;
  start_line?: number;
  end_line?: number;
  excerpt: string;
  identifier?: string;
  why: string;
}

export interface ProjectIntelligenceFinding {
  summary: string;
  confidence: 'verified' | 'inferred' | 'unknown';
  evidence: ProjectIntelligenceEvidenceRef[];
}

export interface ProjectIntelligenceProfile {
  version: 1;
  repo: { full_name: string; branch: string; commit_sha: string; html_url?: string };
  analyzed_at: string;
  purpose: ProjectIntelligenceFinding;
  users: ProjectIntelligenceFinding;
  stack: { languages: string[]; frameworks: string[]; dependencies: string[]; build_tools: string[]; findings: ProjectIntelligenceFinding[] };
  architecture: { frontend: ProjectIntelligenceFinding; backend: ProjectIntelligenceFinding; modules: ProjectIntelligenceFinding[]; overview: ProjectIntelligenceFinding };
  apis_integrations: { items: ProjectIntelligenceFinding[] };
  data_flow: { schema: ProjectIntelligenceFinding; entities: ProjectIntelligenceFinding[]; state_management: ProjectIntelligenceFinding };
  auth_security: { auth: ProjectIntelligenceFinding; sensitive_areas: ProjectIntelligenceFinding[] };
  core_logic: { algorithms: ProjectIntelligenceFinding[]; workflows: ProjectIntelligenceFinding[] };
  quality: { testing: ProjectIntelligenceFinding; error_handling: ProjectIntelligenceFinding; edge_cases: ProjectIntelligenceFinding };
  deployment: { config: ProjectIntelligenceFinding; observability: ProjectIntelligenceFinding };
  decisions_tradeoffs: ProjectIntelligenceFinding[];
  limitations_improvements: ProjectIntelligenceFinding[];
  evidence_index: GitHubEvidence[];
  tree_truncated?: boolean;
  files_scanned: number;
}

export type ClaimVerificationStatus = 'verified' | 'partially_supported' | 'unverified' | 'requires_clarification';

export interface ClaimVerificationRecord {
  id: string;
  claim: string;
  status: ClaimVerificationStatus;
  assessment: string;
  supporting_file_paths: string[];
  evidence: ProjectIntelligenceEvidenceRef[];
  explanation: string;
  clarification_prompt: string;
  user_clarification?: string;
  clarified_at?: string;
  original_claim: string;
}

export interface ProjectMetadata {
  raw_bullet_points?: string[];
  associated_file_names?: string[];
  explicit_resume_claims?: string[];
  supported_by_docs?: string[];
  inferred_by_ai?: string[];
  unverified_points?: string[];
  claim_assessments?: ClaimAssessment[];
  document_excerpts?: Array<{ file_name: string; excerpt: string }>;
  is_sample?: boolean;
  analysis_source?: 'ai' | 'deterministic_fallback';
  latest_evaluation_concepts?: string[];
  /** Additive GitHub evidence traceability (read-only). */
  github_repo?: { full_name: string; branch: string; commit_sha: string; analyzed_at?: string; html_url?: string; private?: boolean };
  github_evidence?: Array<{ id?: string; path: string; start_line?: number; end_line?: number; excerpt: string; kind: string; commit_sha?: string; branch?: string; repo_full_name?: string }>;
  github_snapshot_id?: string;
  /** SH!T 3.0 additive: structured repo intelligence + resume cross-validation. */
  github_intelligence?: {
    architecture: string[];
    stack: string[];
    components: Array<{ label: string; evidence_path: string }>;
    concepts: Array<{ concept: string; role: string; confidence: string; why: string; evidence_ids: string[] }>;
    challenges: string[];
    tree_truncated?: boolean;
    cross_validation: Array<{
      claim: string;
      status: 'verified' | 'partially_supported' | 'unverified' | 'requires_clarification';
      evidence_paths: string[];
      reason: string;
    }>;
  };
  /** SH!T 3.1: deep evidence-backed project intelligence profile. */
  project_intelligence?: ProjectIntelligenceProfile;
  /** SH!T 3.1: persisted claim verification records with optional user clarifications. */
  claim_verifications?: ClaimVerificationRecord[];
}

export interface Project {
  id: string;
  user_id: string;
  resume_id?: string;
  title: string;
  category: string;
  description: string;
  technologies: string[];
  extracted_content: ExtractedProjectContent;
  project_metadata: ProjectMetadata;
  current_difficulty: number; // 1 to 5
  created_at: string;
  updated_at: string;
  // Computed stats
  questions_attempted?: number;
  accuracy_rate?: number;
  average_score?: number;
  last_practiced_at?: string | null;
  topic_count?: number;
}

export interface ProjectFile {
  id: string;
  user_id: string;
  project_id?: string | null;
  file_name: string;
  storage_path: string;
  extracted_text?: string;
  file_type: string;
  created_at: string;
}

export interface NumericSpec {
  expected: number;
  tolerance?: number; // absolute tolerance
  acceptable_range?: [number, number];
  unit?: string;
  formula_hint?: string;
}

export interface QuestionRubric {
  expected_points: string[];
  required_concepts?: string[];
  common_mistakes?: string[];
  numeric?: NumericSpec | null;
}

export interface QuestionOption {
  key: CorrectOption;
  text: string;
}

export interface Question {
  id: string;
  user_id: string;
  project_id: string;
  session_id: string;
  question_text: string;
  /** Kept for backwards compatibility; empty for open-ended questions. */
  options: [string, string, string, string] | string[];
  /** Kept for backwards compatibility; absent for open-ended questions. */
  correct_option?: CorrectOption;
  response_format?: QuestionResponseFormat;
  explanation: string;
  topic: string;
  difficulty: number; // 1 to 5
  question_type: QuestionType | string;
  source_reference?: string;
  source_type?: SourceType;
  evidence_status?: EvidenceStatus;
  evidence_excerpt?: string;
  /** Additive traceability for repo-grounded questions. */
  evidence_ids?: string[];
  repo_full_name?: string;
  repo_branch?: string;
  repo_commit_sha?: string;
  learning_objective?: string;
  rubric?: QuestionRubric;
  generation_source?: 'ai' | 'deterministic_fallback';
  generation_model?: string;
  mode?: InterviewMode;
  phase?: MockPhase | null;
  order_index: number;
  parent_question_id?: string | null;
  follow_up_depth?: number;
  /** SH!T 2.0: single targeted remediation question generated after a gap. */
  is_remediation?: boolean;
  concept_id?: string;
  blueprint_objective?: string;
  created_at: string;
}

export interface ConceptNode {
  id: string;
  concept: string;
  topic: string;
  role: ConceptRole;
  parent_id: string | null;
  related_ids: string[];
  prerequisite_ids: string[];
  difficulty: number;
  learning_objective: string;
  source: SourceType;
  source_excerpt?: string;
  mastery_state: MasteryState;
}

export interface ConceptMap {
  version: 1;
  project_id: string;
  fingerprint: string;
  generated_at: string;
  concepts: ConceptNode[];
}

export interface QuestionBlueprintItem {
  order_index: number;
  concept_id: string;
  topic: string;
  difficulty: number;
  response_format: QuestionResponseFormat;
  question_type: QuestionType;
  learning_objective: string;
  remediation_for?: string | null;
}

export interface QuestionBlueprint {
  version: 1;
  project_id: string;
  session_id: string;
  objective: string;
  mcq_ratio_target: number;
  items: QuestionBlueprintItem[];
  created_at: string;
}

export interface ConceptProgress {
  confidence: number;
  state: MasteryState;
  difficulty: number;
  streak: number;
  attempts: number;
  correct: number;
  score_sum: number;
  last_at: string;
}

export interface GameplayState {
  xp_total: number;
  xp_by_project: Record<string, number>;
  correct_answer_streak: number;
  best_correct_answer_streak: number;
  level: number;
  achievements: string[];
  concepts: Record<string, ConceptProgress>;
  updated_at: string;
}

export interface GameplayAward {
  xp_gained: number;
  xp_total: number;
  level: number;
  correct_answer_streak: number;
  best_correct_answer_streak: number;
  mastery_state: MasteryState;
  concept_confidence: number;
  concept_difficulty: number;
  achievements_unlocked: string[];
  misconception: string;
  remediation_needed: boolean;
  direction: 'promote' | 'maintain' | 'remediate' | 'recover';
  reason: string;
  /** Additive: scoring breakdown (server-validated). */
  base_xp?: number;
  speed_bonus_xp?: number;
  response_time_ms?: number;
}

export type DimensionScores = {
  technical_correctness: number;
  conceptual_understanding: number;
  depth: number;
  practical_applicability: number;
  quantitative_accuracy: number;
  reasoning_quality: number;
  completeness: number;
  clarity: number;
};

export type EvaluationVerdict = 'strong' | 'adequate' | 'partial' | 'incorrect';

export interface AnswerEvaluation {
  score: number; // 0 to 100
  is_correct: boolean;
  verdict: EvaluationVerdict;
  dimension_scores: DimensionScores;
  correct_points: string[];
  missing_concepts: string[];
  incorrect_points: string[];
  ideal_answer: string;
  concept_to_revise: string;
  next_recommended_question: string;
  concept_gap?: string;
  confidence_note?: string;
  evaluation_source: EvaluationSource;
  rubric_version: string;
  evaluated_at: string;
}

export interface UserResponse {
  selected_option?: CorrectOption;
  text?: string;
  numeric_value?: number;
  unit?: string;
}

export interface AnswerAttempt {
  difficulty_after?: number;
  id: string;
  user_id: string;
  project_id: string;
  session_id: string;
  question_id: string;
  mode?: InterviewMode;
  response?: UserResponse;
  /** Legacy field kept for old records. */
  selected_option?: CorrectOption | null;
  is_correct: boolean;
  score?: number;
  difficulty_at_attempt: number;
  topic: string;
  question_type?: string;
  evaluation?: AnswerEvaluation;
  time_spent_ms?: number;
  confidence?: ConfidenceLevel | null;
  answered_at: string;
  /** SH!T 3.0 additive: persisted server-validated scoring breakdown. */
  base_xp?: number;
  speed_bonus_xp?: number;
  response_time_ms?: number;
}

export interface RemediationState {
  active: boolean;
  original_difficulty: number;
  prerequisite: string;
  reason: string;
  started_at: string;
  strong_streak: number;
}

export interface MistakePattern {
  concept: string;
  count: number;
  last_at: string;
}

export interface ScoreHistoryPoint {
  date: string;
  score: number;
  difficulty: number;
  accuracy: number;
}

export interface TopicMastery {
  id: string;
  user_id: string;
  project_id: string;
  topic: string;
  current_difficulty: number; // 1 to 5
  mastery_score: number; // 0 to 100
  correct_count: number;
  incorrect_count: number;
  consecutive_correct: number;
  consecutive_incorrect: number;
  accuracy: number; // 0 to 100 percentage
  attempts?: number;
  total_score_sum?: number;
  average_score?: number;
  total_time_ms?: number;
  average_time_ms?: number;
  confidence_sum?: number;
  confidence_count?: number;
  remediation?: RemediationState | null;
  mistake_patterns?: MistakePattern[];
  score_history?: ScoreHistoryPoint[];
  last_practiced_at?: string | null;
  updated_at: string;
}

export interface UserStreak {
  id: string;
  user_id: string;
  current_streak: number;
  longest_streak: number;
  last_activity_date?: string | null;
  updated_at: string;
}

export interface DashboardMetrics {
  total_questions_answered: number;
  highest_difficulty_unlocked: number;
  current_streak: number;
  overall_accuracy: number;
  total_projects: number;
  average_score: number;
  strongest_topics: { topic: string; accuracy: number; level: number }[];
  weakest_topics: { topic: string; accuracy: number; level: number }[];
  sessions_completed?: number;
  mock_interviews_completed?: number;
  /** SH!T 2.0 gameplay summary (additive). */
  gameplay?: GameplayState | null;
}

export interface RevisionItem {
  id: string;
  concept: string;
  topic: string;
  project_id: string;
  project_title: string;
  priority: 'high' | 'medium' | 'low';
  reason: string;
  prerequisite?: string;
  action: 'remedial_question' | 'revisit_level' | 'claim_practice' | 'timed_drill';
  recommended_level: number;
}

export interface MasteryProfile {
  user_id: string;
  generated_at: string;
  project_mastery: Array<{
    project_id: string;
    title: string;
    attempts: number;
    accuracy: number;
    average_score: number;
    mastery_score: number;
    current_level: number;
    mastered_topics: number;
    total_topics: number;
    trend: number;
  }>;
  topic_mastery: Array<{
    topic: string;
    project_id: string;
    project_title: string;
    accuracy: number;
    average_score: number;
    current_level: number;
    mastery_score: number;
    attempts: number;
    average_time_ms: number;
    trend: number;
    remediation_active: boolean;
  }>;
  difficulty_performance: Array<{
    level: number;
    name: string;
    attempts: number;
    accuracy: number;
    average_score: number;
  }>;
  repeated_mistakes: Array<{
    concept: string;
    topic: string;
    count: number;
    last_at: string;
    project_id: string;
    prerequisite?: string;
  }>;
  time_stats: {
    average_time_ms: number;
    median_time_ms: number;
    by_level: Array<{ level: number; average_time_ms: number }>;
  };
  improvement: {
    window: number;
    delta_score: number;
    delta_accuracy: number;
    direction: 'improving' | 'steady' | 'declining';
    points: Array<{ date: string; score: number; accuracy: number }>;
  };
  confidence: {
    average_confidence: number | null;
    calibration_gap: number | null;
    by_level: Array<{ confidence: ConfidenceLevel; attempts: number; average_score: number }>;
  };
  revision_plan: RevisionItem[];
  /** SH!T 2.0 additive concept mastery & gameplay state. */
  gameplay?: GameplayState | null;
  concept_maps?: Record<string, ConceptMap>;
}

export interface ClaimAssessmentResult {
  claim: string;
  status: 'verified_by_docs' | 'resume_only' | 'inferred' | 'unverified';
}

export interface AIResumeAnalysisResult {
  analysis_source?: 'ai' | 'deterministic_fallback';
  candidate_name: string;
  education: Array<{ degree: string; institution: string; year?: string }>;
  skills: string[];
  technical_tools: string[];
  internships: Array<{
    title: string;
    organization: string;
    period?: string;
    description: string;
    skills: string[];
  }>;
  work_experience: Array<{
    role: string;
    company: string;
    period?: string;
    achievements: string[];
  }>;
  projects: Array<{
    title: string;
    category: string;
    description: string;
    problem_statement: string;
    objective: string;
    technologies: string[];
    tools_used: string[];
    methodologies: string[];
    implementation_details: string[];
    important_concepts: string[];
    quantitative_claims: string[];
    numerical_values: string[];
    results: string[];
    assumptions: string[];
    interview_topics: string[];
    associated_file_names?: string[];
    evidence_notes?: string[];
    unverified_points?: string[];
    claim_assessments?: ClaimAssessment[];
  }>;
}

export interface MockQuestionSummary {
  question_id: string;
  topic: string;
  difficulty: number;
  question_type: string;
  score: number;
  verdict: EvaluationVerdict;
  question_preview: string;
}

export interface ProjectMasteryReport {
  overall_score: number;
  interview_score: number;
  accuracy: number;
  difficulty_achieved: number;
  average_response_time_ms: number;
  xp_earned: number;
  readiness: 'strong_hire' | 'ready' | 'needs_practice' | 'not_ready';
  summary: string;
  competency_scores: Record<string, number>;
  dimensions: {
    technical_correctness: number;
    concept_understanding: number;
    implementation_reasoning: number;
    debugging_ability: number;
    architecture_clarity: number;
    tradeoff_reasoning: number;
    communication_clarity: number;
  };
  strengths: string[];
  gaps: string[];
  action_plan: string[];
  concept_mastery_changes: Array<{ concept: string; before?: MasteryState; after: MasteryState; score: number }>;
  concepts_mastered: string[];
  concepts_improved: string[];
  recommended_next_challenges: string[];
  question_summaries: MockQuestionSummary[];
  generated_by: 'ai' | 'deterministic_fallback';
  generated_at: string;
  report_kind?: 'mock_interview' | 'project_technical';
}

export type MockInterviewReport = ProjectMasteryReport;

export interface PracticeSession {
  id: string;
  user_id: string;
  project_id: string;
  status: SessionStatus;
  mode?: InterviewMode;
  batch_number: number;
  question_limit?: number;
  time_limit_seconds?: number | null;
  questions_attempted: number;
  correct_answers: number;
  total_score_sum?: number;
  started_at: string;
  completed_at?: string | null;
  updated_at?: string;
  current_question_id?: string | null;
  current_phase?: MockPhase | null;
  manual_level?: number | null;
  selected_topic?: string | null;
  follow_up_depth?: number;
  /** SH!T 2.0: max one automatic follow-up per original question. */
  follow_up_parent_ids?: string[];
  blueprint?: QuestionBlueprint | null;
  xp_earned?: number;
  concepts_improved?: string[];
  concepts_mastered?: string[];
  recommended_next_challenge?: string | null;
  covered_claims?: string[];
  report?: MockInterviewReport | null;
}

export interface SubmitAnswerPayload {
  session_id: string;
  project_id: string;
  question_id: string;
  selected_option?: CorrectOption;
  response?: UserResponse;
  confidence?: ConfidenceLevel | null;
  time_spent_ms?: number;
}

export interface FollowUpSuggestion {
  question: string;
  rationale: string;
  target_topic: string;
  target_level: number;
}

export interface SubmitAnswerResponse {
  is_correct: boolean;
  correct_option?: CorrectOption;
  explanation: string;
  learning_objective?: string;
  concept_gap?: string;
  evaluation: AnswerEvaluation;
  difficulty_update?: {
    topic: string;
    old_difficulty: number;
    new_difficulty: number;
    direction: 'promoted' | 'remediated' | 'maintained' | 'remediation_active' | 'remediation_complete';
    reason: string;
  };
  session_stats: {
    questions_attempted: number;
    correct_answers: number;
    total_questions: number;
    average_score: number;
    is_batch_complete: boolean;
    is_session_complete: boolean;
  };
  next_question?: Question | null;
  follow_up?: Question | null;
  report?: MockInterviewReport | null;
  /** SH!T 2.0 gameplay feedback (additive; legacy clients ignore these fields). */
  gameplay?: GameplayAward | null;
  concepts_improved?: string[];
  concepts_mastered?: string[];
  recommended_next_challenge?: string | null;
}

export interface GenerateBatchPayload {
  project_id: string;
  session_id?: string;
  mode?: InterviewMode;
  manual_level?: number | null;
  topic?: string | null;
  question_limit?: number;
}

export interface ResetProjectPayload {
  project_id: string;
  reset_type: 'difficulty_only' | 'full_practice';
}

export type GitHubRepoVisibility = 'public' | 'private' | 'unknown';

export interface GitHubConnection {
  provider: 'github';
  connected: boolean;
  username?: string;
  avatar_url?: string;
  scopes?: string[];
  /** Encrypted access token (AES-GCM). Never expose to clients. */
  token_ciphertext?: string;
  token_iv?: string;
  token_tag?: string;
  token_expires_at?: string | null;
  created_at: string;
  updated_at: string;
  revoked_at?: string | null;
  last_error?: string | null;
}

export interface GitHubRepoRef {
  id: number;
  owner: string;
  name: string;
  full_name: string;
  private: boolean;
  default_branch?: string;
  html_url?: string;
  description?: string | null;
  updated_at?: string | null;
  pushed_at?: string | null;
}

export interface GitHubEvidence {
  id: string;
  repo_full_name: string;
  branch: string;
  commit_sha: string;
  path: string;
  start_line?: number;
  end_line?: number;
  excerpt: string;
  kind: 'readme' | 'dependency' | 'config' | 'source' | 'test' | 'doc' | 'api' | 'ci' | 'other';
  captured_at: string;
}

export interface GitHubInferredConcept {
  id: string;
  concept: string;
  role: ConceptRole;
  confidence: 'verified' | 'inferred' | 'unverified';
  evidence_ids: string[];
  why: string;
}

export interface GitHubRepoSnapshot {
  id: string;
  user_id: string;
  repo: GitHubRepoRef;
  branch: string;
  commit_sha: string;
  analyzed_at: string;
  scanner_version: string;
  file_count_scanned: number;
  files_skipped: number;
  /** True when GitHub's recursive tree API truncated its response. */
  tree_truncated?: boolean;
  evidence: GitHubEvidence[];
  concepts: GitHubInferredConcept[];
  summary: {
    languages: string[];
    frameworks: string[];
    dependencies: string[];
    scripts: string[];
    architecture_signals: string[];
    api_signals: string[];
    data_signals: string[];
    auth_signals: string[];
    testing_signals: string[];
    infra_signals: string[];
    risky_claim_signals: string[];
    readme_summary?: string;
  };
  /** SH!T 3.1 additive deep profile (deterministic, evidence-backed). */
  intelligence_profile?: ProjectIntelligenceProfile;
}

export interface GitHubIngestionJob {
  id: string;
  user_id: string;
  repo_full_name: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'canceled';
  stage: string;
  progress: number;
  error?: string | null;
  cancel_requested?: boolean;
  snapshot_id?: string;
  created_at: string;
  updated_at: string;
  started_at?: string | null;
  completed_at?: string | null;
}

export interface UploadJob {
  id: string;
  user_id: string;
  file_name: string;
  project_file_names: string[];
  status: 'queued' | 'extracting' | 'analyzing' | 'structuring' | 'completed' | 'failed';
  stage: string;
  progress: number;
  error?: string;
  resume_id?: string;
  project_ids?: string[];
  candidate_name?: string;
  /** Optional additive source. */
  source?: 'resume' | 'github' | 'combined';
  github_snapshot_id?: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceState {
  usage?: { firstDay:string; lastDay:string; returned:boolean; failures:number; deleted?:boolean };
  quickQuiz?: import('../lib/quiz/engine').RecordBook;
  version: 2;
  profile: Profile;
  resumes: Resume[];
  projects: Project[];
  files: ProjectFile[];
  sessions: PracticeSession[];
  questions: Record<string, Question>;
  attempts: AnswerAttempt[];
  topicMasteries: TopicMastery[];
  streaks: UserStreak;
  uploadJobs: UploadJob[];
  daily_stats: Record<string, { attempts: number; score_sum: number; correct: number }>;
  /** SH!T 2.0 optional intelligence caches; safe defaults for legacy workspaces. */
  conceptMaps?: Record<string, ConceptMap>;
  gameplay?: GameplayState;
  /** Additive GitHub integration (read-only). */
  githubConnection?: GitHubConnection | null;
  githubSnapshots?: Record<string, GitHubRepoSnapshot>;
  githubJobs?: GitHubIngestionJob[];
  created_at: string;
  updated_at: string;
}

export interface HistoryPage {
  items: Array<{
    id: string;
    project_id: string;
    project_title: string;
    question_id: string;
    topic: string;
    question_type: string;
    difficulty: number;
    score: number;
    is_correct: boolean;
    verdict: EvaluationVerdict;
    time_spent_ms: number;
    confidence?: ConfidenceLevel | null;
    answered_at: string;
    mode?: InterviewMode;
    question_preview: string;
  }>;
  next_cursor: string | null;
  total: number;
}

export interface SessionSummary {
  id: string;
  project_id: string;
  project_title: string;
  mode: InterviewMode;
  status: SessionStatus;
  questions_attempted: number;
  correct_answers: number;
  average_score: number;
  started_at: string;
  completed_at?: string | null;
  report?: MockInterviewReport | null;
}

/** SH!T 3.0: single consolidated, persisted-data-only dashboard payload. */
export interface DashboardOverview {
  user: { full_name: string; email: string; is_demo?: boolean };
  metrics: DashboardMetrics;
  mastery: MasteryProfile;
  projects: Project[];
  resumes: Resume[];
  recentAttempts: HistoryPage['items'];
  sessions: SessionSummary[];
  summary: {
    average_response_time_ms: number | null;
    total_speed_bonus_xp: number;
    total_base_xp: number;
    concept_mastery: { mastered: number; proficient: number; developing: number; learning: number; unseen: number; total: number };
    level_progress: { level: number; xp_total: number; xp_into_level: number; xp_per_level: number; xp_to_next: number };
    recommended_next_challenge: {
      concept: string;
      project_id: string;
      project_title: string;
      reason: string;
      mode: InterviewMode;
    } | null;
    resume_status: { count: number; latest_file_name: string | null; latest_status: string | null; uploaded_at: string | null };
    github_status: {
      configured: boolean;
      connected: boolean;
      username: string | null;
      snapshot_count: number;
      latest_repo: string | null;
      latest_analyzed_at: string | null;
    };
  };
}

