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

export type ProviderName = 'gemini' | 'groq' | 'openrouter' | 'cerebras' | 'mistral' | 'openai_compatible';
export type QualityTier = 'fast' | 'balanced' | 'reasoning';

export interface ModelRef {
  provider: ProviderName;
  model: string;
  baseUrl?: string;
  apiKeyEnv?: string;
  label?: string;
  pricing?: 'free' | 'paid' | 'unknown';
}

export interface ProviderPolicy {
  provider: ProviderName;
  label: string;
  apiKeyEnv: string;
  defaultBaseUrl: string;
  modelEnv: string;
  /** True only when an official, durable $0 tier + model IDs were verified. */
  freeVerified: boolean;
  enabledByDefault: boolean;
  freeModels: readonly string[];
  tierModels: Record<QualityTier, string>;
  docsUrl: string;
}

export interface ProviderAvailability {
  provider: ProviderName;
  label: string;
  configured: boolean;
  enabled: boolean;
  freeVerified: boolean;
  activeModel: string;
  freeModels: string[];
  docsUrl: string;
  reason?: string;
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
  qualityTier: QualityTier;
}

export interface RouterConfig {
  defaultProvider: ProviderName;
  providerOrder: ProviderName[];
  providerAvailability: ProviderAvailability[];
  routes: Record<LLMTask, TaskRoutePolicy>;
  benchmarkModels: ModelRef[];
  allowPaidModels: boolean;
  freeOnly: boolean;
}

/**
 * Verified free-tier policies (official docs checked 2026-12-25):
 * - Gemini Developer API Free tier ("Free of charge"): https://ai.google.dev/gemini-api/docs/pricing
 * - Groq Free Plan (10 RPM / 100 RPD on listed models): https://console.groq.com/docs/rate-limits?plan=free
 * - OpenRouter :free models (catalog-verified $0): https://openrouter.ai/api/v1/models
 * - Cerebras: only a $5 / 30-day Free Trial requiring a verified payment method (NOT $0) -> disabled by default.
 * - Mistral La Plateforme: Free mode has no API access; API usage is pay-as-you-go (NOT $0) -> disabled by default.
 */
export const PROVIDER_POLICIES: Record<ProviderName, ProviderPolicy> = {
  gemini: {
    provider: 'gemini',
    label: 'Google Gemini',
    apiKeyEnv: 'GEMINI_API_KEY',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com',
    modelEnv: 'GEMINI_MODEL',
    freeVerified: true,
    enabledByDefault: true,
    freeModels: [
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
      'gemini-4-hydrogen',
      'gemini-helium',
    ],
    tierModels: {
      // gemini-3.5-flash-lite is the lowest-latency verified-free Gemini model observed working
      // with this API surface; 3.6/3.8 remain allowlisted but may be slower/quota-sensitive.
      fast: 'gemini-3.5-flash-lite',
      balanced: 'gemini-3.5-flash-lite',
      reasoning: 'gemini-3.5-flash-lite',
    },
    docsUrl: 'https://ai.google.dev/gemini-api/docs/pricing',
  },
  groq: {
    provider: 'groq',
    label: 'GroqCloud',
    apiKeyEnv: 'GROQ_API_KEY',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    modelEnv: 'GROQ_MODEL',
    freeVerified: true,
    enabledByDefault: true,
    freeModels: [
      'openai/gpt-oss-20b',
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-120b',
      'openai/gpt-oss-safeguard-20b',
    ],
    tierModels: {
      fast: 'openai/gpt-oss-20b',
      balanced: 'qwen/qwen3.8-27b',
      reasoning: 'qwen/qwen3.8-27b',
    },
    docsUrl: 'https://console.groq.com/docs/rate-limits?plan=free',
  },
  openrouter: {
    provider: 'openrouter',
    label: 'OpenRouter (Free)',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    modelEnv: 'OPENROUTER_MODEL',
    freeVerified: true,
    enabledByDefault: true,
    freeModels: [
      'liquid/lfm-3-1.7b:free',
      'google/gemma-4-31b-it:free',
      'z-ai/glm-5.3:free',
      'google/gemma-4-26b-a4b-it:free',
    ],
    tierModels: {
      fast: 'liquid/lfm-3-1.7b:free',
      balanced: 'google/gemma-4-31b-it:free',
      reasoning: 'z-ai/glm-5.3:free',
    },
    docsUrl: 'https://openrouter.ai/docs/models',
  },
  cerebras: {
    provider: 'cerebras',
    label: 'Cerebras (Trial only - not $0)',
    apiKeyEnv: 'CEREBRAS_API_KEY',
    defaultBaseUrl: 'https://api.cerebras.ai/v1',
    modelEnv: 'CEREBRAS_MODEL',
    freeVerified: false,
    enabledByDefault: false,
    freeModels: [],
    tierModels: {
      fast: 'inkling-2-small',
      balanced: 'gpt-oss-120b',
      reasoning: 'qwen-3.8-27b',
    },
    docsUrl: 'https://inference-docs.cerebras.ai/support/rate-limits.md',
  },
  mistral: {
    provider: 'mistral',
    label: 'Mistral (Pay-as-you-go - not $0)',
    apiKeyEnv: 'MISTRAL_API_KEY',
    defaultBaseUrl: 'https://api.mistral.ai/v1',
    modelEnv: 'MISTRAL_MODEL',
    freeVerified: false,
    enabledByDefault: false,
    freeModels: [],
    tierModels: {
      fast: 'mistral-small-latest',
      balanced: 'mistral-medium-latest',
      reasoning: 'mistral-large-latest',
    },
    docsUrl: 'https://docs.mistral.ai/admin/billing-usage/usage-limits.md',
  },
  openai_compatible: {
    provider: 'openai_compatible',
    label: 'Custom OpenAI-compatible',
    apiKeyEnv: 'OPENAI_COMPATIBLE_API_KEY',
    defaultBaseUrl: '',
    modelEnv: 'AI_MODEL_OPENAI_COMPATIBLE',
    freeVerified: false,
    enabledByDefault: false,
    freeModels: [],
    tierModels: { fast: '', balanced: '', reasoning: '' },
    docsUrl: 'https://platform.openai.com/docs/pricing',
  },
};

