import { createHash } from 'node:crypto';

export type LLMTask =
  | 'resume_extraction'
  | 'question_generation'
  | 'question_generation_mcq'
  | 'question_generation_open_ended'
  | 'question_generation_numerical'
  | 'question_generation_analytical'
  | 'answer_evaluation'
  | 'follow_up_generation'
  | 'difficulty_classification'
  | 'weakness_detection'
  | 'mock_interview_evaluation'
  | 'ai_quality_judging'
  | 'explanation_enrichment'
  | 'generic';

export type ProviderName = 'openrouter' | 'openai_compatible';

export interface ModelRef {
  provider: ProviderName;
  model: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  label?: string;
  pricing?: 'free' | 'paid' | 'unknown';
}

export interface TaskRoutePolicy {
  task: LLMTask;
  primary: ModelRef;
  fallbacks: ModelRef[];
  timeoutMs: number;
  maxRetries: number;
  temperature: number;
  maxTokens: number;
  jsonMode: boolean;
  qualityTier: 'fast' | 'balanced' | 'reasoning';
}

export interface RouterConfig {
  defaultProvider: ProviderName;
  routes: Record<LLMTask, TaskRoutePolicy>;
  benchmarkModels: ModelRef[];
  allowPaidModels: boolean;
  freeOnly: boolean;
}

const DEFAULT_OPENROUTER_BASE = 'https://openrouter.ai/api/v1';
// Zero-cost defaults: OpenRouter model IDs verified as $0 in /api/v1/models on 2026-12-22.
// Availability/rate limits are validated at runtime; if unavailable, router falls back to
// another verified free model or returns a clear no-free-model error.
const FREE_FAST = 'liquid/lfm-3-1.7b:free';
const FREE_BALANCED = 'google/gemma-4-31b-it:free';
const FREE_REASONING = 'z-ai/glm-5.3:free';
const FREE_FALLBACK = 'google/gemma-4-26b-a4b-it:free';

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export function paidModelsExplicitlyAllowed(): boolean {
  return env('AI_ALLOW_PAID_MODELS') === 'true';
}

export function freeOnlyMode(): boolean {
  // Default is free-only to prevent unexpected charges.
  const v = env('AI_FREE_ONLY');
  if (v === 'false') return false;
  return true;
}

function inferPricing(ref: Pick<ModelRef, 'provider' | 'model'>): 'free' | 'paid' | 'unknown' {
  if (ref.provider === 'openrouter') {
    if (ref.model.endsWith(':free')) return 'free';
    // Without explicit allow/price metadata, treat non-:free OpenRouter models as paid/unknown-cost.
    return 'paid';
  }
  // Non-OpenRouter providers may incur cost; treat as unknown unless explicitly allowed.
  return 'unknown';
}

export function isModelAllowed(ref: ModelRef): { allowed: boolean; reason?: string; pricing: 'free' | 'paid' | 'unknown' } {
  const pricing = inferPricing(ref);
  if (pricing === 'free' && ref.provider === 'openrouter') return { allowed: true, pricing };
  if (paidModelsExplicitlyAllowed() && !freeOnlyMode()) return { allowed: true, pricing };
  if (pricing === 'paid') {
    return { allowed: false, pricing, reason: `Paid model blocked by zero-cost policy (${ref.provider}/${ref.model}). Set AI_ALLOW_PAID_MODELS=true and AI_FREE_ONLY=false only with explicit approval.` };
  }
  return { allowed: false, pricing, reason: `Non-free/unknown-cost provider blocked by zero-cost policy (${ref.provider}/${ref.model}). Use an OpenRouter :free model or explicitly allow paid models.` };
}

function parseModelRef(raw: string | undefined, fallbackModel: string, fallbackProvider: ProviderName = 'openrouter'): ModelRef {
  const value = (raw || fallbackModel).trim();
  // format: provider::model or just model (defaults to openrouter)
  if (value.includes('::')) {
    const [providerRaw, ...rest] = value.split('::');
    const provider = (providerRaw === 'openai_compatible' ? 'openai_compatible' : 'openrouter') as ProviderName;
    const model = rest.join('::').trim() || fallbackModel;
    const ref: ModelRef = { provider, model, baseUrl: provider === 'openrouter' ? DEFAULT_OPENROUTER_BASE : env('OPENAI_COMPATIBLE_BASE_URL') };
    ref.pricing = inferPricing(ref);
    return ref;
  }
  const ref: ModelRef = { provider: fallbackProvider, model: value, baseUrl: fallbackProvider === 'openrouter' ? DEFAULT_OPENROUTER_BASE : env('OPENAI_COMPATIBLE_BASE_URL') };
  ref.pricing = inferPricing(ref);
  return ref;
}

