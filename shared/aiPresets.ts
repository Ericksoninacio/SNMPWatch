export type AiProviderKind = "groq" | "nvidia" | "custom";

export type AiPreset = {
  readonly provider: AiProviderKind;
  readonly name: string;
  readonly apiBaseUrl: string;
  readonly model: string;
  readonly temperature: number;
  readonly topP: number | null;
  readonly maxTokens: number;
  readonly extraPayloadJson: string | null;
  readonly tokenPlaceholder: string;
};

export const AI_PRESETS: Record<AiProviderKind, AiPreset> = {
  groq: {
    provider: "groq",
    name: "Groq",
    apiBaseUrl: "https://api.groq.com/openai/v1/chat/completions",
    model: "openai/gpt-oss-120b",
    temperature: 0.3,
    topP: 1,
    maxTokens: 2048,
    extraPayloadJson: null,
    tokenPlaceholder: "gsk_…",
  },
  nvidia: {
    provider: "nvidia",
    name: "NVIDIA",
    apiBaseUrl: "https://integrate.api.nvidia.com/v1/chat/completions",
    model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    temperature: 1,
    topP: 0.95,
    maxTokens: 8192,
    extraPayloadJson: '{"chat_template_kwargs":{"enable_thinking":true},"parallel_tool_calls":true}',
    tokenPlaceholder: "nvapi-…",
  },
  custom: {
    provider: "custom",
    name: "Personalizado",
    apiBaseUrl: "",
    model: "",
    temperature: 0.5,
    topP: 1,
    maxTokens: 1024,
    extraPayloadJson: null,
    tokenPlaceholder: "Bearer token",
  },
};

export const DEFAULT_AI_PRESET = AI_PRESETS.groq;

export function presetForProvider(provider: AiProviderKind): AiPreset {
  return AI_PRESETS[provider];
}
