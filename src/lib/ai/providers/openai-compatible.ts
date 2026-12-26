import {
  MalformedJsonError,
  ProviderHttpError,
  ProviderRateLimitError,
  ProviderTimeoutError,
  normalizeUsage,
  parseRetryAfter,
  redactProviderError,
  type ProviderAdapter,
  type ProviderCallRequest,
  type ProviderCallResult,
} from './types';
import type { ProviderName } from '../model-config';

export interface OpenAICompatibleConfig {
  provider: ProviderName;
  defaultBaseUrl: string;
  apiKeyEnv: string;
  extraHeaders?: Record<string, string>;
  /** Cerebras documents max_completion_tokens for quota reservation. */
  maxTokensField?: 'max_tokens' | 'max_completion_tokens';
}

export function createOpenAICompatibleAdapter(config: OpenAICompatibleConfig): ProviderAdapter {
  return {
    provider: config.provider,
    async call(request: ProviderCallRequest): Promise<ProviderCallResult> {
      const key = process.env[config.apiKeyEnv]?.trim();
      if (!key) throw new ProviderHttpError(401, `Missing API key (${config.apiKeyEnv})`);

      const base = (request.ref.baseUrl || config.defaultBaseUrl).replace(/\/$/, '');
      const url = `${base}/chat/completions`;
      const body: Record<string, unknown> = {
        model: request.ref.model,
        messages: request.messages,
        [config.maxTokensField || 'max_tokens']: request.maxTokens,
      };
      // Do not send temperature on reasoning models that reject or ignore custom sampling values.
      if (config.provider !== 'groq' || !request.ref.model.includes('gpt-oss')) {
        body.temperature = request.temperature;
      }
      if (request.jsonMode) body.response_format = { type: 'json_object' };

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), request.timeoutMs);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
            ...(config.extraHeaders || {}),
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (res.status === 429) {
          await res.text().catch(() => '');
          throw new ProviderRateLimitError(
            `Rate limited (${config.provider}/${request.ref.model})`,
            parseRetryAfter(res.headers.get('retry-after')) ?? 1200
          );
        }

        const text = await res.text();
        if (!res.ok) {
          throw new ProviderHttpError(
            res.status,
            `Provider error ${res.status} (${config.provider}/${request.ref.model})${text ? `: ${redactProviderError(text)}` : ''}`
          );
        }

        let data: {
          choices?: Array<{ message?: { content?: unknown } }>;
          usage?: unknown;
        };
        try {
          data = JSON.parse(text);
        } catch {
          throw new MalformedJsonError(`Invalid JSON response from ${config.provider}/${request.ref.model}`);
        }
        const content = data?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
          throw new MalformedJsonError(`Empty response from ${config.provider}/${request.ref.model}`);
        }
        return {
          text: content,
          usage: normalizeUsage(data?.usage),
          status: res.status,
          headers: res.headers,
        };
      } catch (err: unknown) {
        if (err instanceof ProviderHttpError || err instanceof MalformedJsonError) throw err;
        if (err instanceof Error && err.name === 'AbortError') {
          throw new ProviderTimeoutError(`Timeout after ${request.timeoutMs}ms (${config.provider}/${request.ref.model})`);
        }
        throw err instanceof Error ? err : new Error(String(err));
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
