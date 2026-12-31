import {
  DimensionScores,
  InterviewMode,
  MockPhase,
  QuestionResponseFormat,
  QuestionType,
} from '@/types';

export interface InterviewModeConfig {
  id: InterviewMode;
  name: string;
  tagline: string;
  description: string;
  question_count: number;
  time_limit_seconds: number | null;
  timer_enabled: boolean;
  concise_feedback: boolean;
  follow_up_policy: 'always' | 'progressive' | 'brief';
  max_follow_up_depth: number;
  starts_at_level: 'adaptive' | 'analytical';
  question_types: QuestionType[];
  response_preferences: QuestionResponseFormat[];
  phases: MockPhase[] | null;
  report_on_complete: boolean;
  scoring_weights: DimensionScores;
  system_directive: string;
  accent: string;
}

const BALANCED_WEIGHTS: DimensionScores = {
  technical_correctness: 0.2,
  conceptual_understanding: 0.15,
  depth: 0.15,
  practical_applicability: 0.15,
  quantitative_accuracy: 0.1,
  reasoning_quality: 0.15,
  completeness: 0.05,
  clarity: 0.05,
};

const ALL_QUESTION_TYPES: QuestionType[] = [
  'multiple_choice',
  'open_ended',
  'numerical',
  'debugging',
  'architecture',
  'business_case',
  'simulation',
  'what_if',
  'compare_defend',
  'reverse_engineering',
  'cross_questioning',
  'claim_verification',
];

