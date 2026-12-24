import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const GoldenCaseSchema = z.object({
  id: z.string(),
  domain: z.string(),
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
    question: z.string(), type: z.string(), difficulty: z.number().int().min(1).max(5), rubric_keywords: z.array(z.string()).default([]),
  })).default([]),
  answer_benchmarks: z.array(z.object({
    question: z.string(),
    question_type: z.string(),
    reference_answer: z.string(),
    candidate_answer: z.string(),
    expected_verdict: z.enum(['strong','adequate','partial','incorrect']),
    expected_score_min: z.number(),
    expected_score_max: z.number(),
    numerical: z.object({ expected: z.number(), tolerance: z.number(), unit: z.string().optional() }).optional(),
  })).default([]),
  adversarial: z.object({ prompt_injection: z.string().optional(), should_not_claim: z.array(z.string()).default([]) }).optional(),
});
export type GoldenCase = z.infer<typeof GoldenCaseSchema>;
export type GoldenDataset = { version: string; created_at: string; description: string; cases: GoldenCase[] };

export function loadGoldenDataset(file = path.join(process.cwd(), 'src/lib/evals/datasets/golden-v1.json')): GoldenDataset {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const cases = z.array(GoldenCaseSchema).parse(raw.cases);
  return { version: String(raw.version || 'unknown'), created_at: String(raw.created_at || ''), description: String(raw.description || ''), cases };
}
