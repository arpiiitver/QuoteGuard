import { LlmError, type LlmProvider, type ProviderRequest, type ProviderResponse } from './types.js';

interface OllamaChatResponse {
  message: { content: string };
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider implements LlmProvider {
  readonly id = 'ollama';

  constructor(private readonly baseUrl: string) {}

  async generate(request: ProviderRequest): Promise<ProviderResponse> {
    let response: Response;
    try {
      response = await fetch(new URL('/api/chat', this.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: request.signal,
        body: JSON.stringify({
          model: request.model,
          stream: false,
          think: false,
          format: request.jsonSchema,
          options: { temperature: request.temperature },
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.prompt },
          ],
        }),
      });
    } catch (error) {
      throw new LlmError('transient', `Ollama request failed: ${String(error)}`);
    }
    if (!response.ok) {
      const kind = response.status >= 500 ? 'transient' : 'fatal';
      throw new LlmError(kind, `Ollama ${response.status}: ${await response.text()}`);
    }
    const body = (await response.json()) as OllamaChatResponse;
    return {
      text: body.message.content,
      usage: {
        inputTokens: body.prompt_eval_count ?? 0,
        cachedInputTokens: 0,
        outputTokens: body.eval_count ?? 0,
      },
    };
  }
}
