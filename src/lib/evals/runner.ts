import fs from 'node:fs';
import path from 'node:path';
import { loadGoldenDataset } from './dataset';
import { runQuestionGenerationEval } from './runners/question-generation';
import { runAnswerGradingEval } from './runners/answer-grading';
import { runDifficultyAdaptiveEval } from './runners/difficulty-adaptive';
import { runFollowUpEval } from './runners/follow-up';
import { runPromptInjectionEval } from './runners/prompt-injection';
import { runLLMJudgeEval } from './runners/llm-judge';
import { runShit2Eval } from './runners/shit2-adaptive';
import { runMockAIEval } from './runners/mock-ai';
import { liveProjectProbe, projectEvidenceMetrics } from './runners/project-evidence';
import { computeRunStats, checkRegressions, type RunStats, type RegressionCheck } from './stats';
import type { EvalReport, Metric } from './metrics/common';
import { getRouterConfig } from '../ai/model-config';
import { externalAICallsDisabled, isAIFeatureAvailable } from '../ai/openrouter';

const REPORTS_DIR = path.join(process.cwd(), 'src/lib/evals/reports');
const BASELINE_PATH = path.join(process.cwd(), 'src/lib/evals/baselines/baseline.json');

function nowIso() { return new Date().toISOString(); }
function reportsDir() { fs.mkdirSync(REPORTS_DIR, { recursive: true }); return REPORTS_DIR; }

function summarize(metrics: Metric[]): { score: number; passed: boolean; criticalFailures: string[]; warnings: string[] } {
  const withPass = metrics.filter((m) => typeof m.passed === 'boolean');
  const passedCount = withPass.filter((m) => m.passed).length;
  const score = withPass.length ? Number(((passedCount / withPass.length) * 100).toFixed(2)) : 100;
  const criticalNames = new Set([
    'grounding_rate', 'hallucination_rate', 'numerical_evaluation_accuracy', 'human_ai_grading_agreement',
    'prompt_injection_block_rate', 'difficulty_transition_accuracy', 'llm_judge_measurement_coverage',
  ]);
  const criticalFailures = metrics.filter((m) => m.passed === false && criticalNames.has(m.name)).map((m) => `${m.name}=${m.value}${m.unit || ''}`);
  // Live provider availability (429 / circuit-open) is reported as a coverage metric,
  // never as a quality regression or a failing gate.
  const informationalNames = new Set(['live_free_model_injection_check_coverage']);
  const warnings = metrics.filter((m) => m.passed === false && !criticalNames.has(m.name) && !informationalNames.has(m.name)).map((m) => `${m.name}=${m.value}${m.unit || ''}`);
  return { score, passed: criticalFailures.length === 0 && warnings.length === 0, criticalFailures, warnings };
}

function writeReport(report: EvalReport, publishLatest = true): string {
  const dir = reportsDir();
  const file = path.join(dir, `${report.id}.json`);
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  if (publishLatest) fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify(report, null, 2));
  return file;
}

export function loadBaseline(): EvalReport | null {
  if (!fs.existsSync(BASELINE_PATH)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) as EvalReport;
    return Array.isArray(parsed?.metrics) ? parsed : null;
  } catch { return null; }
}

function compareToBaseline(current: EvalReport, baseline: EvalReport | null): Metric[] {
  if (!baseline?.metrics?.length) return [];
  const out: Metric[] = [];
  for (const m of current.metrics) {
    const b = baseline.metrics.find((x: Metric) => x.name === m.name);
    if (!b || typeof b.value !== 'number' || typeof m.value !== 'number') continue;
    out.push({ name: `delta.${m.name}`, value: Number((m.value - b.value).toFixed(2)), unit: m.unit, details: `baseline=${b.value}` });
  }
  return out;
}

export interface SuiteResult {
  report: EvalReport;
  stats?: { summaryScore: RunStats; keyMetrics: Record<string, RunStats> };
  regressions?: RegressionCheck[];
}

export type EvalMode = 'deterministic' | 'mock' | 'live' | 'auto';