export const INTERVIEW_MODES: Record<InterviewMode, InterviewModeConfig> = {
  adaptive: {
    id: 'adaptive',
    name: 'Adaptive Practice',
    tagline: 'MCQ-first five-level mastery, one targeted repair at a time',
    description:
      'The core SH!T learning arena. A structured blueprint tests diverse concepts from Foundation to Expert with 85%+ MCQs, targeted concept-specific remediation, XP, streaks and mastery progression.',
    question_count: 10,
    time_limit_seconds: null,
    timer_enabled: false,
    concise_feedback: false,
    follow_up_policy: 'progressive',
    max_follow_up_depth: 1,
    starts_at_level: 'adaptive',
    question_types: ALL_QUESTION_TYPES,
    response_preferences: ['multiple_choice', 'numerical', 'open_text'],
    phases: null,
    report_on_complete: false,
    scoring_weights: BALANCED_WEIGHTS,
    system_directive:
      'Run an MCQ-first adaptive learning loop grounded in the resume. At most one shorter, easier remediation question per incorrect answer; then rotate to a different concept. Progress from Foundation to Expert without repetitive follow-up chains.',
    accent: 'violet',
  },
  interview_battle: {
    id: 'interview_battle',
    name: 'Interview Battle',
    tagline: 'A skeptical interviewer challenges every claim',
    description:
      'A demanding senior interviewer picks apart your resume claims and asks progressive follow-ups: why this approach, what alternatives you rejected, what breaks first, and what you would change.',
    question_count: 8,
    time_limit_seconds: null,
    timer_enabled: false,
    concise_feedback: false,
    follow_up_policy: 'progressive',
    max_follow_up_depth: 6,
    starts_at_level: 'adaptive',
    question_types: [
      'cross_questioning',
      'compare_defend',
      'what_if',
      'architecture',
      'debugging',
      'claim_verification',
    ],
    response_preferences: ['open_text', 'multiple_choice'],
    phases: null,
    report_on_complete: false,
    scoring_weights: {
      ...BALANCED_WEIGHTS,
      depth: 0.2,
      reasoning_quality: 0.2,
      technical_correctness: 0.15,
      practical_applicability: 0.1,
      completeness: 0.05,
    },
    system_directive:
      'Act as a tough but fair senior interviewer. Challenge the specific claims and architecture on the resume. Push back with realistic follow-ups ("You said X; how did you measure it?", "What breaks if Y doubles?", "What alternative did you reject and why?"). Do not accept buzzwords without mechanisms.',
    accent: 'rose',
  },
  rapid_fire: {
    id: 'rapid_fire',
    name: 'Rapid Fire',
    tagline: 'Timed questions, concise feedback',
    description:
      'Short timed questions across definitions, quick calculations, and debugging snippets. Feedback is concise and focused on the single concept that matters most.',
    question_count: 10,
    time_limit_seconds: 45,
    timer_enabled: true,
    concise_feedback: true,
    follow_up_policy: 'brief',
    max_follow_up_depth: 2,
    starts_at_level: 'adaptive',
    question_types: [
      'multiple_choice',
      'numerical',
      'debugging',
      'open_ended',
      'claim_verification',
    ],
    response_preferences: ['multiple_choice', 'numerical', 'open_text'],
    phases: null,
    report_on_complete: false,
    scoring_weights: {
      ...BALANCED_WEIGHTS,
      technical_correctness: 0.3,
      quantitative_accuracy: 0.2,
      clarity: 0.1,
      depth: 0.05,
    },
    system_directive:
      'Keep questions short and answerable in under 45 seconds. Expect a crisp 1-3 sentence answer or a quick calculation. Feedback must be concise (maximum 2 sentences) and name the one concept to remember.',
    accent: 'amber',
  },
  claim_defender: {
    id: 'claim_defender',
    name: 'Claim Defender',
    tagline: 'Defend every number on your resume',
    description:
      'Tests every numerical achievement, metric, and quantitative claim on your resume. You will be asked how you measured it, what baseline you used, and what happens under different assumptions.',
    question_count: 8,
    time_limit_seconds: null,
    timer_enabled: false,
    concise_feedback: false,
    follow_up_policy: 'always',
    max_follow_up_depth: 6,
    starts_at_level: 'analytical',
    question_types: [
      'claim_verification',
      'numerical',
      'cross_questioning',
      'what_if',
      'compare_defend',
    ],
    response_preferences: ['open_text', 'numerical', 'multiple_choice'],
    phases: null,
    report_on_complete: false,
    scoring_weights: {
      ...BALANCED_WEIGHTS,
      quantitative_accuracy: 0.3,
      technical_correctness: 0.2,
      reasoning_quality: 0.2,
      practical_applicability: 0.1,
      conceptual_understanding: 0.05,
    },
    system_directive:
      'Interrogate the quantitative claims on this resume. Every question must target a real number, percentage, latency, scale or metric from the project or a directly related calculation. Ask for baseline, measurement method, assumptions and arithmetic. Flag unsupported claims as unverified rather than accepting them.',
    accent: 'emerald',
  },
  scenario_lab: {
    id: 'scenario_lab',
    name: 'Scenario Lab',
    tagline: 'Real business and engineering problems',
    description:
      'Practical scenarios built on the technologies and architecture in your project. You will make decisions under constraints, calculate trade-offs, and explain what you would do next.',
    question_count: 8,
    time_limit_seconds: null,
    timer_enabled: false,
    concise_feedback: false,
    follow_up_policy: 'always',
    max_follow_up_depth: 5,
    starts_at_level: 'adaptive',
    question_types: [
      'business_case',
      'simulation',
      'architecture',
      'what_if',
      'debugging',
    ],
    response_preferences: ['open_text', 'numerical', 'multiple_choice'],
    phases: null,
    report_on_complete: false,
    scoring_weights: {
      ...BALANCED_WEIGHTS,
      practical_applicability: 0.25,
      reasoning_quality: 0.2,
      completeness: 0.1,
      technical_correctness: 0.15,
    },
    system_directive:
      'Create realistic engineering and business scenarios grounded in the project technologies and domain. State concrete constraints (traffic, budget, deadlines, team size, failure conditions). Reward practical, reasoned decisions and calculations, not definitions.',
    accent: 'blue',
  },
  weakness_hunter: {
    id: 'weakness_hunter',
    name: 'Weakness Hunter',
    tagline: 'Targeted practice on what you keep missing',
    description:
      'Focuses exclusively on your weakest concepts and repeated mistakes. It rebuilds missing prerequisites in simpler terms, then gradually returns you to the original difficulty.',
    question_count: 8,
    time_limit_seconds: null,
    timer_enabled: false,
    concise_feedback: false,
    follow_up_policy: 'always',
    max_follow_up_depth: 4,
    starts_at_level: 'adaptive',
    question_types: [
      'multiple_choice',
      'open_ended',
      'numerical',
      'debugging',
      'what_if',
      'claim_verification',
    ],
    response_preferences: ['multiple_choice', 'open_text', 'numerical'],
    phases: null,
    report_on_complete: false,
    scoring_weights: {
      ...BALANCED_WEIGHTS,
      conceptual_understanding: 0.25,
      depth: 0.2,
      completeness: 0.1,
      technical_correctness: 0.2,
      reasoning_quality: 0.1,
    },
    system_directive:
      'Focus ONLY on the weakest topics, repeated mistakes and active remediation prerequisites listed in the context. Start simpler than normal, explain missing prerequisites, and gradually increase difficulty after demonstrated understanding. Never introduce unrelated strong topics.',
    accent: 'orange',
  },
  mock_interview: {
    id: 'mock_interview',
    name: 'Mock Interview',
    tagline: 'A full structured interview with a final report',
    description:
      'A complete interview simulation: warm-up, technical depth, system design pressure and reflection. Finishes with a structured evaluation report, readiness verdict, strengths, gaps and an action plan.',
    question_count: 8,
    time_limit_seconds: null,
    timer_enabled: false,
    concise_feedback: true,
    follow_up_policy: 'progressive',
    max_follow_up_depth: 5,
    starts_at_level: 'adaptive',
    question_types: [
      'multiple_choice',
      'open_ended',
      'numerical',
      'architecture',
      'debugging',
      'business_case',
      'what_if',
      'compare_defend',
      'reverse_engineering',
      'cross_questioning',
      'claim_verification',
    ],
    response_preferences: ['open_text', 'multiple_choice', 'numerical'],
    phases: ['warmup', 'technical', 'deep_dive', 'pressure', 'reflection'],
    report_on_complete: true,
    scoring_weights: {
      ...BALANCED_WEIGHTS,
      technical_correctness: 0.2,
      conceptual_understanding: 0.15,
      depth: 0.15,
      practical_applicability: 0.15,
      reasoning_quality: 0.15,
      completeness: 0.1,
      clarity: 0.05,
      quantitative_accuracy: 0.05,
    },
    system_directive:
      'Conduct a complete structured interview. Follow the phase progression: warm-up on a claimed project/skill, technical implementation questions, deep-dive follow-ups, a pressure question with a changing constraint or failure, and a reflection question. Keep each phase grounded in the resume. Do not reveal a final score during the interview.',
    accent: 'indigo',
  },
  project_technical: {
    id: 'project_technical',
    name: 'Project Technical Interview',
    tagline: 'Deep repo-grounded technical interview with evidence',
    description:
      'A realistic project interview grounded in actual repository evidence. Tests project purpose, architecture, code decisions, debugging, security, scalability, trade-offs and ownership boundaries. Every repo-specific question is tied to evidence or explicitly labelled conceptual.',
    question_count: 10,
    time_limit_seconds: null,
    timer_enabled: false,
    concise_feedback: false,
    follow_up_policy: 'progressive',
    max_follow_up_depth: 1,
    starts_at_level: 'adaptive',
    question_types: [
      'multiple_choice',
      'open_ended',
      'numerical',
      'architecture',
      'debugging',
      'what_if',
      'compare_defend',
      'reverse_engineering',
      'cross_questioning',
      'claim_verification',
    ],
    response_preferences: ['multiple_choice', 'open_text', 'numerical'],
    phases: ['warmup', 'technical', 'deep_dive', 'pressure', 'reflection'],
    report_on_complete: true,
    scoring_weights: {
      ...BALANCED_WEIGHTS,
      technical_correctness: 0.22,
      conceptual_understanding: 0.16,
      depth: 0.16,
      practical_applicability: 0.14,
      reasoning_quality: 0.14,
      quantitative_accuracy: 0.08,
      completeness: 0.05,
      clarity: 0.05,
    },
    system_directive:
      'Conduct a realistic project-specific technical interview grounded ONLY in repository evidence. Progress from understanding to implementation to architecture/trade-offs/debugging/security/scalability. Ask how the candidate would debug/fix/extend real code paths when evidence exists. Never assume the repo proves personal authorship; ask "how would you explain/defend/extend this implementation?" not "why did you personally do it?" unless the user claimed authorship. Use at most one follow-up when an answer is incomplete; avoid repetitive chains. If evidence is insufficient, ask a clearly labelled conceptual question and never invent implementation details.',
    accent: 'cyan',
  },
};

