export type EvalSuite = 'full'|'question_generation'|'answer_grading'|'adaptive'|'model_comparison'|'regression'|'grounding';

export interface MetricResult { name: string; value: number; unit?: string; passed?: boolean; threshold?: number; details?: string; }
export interface CaseResult { caseId: string; suite: EvalSuite; passed: boolean; metrics: MetricResult[]; notes?: string[]; }
export interface EvalRunReport {
  id: string;
  version: string;
  suite: EvalSuite;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  datasetVersion: string;
  datasetSize: number;
  modelConfig?: Record<string, unknown>;
  summary: { score: number; passed: boolean; criticalFailures: string[]; warnings: string[] };
  metrics: MetricResult[];
  cases: CaseResult[];
  limitations: string[];
}
