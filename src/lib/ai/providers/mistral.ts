import { createOpenAICompatibleAdapter } from './openai-compatible';
import type { ProviderAdapter } from './types';

/**
 * Mistral La Plateforme OpenAI-compatible endpoint.
 * Disabled by default by zero-cost policy: official docs state Free mode has
 * no API usage (HTTP 402 code 2314) without a paid subscription / prepaid credits.
 */
export const mistralAdapter: ProviderAdapter = createOpenAICompatibleAdapter({
  provider: 'mistral',
  defaultBaseUrl: 'https://api.mistral.ai/v1',
  apiKeyEnv: 'MISTRAL_API_KEY',
});