export const MODE_ORDER: InterviewMode[] = [
  'adaptive',
  'project_technical',
  'interview_battle',
  'rapid_fire',
  'claim_defender',
  'scenario_lab',
  'weakness_hunter',
  'mock_interview',
];

export function getModeConfig(mode?: string | null): InterviewModeConfig {
  if (mode && mode in INTERVIEW_MODES) {
    return INTERVIEW_MODES[mode as InterviewMode];
  }
  return INTERVIEW_MODES.adaptive;
}

export function getModePhase(
  config: InterviewModeConfig,
  questionIndex: number,
  totalQuestions: number
): MockPhase | null {
  if (!config.phases || config.phases.length === 0) return null;
  const ratio = totalQuestions > 1 ? questionIndex / (totalQuestions - 1) : 0;
  const idx = Math.min(config.phases.length - 1, Math.floor(ratio * config.phases.length));
  return config.phases[idx];
}

export function weightedScore(
  dimensions: DimensionScores,
  weights: DimensionScores
): number {
  const keys = Object.keys(weights) as Array<keyof DimensionScores>;
  const totalWeight = keys.reduce((sum, key) => sum + weights[key], 0) || 1;
  const weighted = keys.reduce(
    (sum, key) => sum + (dimensions[key] || 0) * weights[key],
    0
  );
  return Math.max(0, Math.min(100, Math.round(weighted / totalWeight)));
}
