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

const DEFAULT_GEMINI_BASE = 'https://generativelanguage.googleapis.com';
const API_REVISION = '2026-05-20';

/**
 * Google Gemini Developer API (Interactions API, stateless).
 * Official docs:
 * - https://ai.google.dev/gemini-api/docs/text-generation
 * - https://ai.google.dev/gemini-api/docs/structured-output
 * - https://ai.google.dev/gemini-api/docs/pricing (Free tier: free input & output tokens)
 */
function buildRequestBody(request: ProviderCallRequest): Record<string, unknown> {
  const system = request.messages.filter((m) => m.role === 'system').map((m) => m.content.trim()).filter(Boolean).join('\n\n');
  const conversation = request.messages
    .filter((m) => m.role !== 'system')
    .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}:\n${m.content}`)
    .join('\n\n');

  const body: Record<string, unknown> = {
    model: request.ref.model,
    store: false,
    input: [{ type: 'user_input', content: [{ type: 'text', text: conversation }] }],
    generation_config: { max_output_tokens: request.maxTokens },
  };
  if (system) body.system_instruction = system;
  if (request.jsonMode) {
    body.response_format = { type: 'text', mime_type: 'application/json' };
  }
  return body;
}

function extractOutputText(data: Record<string, unknown>): string | undefined {
  if (typeof data.output_text === 'string' && data.output_text.trim()) return data.output_text;
  const steps = Array.isArray(data.steps) ? data.steps : Array.isArray(data.output) ? data.output : [];
  const texts: string[] = [];
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const content = (step as Record<string, unknown>).content;
    if (!Array.isArray(content)) continue;
    for (const item of content) {
      if (item && typeof item === 'object' && (item as Record<string, unknown>).type === 'text') {
        const t = (item as Record<string, unknown>).text;
        if (typeof t === 'string' && t.trim()) texts.push(t);
      }
    }
  }
  return texts.length ? texts.join('\n') : undefined;
}

export const geminiAdapter: ProviderAdapter = {
  provider: 'gemini',
  async call(request: ProviderCallRequest): Promise<ProviderCallResult> {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) throw new ProviderHttpError(401, 'Missing API key (GEMINI_API_KEY)');

    const base = (request.ref.baseUrl || DEFAULT_GEMINI_BASE).replace(/\/$/, '');
    const url = `${base}/v1beta/interactions`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), request.timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'x-goog-api-key': key,
          'Content-Type': 'application/json',
          'Api-Revision': API_REVISION,
        },
        body: JSON.stringify(buildRequestBody(request)),
        signal: controller.signal,
      });

      if (res.status === 429) {
        await res.text().catch(() => '');
        throw new ProviderRateLimitError(
          `Rate limited (gemini/${request.ref.model})`,
          parseRetryAfter(res.headers.get('retry-after')) ?? 1200
        );
      }

      const text = await res.text();
      if (!res.ok) {
        throw new ProviderHttpError(
          res.status,
          `Provider error ${res.status} (gemini/${request.ref.model})${text ? `: ${redactProviderError(text)}` : ''}`
        );
      }

      let data: Record<string, unknown>;
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new MalformedJsonError(`Invalid JSON response from gemini/${request.ref.model}`);
      }
      const output = extractOutputText(data);
      if (!output) throw new MalformedJsonError(`Empty response from gemini/${request.ref.model}`);
      const usageRaw = data.usage_metadata ?? data.usage;
      return {
        text: output,
        usage: normalizeUsage(usageRaw),
        status: res.status,
        headers: res.headers,
      };
    } catch (err: unknown) {
      if (err instanceof ProviderHttpError || err instanceof MalformedJsonError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ProviderTimeoutError(`Timeout after ${request.timeoutMs}ms (gemini/${request.ref.model})`);
      }
      throw err instanceof Error ? err : new Error(String(err));
    } finally {
      clearTimeout(timeout);
    }
  },
};