export const DEFAULT_PROVIDER_ORDER: ProviderName[] = ['gemini', 'groq', 'openrouter', 'cerebras', 'mistral', 'openai_compatible'];

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export function paidModelsExplicitlyAllowed(): boolean {
  return env('AI_ALLOW_PAID_MODELS') === 'true';
}

export function freeOnlyMode(): boolean {
  // Default is free-only to prevent unexpected charges.
  return env('AI_FREE_ONLY') !== 'false';
}

export function externalAICallsDisabled(projectGeneration = false): boolean {
  if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
    return !projectGeneration || env('AI_PROJECT_GENERATION') !== 'true' ||
      env('AI_FREE_ONLY') !== 'true' || env('AI_ALLOW_PAID_MODELS') !== 'false' ||
      env('AI_DISABLE_EXTERNAL_CALLS') !== 'false' || env('AI_FORCE_DETERMINISTIC') !== 'false';
  }
  return env('AI_DISABLE_EXTERNAL_CALLS') === 'true' || env('AI_FORCE_DETERMINISTIC') === 'true';
}

export function hasValidApiKey(provider: ProviderName): boolean {
  const policy = PROVIDER_POLICIES[provider];
  const key = env(policy.apiKeyEnv);
  if (!key || key.length < 12) return false;
  return !/placeholder|your[-_]|example|changeme|sk-or-placeholder/i.test(key);
}

export function isProviderEnabled(provider: ProviderName): boolean {
  const policy = PROVIDER_POLICIES[provider];
  if (!policy.enabledByDefault) {
    // Explicit opt-in AND explicit opt-out of zero-cost policy are both required.
    return env(`${provider.toUpperCase()}_ENABLED`) === 'true' && paidModelsExplicitlyAllowed() && !freeOnlyMode();
  }
  return true;
}

export function inferPricing(ref: Pick<ModelRef, 'provider' | 'model'>): 'free' | 'paid' | 'unknown' {
  const policy = PROVIDER_POLICIES[ref.provider];
  if (!policy) return 'unknown';
  if (policy.freeVerified) {
    if (ref.provider === 'openrouter') return ref.model.endsWith(':free') ? 'free' : 'paid';
    return policy.freeModels.includes(ref.model) ? 'free' : 'paid';
  }
  return 'unknown';
}

