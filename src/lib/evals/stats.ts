export interface RunStats {
  runs: number;
  mean: number;
  stdDev: number;
  ci95Low: number;
  ci95High: number;
  min: number;
  max: number;
  values: number[];
}

export function computeRunStats(values: number[]): RunStats {
  const n = values.length;
  if (n === 0) return { runs: 0, mean: 0, stdDev: 0, ci95Low: 0, ci95High: 0, min: 0, max: 0, values: [] };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? values.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1) : 0;
  const stdDev = Math.sqrt(variance);
  // 95% CI using normal approximation (z=1.96); small samples are explicitly flagged by `runs`.
  const margin = n > 1 ? 1.96 * (stdDev / Math.sqrt(n)) : 0;
  return {
    runs: n,
    mean: Number(mean.toFixed(2)),
    stdDev: Number(stdDev.toFixed(2)),
    ci95Low: Number(Math.max(0, mean - margin).toFixed(2)),
    ci95High: Number(Math.min(100, mean + margin).toFixed(2)),
    min: Number(Math.min(...values).toFixed(2)),
    max: Number(Math.max(...values).toFixed(2)),
    values: values.map((v) => Number(v.toFixed(2))),
  };
}

export interface RegressionCheck {
  metric: string;
  baseline: number;
  current: number;
  delta: number;
  maxAllowedDrop: number;
  regressed: boolean;
}

export function checkRegressions(current: Record<string, number>, baseline: Record<string, number>): RegressionCheck[] {
  const thresholds: Record<string, number> = {
    grounding_rate: 5,
    hallucination_rate: 0,
    numerical_evaluation_accuracy: 1,
    human_ai_grading_agreement: 5,
    question_relevance_rate: 5,
    follow_up_reference_rate: 5,
    prompt_injection_block_rate: 0,
    difficulty_transition_accuracy: 0,
  };
  const checks: RegressionCheck[] = [];
  for (const [metric, maxAllowedDrop] of Object.entries(thresholds)) {
    if (typeof current[metric] !== 'number' || typeof baseline[metric] !== 'number') continue;
    const delta = Number((current[metric] - baseline[metric]).toFixed(2));
    checks.push({ metric, baseline: baseline[metric], current: current[metric], delta, maxAllowedDrop, regressed: delta < -maxAllowedDrop });
  }
  return checks;
}
