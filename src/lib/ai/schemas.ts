import { z } from 'zod';

const stringArray = z.array(z.string().trim().min(1)).default([]);

const numericSpecSchema = z
  .object({
    expected: z.coerce.number(),
    tolerance: z.coerce.number().nonnegative().optional(),
    acceptable_range: z.tuple([z.coerce.number(), z.coerce.number()]).optional(),
    unit: z.string().optional(),
    formula_hint: z.string().optional(),
  })
  .optional()
  .nullable();

export const claimAssessmentSchema = z.object({
  claim: z.string().trim().min(1),
  status: z.enum(['verified_by_docs', 'resume_only', 'inferred', 'unverified']),
  evidence: z.string().optional(),
  interviewer_risk: z.enum(['low', 'medium', 'high']).default('medium'),
});

export const resumeAnalysisSchema = z.object({
  candidate_name: z.string().trim().min(1).default('Candidate'),
  education: z
    .array(
      z.object({
        degree: z.string().default(''),
        institution: z.string().default(''),
        year: z.string().optional(),
      })
    )
    .default([]),
  skills: stringArray,
  technical_tools: stringArray,
  internships: z
    .array(
      z.object({
        title: z.string().default(''),
        organization: z.string().default(''),
        period: z.string().optional(),
        description: z.string().default(''),
        skills: stringArray,
      })
    )
    .default([]),
  work_experience: z
    .array(
      z.object({
        role: z.string().default(''),
        company: z.string().default(''),
        period: z.string().optional(),
        achievements: stringArray,
      })
    )
    .default([]),
  projects: z
    .array(
      z.object({
        title: z.string().trim().min(1),
        category: z.string().default('Technical Project'),
        description: z.string().default(''),
        problem_statement: z.string().default(''),
        objective: z.string().default(''),
        technologies: stringArray,
        tools_used: stringArray,
        methodologies: stringArray,
        implementation_details: stringArray,
        important_concepts: stringArray,
        quantitative_claims: stringArray,
        numerical_values: stringArray,
        results: stringArray,
        assumptions: stringArray,
        interview_topics: stringArray,
        associated_file_names: stringArray,
        evidence_notes: stringArray,
        unverified_points: stringArray,
        claim_assessments: z.array(claimAssessmentSchema).default([]),
      })
    )
    .default([]),
});

export const questionRubricSchema = z
  .object({
    expected_points: stringArray,
    required_concepts: stringArray,
    common_mistakes: stringArray,
    numeric: numericSpecSchema,
  })
  .default({
    expected_points: [],
    required_concepts: [],
    common_mistakes: [],
    numeric: null,
  });

export const generatedQuestionSchema = z
  .object({
    question_text: z.string().trim().min(12),
    response_format: z
      .enum(['multiple_choice', 'open_text', 'numerical'])
      .default('open_text'),
    question_type: z.string().trim().min(1).default('open_ended'),
    options: z.array(z.string().trim().min(1)).optional().default([]),
    correct_option: z.enum(['A', 'B', 'C', 'D']).optional(),
    explanation: z.string().trim().min(1),
    topic: z.string().trim().min(1),
    difficulty: z.coerce.number().int().min(1).max(5),
    source_reference: z.string().trim().min(1),
    source_type: z
      .enum([
        'resume_claim',
        'project_document',
        'implementation_detail',
        'skill',
        'general_knowledge',
        'conversation_history',
      ])
      .default('implementation_detail'),
    evidence_status: z
      .enum(['verified', 'inferred', 'resume_only', 'unverified', 'general'])
      .default('inferred'),
    evidence_excerpt: z.string().optional().default(''),
    learning_objective: z.string().trim().min(1),
    rubric: questionRubricSchema,
  })
  .superRefine((q, ctx) => {
    if (q.response_format === 'multiple_choice') {
      if (!Array.isArray(q.options) || q.options.length !== 4) {
        ctx.addIssue({
          code: 'custom',
          message: 'Multiple-choice questions require exactly 4 options',
          path: ['options'],
        });
      } else if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) {
        ctx.addIssue({
          code: 'custom',
          message: 'Multiple-choice options must be distinct',
          path: ['options'],
        });
      }
      if (!q.correct_option) {
        ctx.addIssue({
          code: 'custom',
          message: 'Multiple-choice questions require correct_option (A-D)',
          path: ['correct_option'],
        });
      }
    }
    if (q.response_format === 'numerical') {
      if (!q.rubric?.numeric) {
        ctx.addIssue({
          code: 'custom',
          message: 'Numerical questions require rubric.numeric.expected',
          path: ['rubric', 'numeric'],
        });
      }
    }
  });

export const generatedQuestionBatchSchema = z.object({
  questions: z.array(generatedQuestionSchema).min(1).max(12),
});

export const dimensionScoresSchema = z.object({
  technical_correctness: z.coerce.number().min(0).max(100).default(0),
  conceptual_understanding: z.coerce.number().min(0).max(100).default(0),
  depth: z.coerce.number().min(0).max(100).default(0),
  practical_applicability: z.coerce.number().min(0).max(100).default(0),
  quantitative_accuracy: z.coerce.number().min(0).max(100).default(0),
  reasoning_quality: z.coerce.number().min(0).max(100).default(0),
  completeness: z.coerce.number().min(0).max(100).default(0),
  clarity: z.coerce.number().min(0).max(100).default(0),
});

export const aiEvaluationSchema = z.object({
  score: z.coerce.number().min(0).max(100),
  verdict: z.enum(['strong', 'adequate', 'partial', 'incorrect']).optional(),
  dimension_scores: dimensionScoresSchema,
  correct_points: stringArray,
  missing_concepts: stringArray,
  incorrect_points: stringArray,
  ideal_answer: z.string().trim().min(1),
  concept_to_revise: z.string().trim().min(1),
  next_recommended_question: z.string().trim().min(1),
  concept_gap: z.string().optional(),
  confidence_note: z.string().optional(),
});

export const mockReportSchema = z.object({
  overall_score: z.coerce.number().min(0).max(100),
  readiness: z.enum(['strong_hire', 'ready', 'needs_practice', 'not_ready']),
  summary: z.string().trim().min(20),
  competency_scores: z.record(z.string(), z.coerce.number().min(0).max(100)),
  strengths: stringArray,
  gaps: stringArray,
  action_plan: stringArray,
});

export const followUpSuggestionSchema = z.object({
  question: z.string().trim().min(10),
  rationale: z.string().trim().min(1),
  target_topic: z.string().trim().min(1),
  target_level: z.coerce.number().int().min(1).max(5),
});

export const aiExplainSchema = z.object({
  explanation: z.string().trim().min(1),
  concept_gap: z.string().nullable().optional(),
});

export type ResumeAnalysisAI = z.infer<typeof resumeAnalysisSchema>;
export type GeneratedQuestionAI = z.infer<typeof generatedQuestionSchema>;
export type AIEvaluationResponse = z.infer<typeof aiEvaluationSchema>;
export type AIExplainResponse = z.infer<typeof aiExplainSchema>;
export type AIMockReport = z.infer<typeof mockReportSchema>;
export type FollowUpSuggestionAI = z.infer<typeof followUpSuggestionSchema>;
