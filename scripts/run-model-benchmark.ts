import { loadEnvLocal } from './load-env.mjs';
loadEnvLocal();
import fs from 'node:fs';
import path from 'node:path';
import { getRouterConfig } from '../src/lib/ai/model-config';
import { probeModel, runLLMTask } from '../src/lib/ai/router';

async function main() {
  const config = getRouterConfig();
  const models = config.benchmarkModels;
  const prompt = [{ role: 'user' as const, content: 'Return JSON only: {"ok":true,"n":2}' }];
  const results = [];
  for (const ref of models) {
    const probe = await probeModel(ref);
    let quality = 0;
    let latencyMs = probe.latencyMs;
    let cost: number | null = null;
    let error: string | null = probe.error || null;
    if (probe.connected) {
      const started = Date.now();
      try {
        const r = await runLLMTask(prompt, { task: 'generic', provider: ref.provider, model: ref.model, allowFallbacks: false, jsonMode: true, temperature: 0, maxTokens: 50, timeoutMs: 12000, retries: 0 });
        latencyMs = Date.now() - started;
        quality = /\{\s*"ok"\s*:\s*true/.test(r.text) ? 1 : 0;
        cost = r.estimatedCostUsd ?? null;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        quality = 0;
      }
    }
    results.push({ provider: ref.provider, model: ref.model, connected: probe.connected, latencyMs, quality, estimatedCostUsd: cost, error });
  }
  results.sort((a, b) => (b.quality - a.quality) || (a.latencyMs - b.latencyMs) || ((a.estimatedCostUsd ?? 999) - (b.estimatedCostUsd ?? 999)));
  const report = { id: `model-benchmark-${Date.now()}`, createdAt: new Date().toISOString(), models: results, note: 'Quality is a minimal smoke proxy; use eval suites for task-specific quality.' };
  const dir = path.join(process.cwd(), 'src/lib/evals/reports');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'latest-model-benchmark.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
