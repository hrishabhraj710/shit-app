import { loadEnvLocal } from './load-env.mjs';
import { runEvalSuite } from '../src/lib/evals/runner';
loadEnvLocal();

async function main() {
  const suite = process.argv[2] || 'full';
  const repeats = Number(process.env.EVAL_REPEATS || 1);
  const updateBaseline = process.env.EVAL_UPDATE_BASELINE === 'true';
  const { report, stats, regressions } = await runEvalSuite(suite, { repeats, updateBaseline });
  console.log(JSON.stringify({
    suite: report.suite,
    execution: report.execution,
    score: report.summary.score,
    passed: report.summary.passed,
    criticalFailures: report.summary.criticalFailures,
    warnings: report.summary.warnings,
    metrics: report.metrics.map((m) => ({ name: m.name, value: m.value, unit: m.unit, passed: m.passed })),
    stats,
    regressions: regressions?.filter((r) => r.regressed) || [],
  }, null, 2));
  if (!report.summary.passed) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
