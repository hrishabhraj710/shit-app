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
  | 'mock_interview';

export type QuestionResponseFormat = 'multiple_choice' | 'open_text' | 'numerical';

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
  learning_objective?: string;
  rubric?: QuestionRubric;
  generation_source?: 'ai' | 'deterministic_fallback';
  mode?: InterviewMode;
  phase?: MockPhase | null;
  order_index: number;
  parent_question_id?: string | null;
  follow_up_depth?: number;
  created_at: string;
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

export interface MockInterviewReport {
  overall_score: number;
  readiness: 'strong_hire' | 'ready' | 'needs_practice' | 'not_ready';
  summary: string;
  competency_scores: Record<string, number>;
  strengths: string[];
  gaps: string[];
  action_plan: string[];
  question_summaries: MockQuestionSummary[];
  generated_by: 'ai' | 'deterministic_fallback';
  generated_at: string;
}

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
  created_at: string;
  updated_at: string;
}

export interface WorkspaceState {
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
