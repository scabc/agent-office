import type { AgentPublic } from './types.ts';

// This describes the transport, not whether the configured model can interpret images.
export function canReceiveCommissionImages(agent?: Pick<AgentPublic, 'adapter_type' | 'config_summary'> | null): boolean {
  return Boolean(agent && (['anthropic', 'gemini', 'openai_compat'].includes(agent.adapter_type)
    || (agent.adapter_type === 'local_cli' && agent.config_summary.cliPreset === 'codex')));
}

// Image review sends customer material only through API transports. Native CLI
// can receive production references, but a CLI reviewer has host-side tools.
export function canReviewCommissionImages(agent?: Pick<AgentPublic, 'adapter_type'> | null): boolean {
  return Boolean(agent && ['anthropic', 'gemini', 'openai_compat'].includes(agent.adapter_type));
}
