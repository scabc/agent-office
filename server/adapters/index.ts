import type { AdapterType } from '../../shared/types.ts';
import type { AgentAdapter } from './base.ts';
import { AnthropicAdapter } from './anthropic.ts';
import { GeminiAdapter } from './gemini.ts';
import { LocalCliAdapter } from './localCli.ts';
import { MockAdapter } from './mock.ts';
import { OpenAICompatAdapter } from './openaiCompat.ts';
import { McpHttpAdapter, WebhookAdapter } from './webhook.ts';

const registry: Record<AdapterType, AgentAdapter> = {
  openai_compat: new OpenAICompatAdapter(),
  anthropic: new AnthropicAdapter(),
  gemini: new GeminiAdapter(),
  local_cli: new LocalCliAdapter(),
  mock: new MockAdapter(),
  mcp: new McpHttpAdapter(),
  webhook: new WebhookAdapter(),
};

export function getAdapter(type: AdapterType): AgentAdapter {
  return registry[type] ?? registry.mock;
}