function parseFallbacks(taskKey: string, fallback: ModelRef[]): ModelRef[] {
  const raw = env(`AI_MODEL_${taskKey}_FALLBACKS`) || env('AI_MODEL_FALLBACKS');
  if (!raw) return fallback;
  const items = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (items.length === 0) return fallback;
  const refs = items.map((m) => parseModelRef(m, fallback[0]?.model || FREE_FALLBACK));
  return refs.filter((r) => isModelAllowed(r).allowed);
}

function safePrimary(raw: string | undefined, fallbackModel: string): ModelRef {
  const candidate = parseModelRef(raw, fallbackModel);
  // Never route to a blocked/paid/unknown model even if an environment variable points to one.
  if (isModelAllowed(candidate).allowed) return candidate;
  return parseModelRef(undefined, fallbackModel);
}

function route(task: LLMTask, taskKey: string, opts: Partial<TaskRoutePolicy> & { fallbackModel: string }): TaskRoutePolicy {
  const primary = safePrimary(env(`AI_MODEL_${taskKey}`) || env(`OPENROUTER_MODEL_${taskKey}`), opts.fallbackModel);
  const fallbacks = parseFallbacks(taskKey, opts.fallbacks || []).filter((m) => !(m.provider === primary.provider && m.model === primary.model));
  return {
    task,
    primary,
    fallbacks,
    timeoutMs: Number(env(`AI_TIMEOUT_MS_${taskKey}`) || opts.timeoutMs || 20000),
    maxRetries: Math.max(0, Math.min(3, Number(env(`AI_RETRIES_${taskKey}`) ?? (opts.maxRetries ?? 1)))),
    temperature: opts.temperature ?? 0.2,
    maxTokens: opts.maxTokens ?? 1800,
    jsonMode: opts.jsonMode ?? true,
    qualityTier: opts.qualityTier ?? 'balanced',
  };
}

