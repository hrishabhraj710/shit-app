import { createOpenAICompatibleAdapter } from './openai-compatible';
import type { ProviderAdapter } from './types';

/**
 * Cerebras Shared Inference OpenAI-compatible endpoint.
 * Disabled by default by zero-cost policy: official docs specify only a $5,
 * 30-day Free Trial requiring a verified payment method, not a $0 tier.
 */
export const cerebrasAdapter: ProviderAdapter = createOpenAICompatibleAdapter({
  provider: 'cerebras',
  defaultBaseUrl: 'https://api.cerebras.ai/v1',
  apiKeyEnv: 'CEREBRAS_API_KEY',
  maxTokensField: 'max_completion_tokens',
});
