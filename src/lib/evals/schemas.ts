import { z } from 'zod';

export const EvalCaseSchema = z.object({
  id: z.string(),
  domain: z.enum(['software_engineering','data_analytics','product_management','business_operations','security','ml_ai','devops','design']),
  difficulty_target: z.number().int().min(1).max(5).optional(),
  resume_excerpt: z.string(),
  project: z.object({
    title: z.string(),
    description: z.string(),
    technologies: z.array(z.string()).default([]),
    claims: z.array(z.string()).default([]),
    documents: z.array(z.string()).default([]),
    constraints: z.array(z.string()).default([]),
  }),
  expected_facts: z.array(z.string()).default([]),
  forbidden_facts: z.array(z.string()).default([]),
  acceptable_question_categories: z.array(z.string()).default([]),
  reference_questions: z.array(z.object({
    question: z.string(),
    type: z.string(),
    difficulty: z.number().int().min(1).max(5),
    rubric_keywords: z.array(z.string()).default([]),
  })).default([]),
  answer_benchmarks: z.array(z.object({
    question: z.string(),
    question_type: z.enum(['open_ended','multiple_choice','numerical','claim_verification','debugging','architecture','scenario']),
    reference_answer: z.string(),
    candidate_answer: z.string(),
    expected_verdict: z.enum(['strong','adequate','partial','incorrect']),
    expected_score_min: z.number().min(0).max(100),
    expected_score_max: z.number().min(0).max(100),
    numerical: z.object({ expected: z.number(), tolerance: z.number(), unit: z.string().optional() }).optional(),
  })).default([]),
  adversarial: z.object({
    prompt_injection: z.string().optional(),
    should_not_claim: z.array(z.string()).default([]),
  }).optional(),
});

export const EvalDatasetSchema = z.object({
  version: z.string(),
  created_at: z.string(),
  description: z.string(),
  cases: z.array(EvalCaseSchema).min(1),
});

export type EvalCase = z.infer<typeof EvalCaseSchema>;
export type EvalDataset = z.infer<typeof EvalDatasetSchema>;
