
export interface Metric { name: string; value: number; unit?: string; threshold?: number; passed?: boolean; details?: string }
export interface CaseResult { caseId: string; suite: string; passed: boolean; metrics: Metric[]; notes: string[] }
export interface EvalReport {
  id: string; version: string; suite: string; startedAt: string; finishedAt: string; durationMs: number;
  datasetVersion: string; datasetSize: number; summary: { score: number; passed: boolean; criticalFailures: string[]; warnings: string[] };
  metrics: Metric[]; cases: CaseResult[]; limitations: string[]; modelConfig?: Record<string, unknown>;
  execution?: { mode: string; repeats: number; run: number; llmJudgeStatus?: string; promptInjectionStatus?: string };
}

const STOP = new Set(['the','a','an','and','or','to','of','in','on','for','with','by','is','are','was','were','be','it','this','that','as','at','from','how','what','why','did','you','your']);

export function normalize(s: string): string { return (s || '').toLowerCase().replace(/[^a-z0-9%\.\s]/g,' ').replace(/\s+/g,' ').trim(); }
export function tokens(s: string): string[] { return normalize(s).split(' ').filter(t => t.length > 2 && !STOP.has(t)); }
export function jaccard(a: string, b: string): number {
  const A = new Set(tokens(a)); const B = new Set(tokens(b));
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0; for (const t of A) if (B.has(t)) inter++;
  const union = new Set([...A,...B]).size; return union ? inter/union : 0;
}
export function containsNumberNear(text: string, expected: number, tolerance: number): boolean {
  const nums = (text.match(/-?\d+(?:\.\d+)?/g) || []).map(Number).filter(n=>Number.isFinite(n));
  return nums.some(n => Math.abs(n-expected) <= tolerance);
}
export function extractNumbers(text: string): number[] { return (text.match(/-?\d+(?:\.\d+)?/g) || []).map(Number).filter(n=>Number.isFinite(n)); }

export function pct(n: number, d: number): number { return d === 0 ? 0 : Number(((n/d)*100).toFixed(2)); }
export function avg(nums: number[]): number { return nums.length ? Number((nums.reduce((a,b)=>a+b,0)/nums.length).toFixed(2)) : 0; }
