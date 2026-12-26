import type { ProviderName } from '../model-config';
import type { ProviderAdapter } from './types';
import { openRouterAdapter } from './openrouter';
import { geminiAdapter } from './gemini';
import { groqAdapter } from './groq';
import { cerebrasAdapter } from './cerebras';
import { mistralAdapter } from './mistral';
import { createOpenAICompatibleAdapter } from './openai-compatible';

const customOpenAICompatibleAdapter = createOpenAICompatibleAdapter({
  provider: 'openai_compatible',
  defaultBaseUrl: process.env.OPENAI_COMPATIBLE_BASE_URL || '',
  apiKeyEnv: 'OPENAI_COMPATIBLE_API_KEY',
});

export const PROVIDER_ADAPTERS: Record<ProviderName, ProviderAdapter> = {
  openrouter: openRouterAdapter,
  gemini: geminiAdapter,
  groq: groqAdapter,
  cerebras: cerebrasAdapter,
  mistral: mistralAdapter,
  openai_compatible: customOpenAICompatibleAdapter,
};

export function getAdapter(provider: ProviderName): ProviderAdapter {
  return PROVIDER_ADAPTERS[provider];
}

export * from './types';