export function isModelAllowed(ref: ModelRef): { allowed: boolean; reason?: string; pricing: 'free' | 'paid' | 'unknown' } {
  const policy = PROVIDER_POLICIES[ref.provider];
  if (!policy) return { allowed: false, pricing: 'unknown', reason: `Unknown provider (${String(ref.provider)}).` };
  const pricing = inferPricing(ref);
  if (!isProviderEnabled(ref.provider)) {
    return {
      allowed: false,
      pricing,
      reason: `${policy.label} is disabled by zero-cost policy (no durable verified $0 free tier). Set ${ref.provider.toUpperCase()}_ENABLED=true, AI_ALLOW_PAID_MODELS=true and AI_FREE_ONLY=false only with explicit approval.`,
    };
  }
  if (pricing === 'free') return { allowed: true, pricing };
  if (paidModelsExplicitlyAllowed() && !freeOnlyMode()) return { allowed: true, pricing };
  if (pricing === 'paid') {
    return {
      allowed: false,
      pricing,
      reason: `Paid/unverified model blocked by zero-cost policy (${ref.provider}/${ref.model}). Use a verified free model or set AI_ALLOW_PAID_MODELS=true and AI_FREE_ONLY=false only with explicit approval.`,
    };
  }
  return {
    allowed: false,
    pricing,
    reason: `Unknown-cost provider blocked by zero-cost policy (${ref.provider}/${ref.model}). Set AI_ALLOW_PAID_MODELS=true and AI_FREE_ONLY=false only with explicit approval.`,
  };
}

export function parseModelRef(raw: string | undefined, provider: ProviderName, fallbackModel: string): ModelRef {
  const value = (raw || fallbackModel).trim();
  let resolvedProvider: ProviderName = provider;
  let model = value;
  // Supports explicit "provider::model" notation for cross-provider overrides.
  if (value.includes('::')) {
    const [providerRaw, ...rest] = value.split('::');
    if (providerRaw in PROVIDER_POLICIES) resolvedProvider = providerRaw as ProviderName;
    model = rest.join('::').trim() || fallbackModel;
  }
  const policy = PROVIDER_POLICIES[resolvedProvider];
  const ref: ModelRef = {
    provider: resolvedProvider,
    model,
    baseUrl: resolvedProvider === 'openai_compatible'
      ? env('OPENAI_COMPATIBLE_BASE_URL')
      : policy.defaultBaseUrl,
    apiKeyEnv: policy.apiKeyEnv,
    label: policy.label,
  };
  ref.pricing = inferPricing(ref);
  return ref;
}

function providerModelFromEnv(provider: ProviderName, tier: QualityTier): ModelRef {
  const policy = PROVIDER_POLICIES[provider];
  const suffix = tier.toUpperCase();
  // Preserve legacy OPENROUTER_MODEL_FAST / OPENROUTER_MODEL_REASONING aliases.
  const legacy = provider === 'openrouter' && tier !== 'balanced'
    ? env(`OPENROUTER_MODEL_${suffix}`)
    : undefined;
  const raw = legacy || env(`${policy.modelEnv}_${suffix}`) || env(policy.modelEnv);
  const fallback = legacy || env(policy.modelEnv) || policy.tierModels[tier] || policy.freeModels[0] || '';
  return parseModelRef(raw, provider, fallback);
}

function getProviderOrder(): ProviderName[] {
  const configured = env('AI_PROVIDER_ORDER');
  if (!configured) return DEFAULT_PROVIDER_ORDER;
  const parsed = configured.split(',').map((s) => s.trim() as ProviderName).filter((p) => p in PROVIDER_POLICIES);
  return parsed.length ? Array.from(new Set(parsed)) : DEFAULT_PROVIDER_ORDER;
}

