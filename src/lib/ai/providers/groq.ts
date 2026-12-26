import { createOpenAICompatibleAdapter } from './openai-compatible';
import type { ProviderAdapter } from './types';

/** GroqCloud OpenAI-compatible endpoint (Free Plan verified in official rate-limit docs). */
export const groqAdapter: ProviderAdapter = createOpenAICompatibleAdapter({
  provider: 'groq',
  defaultBaseUrl: 'https://api.groq.com/openai/v1',
  apiKeyEnv: 'GROQ_API_KEY',
});