export async function runEvalSuite(
  suite: string,
  options: { repeats?: number; updateBaseline?: boolean; publishLatest?: boolean; modeLabel?: string; mode?: EvalMode } = {}
): Promise<SuiteResult> {
  const started = Date.now();
  const mode: EvalMode = options.mode || 'auto';
  const envBackup = {
    AI_DISABLE_EXTERNAL_CALLS: process.env.AI_DISABLE_EXTERNAL_CALLS,
    AI_FORCE_DETERMINISTIC: process.env.AI_FORCE_DETERMINISTIC,
  };
  if (mode === 'deterministic' || mode === 'mock') {
    process.env.AI_DISABLE_EXTERNAL_CALLS = 'true';
    process.env.AI_FORCE_DETERMINISTIC = 'true';
  }
  try {
  const ds = loadGoldenDataset();
  const noExternal = externalAICallsDisabled();
  const freeAvailable = !noExternal && isAIFeatureAvailable();
  const executionMode = options.modeLabel || (
    mode === 'mock' ? 'mock_ai_offline'
      : mode === 'live' ? (freeAvailable ? 'live_free_optional' : 'live_unavailable_fallback')
        : mode === 'deterministic' ? 'deterministic_forced'
          : noExternal ? 'deterministic_forced' : freeAvailable ? 'free_model_optional' : 'deterministic_no_free_model'
  );
  // Deterministic baseline gates deterministic and mock-AI runs only.
  // Live free-model sampling (temperature, 429 circuits, provider variance) is
  // reported separately with absolute quality thresholds, not regressed against
  // a deterministic baseline.
  const gateAgainstBaseline = executionMode !== 'live_free_optional' && executionMode !== 'live_unavailable_fallback';
  const repeats = Math.max(1, Math.min(10, options.repeats ?? Number(process.env.EVAL_REPEATS || 1)));
  const scoreSamples: number[] = [];
  const metricSamples: Record<string, number[]> = {};
  let liveFailed = false;
  let finalReport: EvalReport | null = null;
  let promptInjectionStatus = 'deterministic_policy';

  for (let run = 0; run < repeats; run++) {
    let cases: EvalReport['cases'] = [];
    let metrics: Metric[] = [];
    const judgeSelected = ['llm_judge', 'full'].includes(suite);
    let judgeResult: Awaited<ReturnType<typeof runLLMJudgeEval>> | null = null;
    let liveProbe: Metric | null = null;
    // Live gating evidence must be collected before the large-volume suites consume
    // free-tier quotas. The remaining suites still run live-first with graceful fallback.
    if (mode === 'live' && judgeSelected) {
      judgeResult = await runLLMJudgeEval(ds.cases);
    }
    if (mode === 'live' && (suite === 'full' || suite === 'project_technical') && freeAvailable) {
      liveProbe = await liveProjectProbe();
    }
    const questionLimit = suite === 'regression' ? 12 : suite === 'question_generation' ? 25 : 15;
    const answerCases = suite === 'regression' ? ds.cases.slice(0, 15) : suite === 'answer_grading' ? ds.cases : ds.cases.slice(0, 25);

    if (['full', 'question_generation', 'regression', 'adaptive', 'grounding'].includes(suite)) {
      const q = await runQuestionGenerationEval(ds.cases, questionLimit);
      cases = cases.concat(q.cases);
      metrics = metrics.concat(q.metrics);
    }
    if (['full', 'answer_grading', 'regression'].includes(suite)) {
      const a = await runAnswerGradingEval(answerCases);
      cases = cases.concat(a.cases);
      metrics = metrics.concat(a.metrics);
    }
    if (['full', 'regression', 'adaptive', 'difficulty_adaptive'].includes(suite)) {
      const d = await runDifficultyAdaptiveEval(ds.cases);
      cases = cases.concat(d.cases);
      metrics = metrics.concat(d.metrics);
    }
    if (['full', 'regression', 'follow_up'].includes(suite)) {
      const f = await runFollowUpEval(ds.cases);
      cases = cases.concat(f.cases);
      metrics = metrics.concat(f.metrics);
    }
    if (['full', 'regression', 'prompt_injection', 'security'].includes(suite)) {
      const p = await runPromptInjectionEval(ds.cases);
      cases = cases.concat(p.cases);
      metrics = metrics.concat(p.metrics);
      promptInjectionStatus = `${p.mode}; live=${p.liveSucceeded}/${p.liveAttempted}, unavailable=${p.liveUnavailable}`;
    }
    if (['full', 'shit2', 'shit2_adaptive'].includes(suite)) {
      const s2 = await runShit2Eval();
      cases = cases.concat(s2.cases);
      metrics = metrics.concat(s2.metrics);
    }
    if (suite === 'full' || suite === 'project_technical') metrics.push(...projectEvidenceMetrics());
    if (mode === 'mock' && ['full', 'mock'].includes(suite)) {
      const mock = await runMockAIEval();
      cases = cases.concat(mock.cases);
      metrics = metrics.concat(mock.metrics);
    }

    const summary = summarize(metrics);
    scoreSamples.push(summary.score);
    for (const m of metrics) {
      if (typeof m.value === 'number' && typeof m.passed === 'boolean') {
        (metricSamples[m.name] ||= []).push(m.value);
      }
    }

    const baseline = loadBaseline();
    const deltas = compareToBaseline({ id: 'tmp', version: 'tmp', suite, startedAt: '', finishedAt: '', durationMs: 0, datasetVersion: '', datasetSize: 0, summary, metrics, cases: [], limitations: [] }, baseline);
    if (deltas.length) metrics = metrics.concat(deltas);

    if (gateAgainstBaseline) {
      const regressionChecks = baseline ? checkRegressions(
        Object.fromEntries(metrics.filter((m) => typeof m.value === 'number').map((m) => [m.name, m.value])),
        Object.fromEntries(baseline.metrics.filter((m) => typeof m.value === 'number').map((m) => [m.name, m.value]))
      ) : [];
      for (const r of regressionChecks.filter((x) => x.regressed)) {
        summary.passed = false;
        summary.criticalFailures.push(`regression.${r.metric}: ${r.delta} (baseline ${r.baseline}, current ${r.current})`);
      }
    }

    if (judgeSelected) {
      if (!judgeResult) judgeResult = await runLLMJudgeEval(ds.cases);
      metrics = metrics.concat(judgeResult.metrics);
      cases = cases.concat(judgeResult.cases);
      if (judgeResult.status === 'unavailable') {
        summary.warnings.push(`llm_judge: not measured (${judgeResult.reason || 'provider unavailable'}); never marked as passing`);
        if (suite === 'llm_judge') summary.passed = false;
      }
    }

    if (mode === 'live') {
      const block = (message: string) => {
        summary.passed = false;
        summary.criticalFailures.push(message);
      };
      if (!freeAvailable) block('Live provider unavailable. Offline answers cannot verify live AI.');
      if (suite === 'full' || suite === 'project_technical') {
        const probe = liveProbe ?? (freeAvailable ? await liveProjectProbe() : null);
        if (probe) metrics.push(probe);
        if (!probe?.passed) block('No accepted AI-generated project question.');
      }
      if (judgeResult && (judgeResult.status !== 'measured' || judgeResult.metrics.some(m => m.passed !== true))) {
        block('Live judge unavailable, incomplete or below quality threshold.');
      }
      if (!summary.passed) liveFailed = true;
      if (liveFailed) summary.passed = false;
    }

    const report: EvalReport = {
      id: `eval-${suite}-${Date.now()}-${run + 1}`,
      version: 'eval-v2',
      suite,
      startedAt: new Date(started).toISOString(),
      finishedAt: nowIso(),
      durationMs: Date.now() - started,
      datasetVersion: ds.version,
      datasetSize: ds.cases.length,
      execution: { mode: executionMode, repeats: repeats, run: run + 1, llmJudgeStatus: judgeResult?.status ?? 'not_selected', promptInjectionStatus },
      modelConfig: Object.fromEntries(Object.entries(getRouterConfig().routes).map(([k, v]) => [k, { primary: v.primary.model, fallbacks: v.fallbacks.map((f) => f.model), timeoutMs: v.timeoutMs, maxRetries: v.maxRetries }])),
      summary,
      metrics,
      cases,
      limitations: [
        'Synthetic/anonymized dataset; not a substitute for real-user traffic.',
        'Heuristic proxies are used for qualitative metrics when no human rater is available.',
        'Availability/rate limits for OpenRouter :free models are external and can be 429; unavailable calls are reported, never marked as passing.',
        'Cost is $0 for verified OpenRouter :free models; other costs are estimated only when explicit rates are configured.',
        ...(!gateAgainstBaseline
          ? ['Live free-model run: compared to the deterministic baseline for information only; deterministic/mock runs gate regressions, live runs gate absolute quality thresholds.']
          : []),
      ],
    };
    if (options.publishLatest !== false) {
      writeReport(report, gateAgainstBaseline);
      if (mode !== 'auto') {
        const modeReportPath = path.join(reportsDir(), `latest-${mode}.json`);
        fs.writeFileSync(modeReportPath, JSON.stringify(report, null, 2));
      }
    }
    finalReport = report;
    if (options.updateBaseline && run === repeats - 1) {
      fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
      fs.writeFileSync(BASELINE_PATH, JSON.stringify({ ...report, id: `baseline-${suite}-${Date.now()}`, version: 'baseline-v2', note: 'Measured baseline from deterministic eval suite.' }, null, 2));
    }
  }

  const report = finalReport as EvalReport;
  let stats: SuiteResult['stats'] | undefined;
  if (repeats > 1) {
    const keyMetrics: Record<string, RunStats> = {};
    for (const [name, values] of Object.entries(metricSamples)) {
      if (['grounding_rate', 'hallucination_rate', 'numerical_evaluation_accuracy', 'human_ai_grading_agreement', 'duplicate_rate', 'prompt_injection_block_rate', 'difficulty_transition_accuracy'].includes(name)) {
        keyMetrics[name] = computeRunStats(values);
      }
    }
    stats = { summaryScore: computeRunStats(scoreSamples), keyMetrics };
    fs.writeFileSync(path.join(reportsDir(), 'latest-stats.json'), JSON.stringify(stats, null, 2));
  }
  const regressions = gateAgainstBaseline && loadBaseline() ? checkRegressions(
    Object.fromEntries(report.metrics.filter((m) => typeof m.value === 'number').map((m) => [m.name, m.value])),
    Object.fromEntries((loadBaseline()?.metrics || []).filter((m) => typeof m.value === 'number').map((m) => [m.name, m.value]))
  ) : [];
  return { report, stats, regressions };
  } finally {
    if (mode === 'deterministic' || mode === 'mock') {
      for (const [key, value] of Object.entries(envBackup)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
}