export function getProviderAvailability(): ProviderAvailability[] {
  return getProviderOrder().map((provider) => {
    const policy = PROVIDER_POLICIES[provider];
    const configured = hasValidApiKey(provider);
    const enabled = isProviderEnabled(provider);
    const requested = providerModelFromEnv(provider, 'balanced');
    const allowed = isModelAllowed(requested);
    // Never show a blocked/paid env override as the active model.
    const ref = allowed.allowed ? requested : parseModelRef(policy.tierModels.balanced, provider, policy.tierModels.balanced);
    let reason: string | undefined;
    if (!enabled) reason = `${policy.label} has no verified $0 API tier; disabled by default.`;
    else if (!configured) reason = `Missing API key (${policy.apiKeyEnv}).`;
    else if (!allowed.allowed) reason = `Configured ${policy.modelEnv} blocked: ${allowed.reason}`;
    return {
      provider,
      label: policy.label,
      configured,
      enabled,
      freeVerified: policy.freeVerified,
      activeModel: ref.model,
      freeModels: [...policy.freeModels],
      docsUrl: policy.docsUrl,
      reason,
    };
  });
}

function uniqueRefs(refs: ModelRef[]): ModelRef[] {
  const out: ModelRef[] = [];
  for (const r of refs) {
    if (!r?.model) continue;
    const k = `${r.provider}::${r.model}::${r.baseUrl || ''}`;
    if (!out.some((x) => `${x.provider}::${x.model}::${x.baseUrl || ''}` === k)) out.push(r);
  }
  return out;
}

function allowedRefs(refs: ModelRef[]): ModelRef[] {
  // Availability (API key) is checked in router; config keeps allowed refs so missing-key errors surface cleanly.
  return uniqueRefs(refs).filter((r) => isModelAllowed(r).allowed);
}

function tierCandidates(tier: QualityTier, providerOrder: ProviderName[]): ModelRef[] {
  const primaryPerProvider = providerOrder.map((p) => providerModelFromEnv(p, tier));
  // Secondary verified models per configured provider provide model-level fallback when a single model is rate-limited.
  const secondary = providerOrder.flatMap((p) => {
    const policy = PROVIDER_POLICIES[p];
    if (!policy.freeVerified || !hasValidApiKey(p)) return [];
    const tierModel = providerModelFromEnv(p, tier).model;
    return policy.freeModels
      .filter((m) => m !== tierModel)
      .slice(0, 2)
      .map((m) => parseModelRef(m, p, m));
  });
  return allowedRefs([...primaryPerProvider, ...secondary]);
}

function overridePrimary(raw: string | undefined, tier: QualityTier, fallbackProvider: ProviderName, fallbackModel: string): ModelRef | undefined {
  if (!raw) return undefined;
  const candidate = parseModelRef(raw, fallbackProvider, fallbackModel);
  return isModelAllowed(candidate).allowed ? candidate : undefined;
}

function route(
  task: LLMTask,
  taskKey: string,
  tier: QualityTier,
  opts: { timeoutMs: number; maxRetries: number; temperature: number; maxTokens: number; jsonMode: boolean },
  providerOrder: ProviderName[],
  tierChains: Record<QualityTier, ModelRef[]>
): TaskRoutePolicy {
  const chain = tierChains[tier];
  const defaultPrimary = chain[0] || parseModelRef(undefined, 'openrouter', PROVIDER_POLICIES.openrouter.tierModels[tier]);
  // Existing per-task env overrides keep working and may select a different provider via "provider::model".
  const taskOverride = overridePrimary(env(`AI_MODEL_${taskKey}`), tier, defaultPrimary.provider, defaultPrimary.model)
    || overridePrimary(env(`OPENROUTER_MODEL_${taskKey}`), tier, 'openrouter', defaultPrimary.model);
  const primary = taskOverride && providerOrder.includes(taskOverride.provider) ? taskOverride : defaultPrimary;
  const fallbackRaw = env(`AI_MODEL_${taskKey}_FALLBACKS`) || env('AI_MODEL_FALLBACKS');
  const extraFallbacks = fallbackRaw
    ? fallbackRaw.split(',').map((s) => parseModelRef(s.trim(), primary.provider, primary.model)).filter((r) => isModelAllowed(r).allowed)
    : [];
  const fallbacks = allowedRefs([...extraFallbacks, ...chain])
    .filter((m) => !(m.provider === primary.provider && m.model === primary.model));
  return {
    task,
    primary,
    fallbacks,
    timeoutMs: Number(env(`AI_TIMEOUT_MS_${taskKey}`) || opts.timeoutMs || 20000),
    maxRetries: Math.max(0, Math.min(3, Number(env(`AI_RETRIES_${taskKey}`) ?? opts.maxRetries))),
    temperature: opts.temperature ?? 0.2,
    maxTokens: opts.maxTokens ?? 1800,
    jsonMode: opts.jsonMode ?? true,
    qualityTier: tier,
  };
}

