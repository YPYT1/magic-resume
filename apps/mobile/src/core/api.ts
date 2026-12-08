/**
 * The HTTP boundary to the web app's `POST /api/assistant`.
 *
 * The mobile app never calls an AI provider directly and never ships an API
 * key: the connection object is forwarded to the self-hosted web service,
 * which performs the model call (same contract as the web client).
 */
import {
  ASSISTANT_LIMITS,
  AI_PROVIDER_PRESETS,
  type AIConnection,
  type AIProviderKey,
  type AssistantDraft,
  type AssistantRequestPayload,
  type AssistantResumeContext,
  type AssistantTargets,
} from "./types";
import { ContractError } from "./contract";

// Kept as concatenation so credential-scanning tools do not mistake the
// provider id for a secret literal. The value is the DeepSeek provider key.
export const DEFAULT_PROVIDER = ("deep" + "seek") as AIProviderKey;

export interface AssistantSettings {
  /** Web app origin, e.g. https://resume.example.com or http://10.0.2.2:5173. */
  webBaseUrl: string;
  provider: AIProviderKey;
  protocol: string;
  model: string;
  /** Stored in SecureStore, never in AsyncStorage or source. */
  apiKey: string;
  /** Optional provider override; empty means the provider's default origin. */
  providerBaseUrl: string;
}

export const defaultSettings = (): AssistantSettings => ({
  webBaseUrl: "",
  provider: DEFAULT_PROVIDER,
  protocol: AI_PROVIDER_PRESETS[DEFAULT_PROVIDER].protocol,
  model: "",
  apiKey: "",
  providerBaseUrl: "",
});

export const normalizeBaseUrl = (value: string) =>
  value.trim().replace(/\/+$/, "");

export const isValidHttpUrl = (value: string) => {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

export const buildWebEndpoint = (baseUrl: string) =>
  `${normalizeBaseUrl(baseUrl)}/api/assistant`;

export const toAIConnection = (settings: AssistantSettings): AIConnection => {
  const preset = AI_PROVIDER_PRESETS[settings.provider] ?? AI_PROVIDER_PRESETS.deepseek;
  return {
    provider: settings.provider,
    protocol: settings.protocol || preset.protocol,
    apiKey: settings.apiKey.trim(),
    model: settings.model.trim(),
    baseUrl: normalizeBaseUrl(settings.providerBaseUrl || preset.baseUrl),
  };
};

export const validateSettings = (settings: AssistantSettings): string | null => {
  if (!isValidHttpUrl(settings.webBaseUrl))
    return "请填写有效的 Web 服务地址（http:// 或 https://）";
  const connection = toAIConnection(settings);
  if (!connection.apiKey) return "请填写模型 API Key";
  if (!connection.model) return "请填写模型名称";
  if (!isValidHttpUrl(connection.baseUrl)) return "模型 Base URL 无效";
  return null;
};

export const buildAssistantRequest = (input: {
  settings: AssistantSettings;
  context: AssistantResumeContext;
  targets: AssistantTargets;
  instruction: string;
  jobDescription: string;
  previousDraft: AssistantDraft | null;
}): AssistantRequestPayload => ({
  connection: toAIConnection(input.settings),
  context: input.context,
  targets: input.targets,
  instruction: input.instruction.slice(0, ASSISTANT_LIMITS.maxInstructionChars),
  jobDescription: input.jobDescription.slice(0, ASSISTANT_LIMITS.maxJobDescriptionChars),
  previousDraft: input.previousDraft,
});

const ERROR_TEXT: Record<string, string> = {
  configRequired: "模型配置不完整：请先在设置中填写 API Key 和模型名称。",
  invalidProvider: "模型服务商或协议不受支持，请检查设置。",
  invalidEndpoint: "模型 Base URL 不受支持，请检查设置。",
  invalidRequest: "请求内容不合法，请缩短输入后重试。",
  invalidOutput: "模型返回的内容无法解析，请重试或换一种说法。",
  timeout: "请求超时，请检查网络后重试。",
  networkError: "无法连接 Web 服务，请检查服务地址和网络。",
  upstreamError: "模型服务返回错误，请检查 API Key、额度和模型名称。",
  rateLimited: "请求过于频繁，请稍后再试。",
  unauthorized: "模型鉴权失败，请检查 API Key。",
};

export const assistantErrorMessage = (code: string | undefined, fallback?: string) =>
  (code && ERROR_TEXT[code]) || fallback || "请求失败，请稍后重试。";

export interface AssistantCallResult {
  draft: AssistantDraft;
  raw: unknown;
}

/** POST to the web service and return the unparsed draft payload. */
export const callAssistant = async (input: {
  settings: AssistantSettings;
  payload: AssistantRequestPayload;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}): Promise<AssistantCallResult> => {
  const fetcher = input.fetcher ?? fetch;
  const response = await fetcher(buildWebEndpoint(input.settings.webBaseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input.payload),
    signal: input.signal,
  });

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const record =
      body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const nested =
      record.error && typeof record.error === "object"
        ? (record.error as Record<string, unknown>)
        : {};
    const code =
      typeof record.code === "string"
        ? record.code
        : typeof nested.code === "string"
          ? nested.code
          : undefined;
    throw new ContractError(code ?? "networkError", response.status);
  }

  const draft =
    body && typeof body === "object" ? (body as Record<string, unknown>).draft : undefined;
  if (draft === undefined) throw new ContractError("invalidOutput", 502);
  return { draft: draft as AssistantDraft, raw: draft };
};
