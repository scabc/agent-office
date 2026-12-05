import type { AdapterDescriptor } from '../../shared/extensions.ts';
import type { AdapterType } from '../../shared/types.ts';
import { AnthropicAdapter } from './anthropic.ts';
import type { AgentAdapter } from './base.ts';
import { GeminiAdapter } from './gemini.ts';
import { LocalCliAdapter } from './localCli.ts';
import { MockAdapter } from './mock.ts';
import { OpenAICompatAdapter } from './openaiCompat.ts';
import { McpHttpAdapter, WebhookAdapter } from './webhook.ts';

interface RegisteredAdapterEntry {
  adapter: AgentAdapter;
  descriptor: AdapterDescriptor;
}

const BUILTIN_ENTRIES: RegisteredAdapterEntry[] = [
  {
    adapter: new OpenAICompatAdapter(),
    descriptor: {
      type: 'openai_compat',
      label: 'OpenAI / 兼容 API',
      builtin: true,
      status: 'stable',
      capabilities: {
        streaming: true,
        vision: true,
        tools: true,
        sessionResume: false,
        liveProbe: true,
      },
      description: '支持 ChatCompletions 与 Responses API，覆盖 OpenAI、DeepSeek、OpenRouter 及自定义 OpenAI 兼容端点',
    },
  },
  {
    adapter: new AnthropicAdapter(),
    descriptor: {
      type: 'anthropic',
      label: 'Anthropic Claude API',
      builtin: true,
      status: 'stable',
      capabilities: {
        streaming: true,
        vision: true,
        tools: true,
        sessionResume: false,
        liveProbe: true,
      },
      description: '原生 Anthropic /v1/messages SSE 流式接口，支持视觉与受控工具调用',
    },
  },
  {
    adapter: new GeminiAdapter(),
    descriptor: {
      type: 'gemini',
      label: 'Google Gemini API',
      builtin: true,
      status: 'stable',
      capabilities: {
        streaming: true,
        vision: true,
        tools: true,
        sessionResume: false,
        liveProbe: true,
      },
      description: '原生 Gemini streamGenerateContent SSE 接口，支持多模态图片与函数声明',
    },
  },
  {
    adapter: new LocalCliAdapter(),
    descriptor: {
      type: 'local_cli',
      label: '本地 CLI Agent 引擎',
      builtin: true,
      status: 'stable',
      capabilities: {
        streaming: true,
        vision: false,
        tools: true,
        sessionResume: true,
        liveProbe: true,
      },
      description: '统一驱动 Claude / Codex / Gemini / AGY / OpenCode / Kiro / Ollama / 自定义命令，支持原生活话续聊与轨迹流',
    },
  },
  {
    adapter: new MockAdapter(),
    descriptor: {
      type: 'mock',
      label: '本地演示 Mock',
      builtin: true,
      status: 'stable',
      capabilities: {
        streaming: true,
        vision: false,
        tools: true,
        sessionResume: false,
        liveProbe: true,
      },
      description: '零密钥零依赖本地规则演示引擎，用于离线体验群聊协作与审批流程',
    },
  },
  {
    adapter: new McpHttpAdapter(),
    descriptor: {
      type: 'mcp',
      label: 'MCP HTTP JSON-RPC Bot',
      builtin: true,
      status: 'beta',
      capabilities: {
        streaming: false,
        vision: false,
        tools: true,
        sessionResume: false,
        liveProbe: true,
      },
      description: '将远程 HTTP/SSE MCP 服务暴露的对话工具接入为数字同事',
    },
  },
  {
    adapter: new WebhookAdapter(),
    descriptor: {
      type: 'webhook',
      label: 'Webhook Bot',
      builtin: true,
      status: 'stable',
      capabilities: {
        streaming: true,
        vision: false,
        tools: true,
        sessionResume: false,
        liveProbe: true,
      },
      description: '向自定义 HTTP/SSE Webhook 推送对话上下文与附件摘要并流式回传响应',
    },
  },
];

const BUILTIN_TYPES = new Set<string>(BUILTIN_ENTRIES.map((e) => e.descriptor.type));
const mockFallback = BUILTIN_ENTRIES.find((e) => e.descriptor.type === 'mock')!.adapter;
const registry = new Map<string, RegisteredAdapterEntry>(
  BUILTIN_ENTRIES.map((entry) => [entry.descriptor.type, entry]),
);

export function getAdapter(type: AdapterType | string): AgentAdapter {
  return registry.get(type)?.adapter ?? mockFallback;
}

export function hasAdapter(type: string): boolean {
  return registry.has(type);
}

export function registerAdapter(
  adapter: AgentAdapter,
  descriptor?: Partial<Omit<AdapterDescriptor, 'type' | 'builtin'>>,
): () => void {
  const type = String(adapter.type).trim();
  if (!type) {
    throw new Error('Adapter type 不能为空');
  }
  const previous = registry.get(type);
  const builtin = BUILTIN_TYPES.has(type);
  const fullDescriptor: AdapterDescriptor = {
    type,
    label: descriptor?.label || previous?.descriptor.label || type,
    builtin,
    status: descriptor?.status || (builtin ? 'stable' : 'beta'),
    capabilities: {
      streaming: descriptor?.capabilities?.streaming ?? false,
      vision: descriptor?.capabilities?.vision ?? false,
      tools: descriptor?.capabilities?.tools ?? false,
      sessionResume: descriptor?.capabilities?.sessionResume ?? false,
      liveProbe: descriptor?.capabilities?.liveProbe ?? Boolean(adapter.healthCheck),
    },
    description: descriptor?.description || previous?.descriptor.description || `扩展适配器 (${type})`,
  };
  registry.set(type, { adapter, descriptor: fullDescriptor });

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    if (previous) {
      registry.set(type, previous);
    } else {
      registry.delete(type);
    }
  };
}

export function unregisterAdapter(type: string): boolean {
  if (BUILTIN_TYPES.has(type)) return false;
  return registry.delete(type);
}

export function listAdapterDescriptors(): AdapterDescriptor[] {
  return Array.from(registry.values()).map((entry) => ({
    ...entry.descriptor,
    capabilities: { ...entry.descriptor.capabilities },
  }));
}