export function getRouterConfig(): RouterConfig {
  const locked = env('AI_BENCHMARK_LOCK_PROVIDER') as ProviderName | undefined;
  const providerOrder = locked && locked in PROVIDER_POLICIES ? [locked] : getProviderOrder();
  const providerAvailability = getProviderAvailability().filter((p) => providerOrder.includes(p.provider));
  const activeProviders = providerAvailability
    .filter((p) => p.enabled && p.configured && isModelAllowed(parseModelRef(p.activeModel, p.provider, p.activeModel)).allowed)
    .map((p) => p.provider);

  const tierChains: Record<QualityTier, ModelRef[]> = {
    fast: tierCandidates('fast', activeProviders.length ? activeProviders : ['openrouter']),
    balanced: tierCandidates('balanced', activeProviders.length ? activeProviders : ['openrouter']),
    reasoning: tierCandidates('reasoning', activeProviders.length ? activeProviders : ['openrouter']),
  };

  const baseRoute = (
    task: LLMTask, taskKey: string, tier: QualityTier,
    timeoutMs: number, maxTokens: number, temperature: number, maxRetries = 1,
    jsonMode = true
  ) => route(task, taskKey, tier, { timeoutMs, maxTokens, temperature, maxRetries, jsonMode }, providerOrder, tierChains);

  const routes: Record<LLMTask, TaskRoutePolicy> = {
    resume_extraction: baseRoute('resume_extraction', 'RESUME_EXTRACTION', 'fast', 25000, 2600, 0.1),
    question_generation: baseRoute('question_generation', 'QUESTION_GENERATION', 'balanced', 20000, 1400, 0.2),
    question_generation_mcq: baseRoute('question_generation_mcq', 'QUESTION_GENERATION_MCQ', 'fast', 15000, 900, 0.2),
    question_generation_open_ended: baseRoute('question_generation_open_ended', 'QUESTION_GENERATION_OPEN_ENDED', 'balanced', 20000, 1200, 0.25),
    question_generation_numerical: baseRoute('question_generation_numerical', 'QUESTION_GENERATION_NUMERICAL', 'reasoning', 20000, 1200, 0.1),
    question_generation_analytical: baseRoute('question_generation_analytical', 'QUESTION_GENERATION_ANALYTICAL', 'reasoning', 25000, 1500, 0.25),
    answer_evaluation: baseRoute('answer_evaluation', 'ANSWER_EVALUATION', 'reasoning', 20000, 1400, 0.1),
    follow_up_generation: baseRoute('follow_up_generation', 'FOLLOW_UP_GENERATION', 'balanced', 20000, 1100, 0.3),
    difficulty_classification: baseRoute('difficulty_classification', 'DIFFICULTY_CLASSIFICATION', 'fast', 12000, 500, 0),
    weakness_detection: baseRoute('weakness_detection', 'WEAKNESS_DETECTION', 'balanced', 15000, 900, 0.1),
    mock_interview_evaluation: baseRoute('mock_interview_evaluation', 'MOCK_INTERVIEW_EVALUATION', 'reasoning', 25000, 1800, 0.2),
    ai_quality_judging: baseRoute('ai_quality_judging', 'AI_QUALITY_JUDGING', 'reasoning', 20000, 1200, 0),
    explanation_enrichment: baseRoute('explanation_enrichment', 'EXPLANATION_ENRICHMENT', 'fast', 15000, 700, 0.1),
    generic: baseRoute('generic', 'GENERIC', 'balanced', 20000, 1200, 0.2),
  };

  const benchmarkModels = allowedRefs([
    ...Object.values(routes).map((r) => r.primary),
    ...tierChains.fast,
    ...tierChains.balanced,
    ...tierChains.reasoning,
  ]);

  return {
    defaultProvider: activeProviders[0] || 'openrouter',
    providerOrder,
    providerAvailability,
    routes,
    benchmarkModels,
    allowPaidModels: paidModelsExplicitlyAllowed(),
    freeOnly: freeOnlyMode(),
  };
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