export function getRouterConfig(): RouterConfig {
  // Zero-cost default configuration.
  const fast = safePrimary(env('OPENROUTER_MODEL_FAST') || env('AI_MODEL_FAST'), FREE_FAST).model;
  const balanced = safePrimary(env('OPENROUTER_MODEL') || env('AI_MODEL_BALANCED'), FREE_BALANCED).model;
  const reasoning = safePrimary(env('OPENROUTER_MODEL_REASONING') || env('AI_MODEL_REASONING'), FREE_REASONING).model;
  const judge = safePrimary(env('AI_MODEL_JUDGE'), reasoning).model;

  const defaultFallback = [parseModelRef(env('AI_MODEL_FALLBACK'), FREE_FALLBACK), parseModelRef(undefined, fast), parseModelRef(undefined, balanced)]
    .filter((m, i, arr) => arr.findIndex(x => x.provider === m.provider && x.model === m.model) === i)
    .filter((m) => isModelAllowed(m).allowed);
  const reasoningFallback = [parseModelRef(env('AI_MODEL_FALLBACK_REASONING'), FREE_FALLBACK), parseModelRef(undefined, balanced), parseModelRef(undefined, fast)]
    .filter((m, i, arr) => arr.findIndex(x => x.provider === m.provider && x.model === m.model) === i)
    .filter((m) => isModelAllowed(m).allowed);

  const routes: Record<LLMTask, TaskRoutePolicy> = {
    resume_extraction: route('resume_extraction', 'RESUME_EXTRACTION', { fallbackModel: fast, fallbacks: defaultFallback, timeoutMs: 25000, maxTokens: 2600, temperature: 0.1, qualityTier: 'fast' }),
    question_generation: route('question_generation', 'QUESTION_GENERATION', { fallbackModel: balanced, fallbacks: defaultFallback, timeoutMs: 20000, maxTokens: 1400, temperature: 0.2, qualityTier: 'balanced' }),
    question_generation_mcq: route('question_generation_mcq', 'QUESTION_GENERATION_MCQ', { fallbackModel: fast, fallbacks: [parseModelRef(undefined, balanced), ...defaultFallback].filter((m, i, arr) => arr.findIndex(x => x.provider === m.provider && x.model === m.model) === i), timeoutMs: 15000, maxTokens: 900, temperature: 0.2, qualityTier: 'fast' }),
    question_generation_open_ended: route('question_generation_open_ended', 'QUESTION_GENERATION_OPEN_ENDED', { fallbackModel: balanced, fallbacks: defaultFallback, timeoutMs: 20000, maxTokens: 1200, temperature: 0.25, qualityTier: 'balanced' }),
    question_generation_numerical: route('question_generation_numerical', 'QUESTION_GENERATION_NUMERICAL', { fallbackModel: reasoning, fallbacks: reasoningFallback, timeoutMs: 20000, maxTokens: 1200, temperature: 0.1, qualityTier: 'reasoning' }),
    question_generation_analytical: route('question_generation_analytical', 'QUESTION_GENERATION_ANALYTICAL', { fallbackModel: reasoning, fallbacks: reasoningFallback, timeoutMs: 25000, maxTokens: 1500, temperature: 0.25, qualityTier: 'reasoning' }),
    answer_evaluation: route('answer_evaluation', 'ANSWER_EVALUATION', { fallbackModel: reasoning, fallbacks: reasoningFallback, timeoutMs: 20000, maxTokens: 1400, temperature: 0.1, qualityTier: 'reasoning' }),
    follow_up_generation: route('follow_up_generation', 'FOLLOW_UP_GENERATION', { fallbackModel: balanced, fallbacks: defaultFallback, timeoutMs: 20000, maxTokens: 1100, temperature: 0.3, qualityTier: 'balanced' }),
    difficulty_classification: route('difficulty_classification', 'DIFFICULTY_CLASSIFICATION', { fallbackModel: fast, fallbacks: defaultFallback, timeoutMs: 12000, maxTokens: 500, temperature: 0, qualityTier: 'fast' }),
    weakness_detection: route('weakness_detection', 'WEAKNESS_DETECTION', { fallbackModel: balanced, fallbacks: defaultFallback, timeoutMs: 15000, maxTokens: 900, temperature: 0.1, qualityTier: 'balanced' }),
    mock_interview_evaluation: route('mock_interview_evaluation', 'MOCK_INTERVIEW_EVALUATION', { fallbackModel: reasoning, fallbacks: reasoningFallback, timeoutMs: 25000, maxTokens: 1800, temperature: 0.2, qualityTier: 'reasoning' }),
    ai_quality_judging: route('ai_quality_judging', 'AI_QUALITY_JUDGING', { fallbackModel: judge, fallbacks: [parseModelRef(undefined, balanced), ...reasoningFallback].filter((m, i, arr) => arr.findIndex(x => x.provider === m.provider && x.model === m.model) === i), timeoutMs: 20000, maxTokens: 1200, temperature: 0, qualityTier: 'reasoning' }),
    explanation_enrichment: route('explanation_enrichment', 'EXPLANATION_ENRICHMENT', { fallbackModel: fast, fallbacks: defaultFallback, timeoutMs: 15000, maxTokens: 700, temperature: 0.1, qualityTier: 'fast' }),
    generic: route('generic', 'GENERIC', { fallbackModel: balanced, fallbacks: defaultFallback, timeoutMs: 20000, maxTokens: 1200, temperature: 0.2, qualityTier: 'balanced' }),
  };

  const benchmarkModels = uniqueModelRefs([
    routes.resume_extraction.primary,
    routes.question_generation.primary,
    routes.question_generation_analytical.primary,
    routes.answer_evaluation.primary,
    routes.ai_quality_judging.primary,
    ...defaultFallback,
    ...reasoningFallback,
    parseModelRef(undefined, fast),
    parseModelRef(undefined, balanced),
    parseModelRef(undefined, reasoning),
    parseModelRef(undefined, FREE_FAST),
    parseModelRef(undefined, FREE_BALANCED),
    parseModelRef(undefined, FREE_REASONING),
    parseModelRef(undefined, FREE_FALLBACK),
  ]).filter((m) => isModelAllowed(m).allowed);

  return { defaultProvider: 'openrouter', routes, benchmarkModels, allowPaidModels: paidModelsExplicitlyAllowed(), freeOnly: freeOnlyMode() };
}

function uniqueModelRefs(refs: ModelRef[]): ModelRef[] {
  const out: ModelRef[] = [];
  for (const r of refs) {
    if (!r?.model) continue;
    const k = `${r.provider}::${r.model}::${r.baseUrl || ''}`;
    if (!out.some((x) => `${x.provider}::${x.model}::${x.baseUrl || ''}` === k)) out.push(r);
  }
  return out;
}

export function getRouteForTask(task: LLMTask): TaskRoutePolicy {
  return getRouterConfig().routes[task];
}

export function redactModelRef(ref: ModelRef): { provider: ProviderName; model: string } {
  return { provider: ref.provider, model: ref.model };
}

export function hashSensitive(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 16);
}
