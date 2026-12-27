import { loadEnvLocal } from './load-env.mjs';
import { runEvalSuite, type EvalMode } from '../src/lib/evals/runner';
import fs from 'node:fs';
import path from 'node:path';
loadEnvLocal();

function summarizeReport(report: Awaited<ReturnType<typeof runEvalSuite>>['report']) {
  return {
    suite: report.suite,
    execution: report.execution,
    score: report.summary.score,
    passed: report.summary.passed,
    criticalFailures: report.summary.criticalFailures,
    warnings: report.summary.warnings,
    metrics: report.metrics.map((m) => ({ name: m.name, value: m.value, unit: m.unit, passed: m.passed })),
  };
}

async function main() {
  const suite = process.argv[2] || 'full';
  const repeats = Number(process.env.EVAL_REPEATS || 1);
  const updateBaseline = process.env.EVAL_UPDATE_BASELINE === 'true';
  const requested = (process.argv[3] || process.env.EVAL_MODE || 'deterministic') as EvalMode | 'all';
  const modes: EvalMode[] = requested === 'all' ? ['deterministic', 'mock', 'live'] : [requested as EvalMode];

  const results: Record<string, unknown> = {};
  let gatePassed = true;
  for (const mode of modes) {
    const { report, stats, regressions } = await runEvalSuite(suite, { repeats, updateBaseline, mode });
    const summary = {
      ...summarizeReport(report),
      stats,
      regressions: regressions?.filter((r) => r.regressed) || [],
    };
    results[mode] = summary;
    console.log(JSON.stringify({ mode, ...summary }, null, 2));
    if (mode !== 'live' && !report.summary.passed) gatePassed = false;
  }

  if (modes.length > 1) {
    const summaryPath = path.join(process.cwd(), 'docs', 'shit2-eval-summary.json');
    fs.mkdirSync(path.dirname(summaryPath), { recursive: true });
    fs.writeFileSync(summaryPath, JSON.stringify({ generatedAt: new Date().toISOString(), suite, modes: results }, null, 2));
  }
  if (!gatePassed) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
