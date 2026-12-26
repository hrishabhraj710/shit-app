import { createOpenAICompatibleAdapter } from './openai-compatible';
import type { ProviderAdapter } from './types';

/** OpenRouter OpenAI-compatible endpoint; preserves existing :free routing. */
export const openRouterAdapter: ProviderAdapter = createOpenAICompatibleAdapter({
  provider: 'openrouter',
  defaultBaseUrl: 'https://openrouter.ai/api/v1',
  apiKeyEnv: 'OPENROUTER_API_KEY',
  extraHeaders: {
    'HTTP-Referer': process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
    'X-Title': 'SH!T - Adaptive Resume Mastery Platform',
  },
});
