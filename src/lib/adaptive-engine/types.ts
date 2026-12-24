import { ConfidenceLevel, MistakePattern, RemediationState, ScoreHistoryPoint } from '@/types';

export const LEVELS = [
  {
    level: 1,
    name: 'Foundation',
    focus: 'Definitions, fundamental concepts, terminology and core principles',
  },
  {
    level: 2,
    name: 'Application',
    focus: 'Implementation decisions, tools, workflows, architecture understanding and examples',
  },
  {
    level: 3,
    name: 'Analytical',
    focus: 'Numerical problems, KPI calculations, data interpretation, statistical reasoning and claim verification',
  },
  {
    level: 4,
    name: 'Challenger',
    focus: 'Why this approach, rejected alternatives, failure modes, assumptions and changing constraints',
  },
  {
    level: 5,
    name: 'Expert',
    focus: 'System design, scalability, trade-offs, failure scenarios, optimization and unpredictable follow-ups',
  },
] as const;

export const LEVEL_NAMES: Record<number, string> = {
  1: 'Foundation',
  2: 'Application',
  3: 'Analytical',
  4: 'Challenger',
  5: 'Expert',
};

export const LEVEL_DESCRIPTIONS: Record<number, string> = {
  1: 'Definitions, fundamental concepts, basic terminology, core principles.',
  2: 'Implementation decisions, tools, workflows, architecture, practical examples.',
  3: 'Numerical problems, KPI calculations, data interpretation, statistical reasoning, quantitative claim verification.',
  4: 'Why this approach, alternatives rejected, failure modes, assumptions, changing constraints.',
  5: 'System design, scalability, trade-offs, failure scenarios, optimization under constraints, unpredictable follow-ups.',
};

export interface DifficultyEvaluationInput {
  score: number;
  isCorrect?: boolean;
  timeMs?: number;
  confidence?: ConfidenceLevel | null;
  concept?: string;
  missingConcept?: string;
  now?: string;
}

export interface DifficultyEvaluationResult {
  new_difficulty: number;
  new_consecutive_correct: number;
  new_consecutive_incorrect: number;
  new_correct_count: number;
  new_incorrect_count: number;
  new_accuracy: number;
  new_mastery_score: number;
  direction:
    | 'promoted'
    | 'remediated'
    | 'maintained'
    | 'remediation_active'
    | 'remediation_complete';
  reason: string;
  new_attempts: number;
  new_average_score: number;
  new_total_score_sum: number;
  new_total_time_ms: number;
  new_average_time_ms: number;
  new_confidence_sum: number;
  new_confidence_count: number;
  remediation: RemediationState | null;
  mistake_patterns: MistakePattern[];
  score_history: ScoreHistoryPoint[];
  last_practiced_at: string;
}
