import { parentPort, type MessagePort } from "node:worker_threads";
/** Feature bitmask flags exposed by the OpenAI-compatible provider plugin. */
export const PROVIDER_FEATURES = {
  STREAMING: 1 << 0,
  TOOL_CALLING: 1 << 1,
  EMBEDDINGS: 1 << 2,
} as const;

/** Host-injected credential-scoped fetch signature preventing raw secret exposure. */
export type ScopedFetchFn = (
  creds: { readonly keyRef: string },
  url: string,
  init: RequestInit & { readonly signal: AbortSignal },
) => Promise<Response>;

/**
 * Sandboxed reference provider routing completions via `fetchFor(this.creds)`
 * and enforcing `AbortSignal` cancellation without logging prompts or keys.
 */
export class OpenAiCompatibleProvider {
  readonly featureMask =
    PROVIDER_FEATURES.STREAMING |
    PROVIDER_FEATURES.TOOL_CALLING |
    PROVIDER_FEATURES.EMBEDDINGS;

  private readonly creds: { readonly keyRef: string };
  private readonly fetchFor: ScopedFetchFn;
  private readonly baseUrl: string;

  /**
   * Constructs a provider bound to host-managed credentials and base URL.
   *
   * @param options Runtime context containing credential handle and transport.
   */
  constructor(options: {
    readonly creds: { readonly keyRef: string };
    readonly fetchFor: ScopedFetchFn;
    readonly baseUrl: string;
  }) {
    this.creds = options.creds;
    this.fetchFor = options.fetchFor;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
  }

  /**
   * Sends a completion payload over the scoped credential transport.
   *
   * @param modelId Model identifier from user profile configuration.
   * @param prompt User prompt text.
   * @param signal Cancellation `AbortSignal`.
   * @returns HTTP response returned by upstream endpoint.
   */
  complete(
    modelId: string,
    prompt: string,
    signal: AbortSignal,
  ): Promise<Response> {
    return this.fetchFor(this.creds, `${this.baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: modelId,
        messages: [{ role: "user", content: prompt }],
      }),
      signal,
    });
  }
}

/** Chat message accepted by the `llm.complete` worker RPC. */
export interface ProviderRpcMessage {
  readonly role: "system" | "user" | "assistant" | "tool";
  readonly content: string;
}

/** Parameters accepted by the OpenAI-compatible `llm.complete` worker RPC. */
export interface OpenAiProviderRpcParams {
  readonly providerId?: string;
  readonly modelId: string;
  readonly messages: readonly ProviderRpcMessage[];
  readonly temperature?: number;
  readonly maxTokens?: number;
  readonly stream?: boolean;
  /** Optional endpoint override; defaults to `https://api.openai.com/v1`. */
  readonly baseUrl?: string;
  /** Optional API key credential for direct transport tests. */
  readonly apiKey?: string;
}

/** Structured completion response matching host plugin LLM normalization. */
export interface OpenAiProviderRpcResponse {
  readonly modelId: string;
  readonly content: string;
  readonly finishReason: "stop" | "length" | "aborted" | "error" | "tool_calls";
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cachedTokens?: number;
  readonly toolCalls?: readonly {
    readonly id: string;
    readonly name: string;
    readonly argumentsJson: string;
  }[];
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

/**
 * Executes an OpenAI-compatible `/chat/completions` request through worker
 * RPC and normalizes content, tool calls, and token usage.
 *
 * @param params RPC parameters including model, messages, and optional endpoint/API key.
 * @param fetchFn Injectable fetch implementation (defaults to global `fetch`).
 * @returns Normalized completion payload for the plugin host.
 * @throws {Error} On malformed parameters or upstream HTTP failure.
 */
export async function completeOpenAiCompatibleRpc(
  params: OpenAiProviderRpcParams,
  fetchFn: (
    input: string | URL | Request,
    init?: RequestInit,
  ) => Promise<Response> = fetch,
): Promise<OpenAiProviderRpcResponse> {
  const modelId =
    typeof params.modelId === "string" ? params.modelId.trim() : "";
  if (modelId.length === 0) {
    throw new Error("llm.complete requires a non-empty modelId.");
  }
  if (!Array.isArray(params.messages)) {
    throw new Error("llm.complete requires a messages array.");
  }
  const baseUrl = trimTrailingSlash(
    typeof params.baseUrl === "string" && params.baseUrl.trim().length > 0
      ? params.baseUrl.trim()
      : "https://api.openai.com/v1",
  );
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (typeof params.apiKey === "string" && params.apiKey.trim().length > 0) {
    headers.authorization = `Bearer ${params.apiKey.trim()}`;
  }
  const body: Record<string, unknown> = {
    model: modelId,
    messages: params.messages,
  };
  if (typeof params.temperature === "number") {
    body.temperature = params.temperature;
  }
  if (typeof params.maxTokens === "number") {
    body.max_tokens = params.maxTokens;
  }
  const response = await fetchFn(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `OpenAI-compatible provider HTTP ${response.status}${detail.length > 0 ? `: ${detail.slice(0, 240)}` : ""}`,
    );
  }
  const payload = (await response.json()) as {
    readonly choices?: readonly {
      readonly finish_reason?: string;
      readonly message?: {
        readonly content?: string | null;
        readonly tool_calls?: readonly {
          readonly id?: string;
          readonly function?: {
            readonly name?: string;
            readonly arguments?: string;
          };
        }[];
      };
    }[];
    readonly usage?: {
      readonly prompt_tokens?: number;
      readonly completion_tokens?: number;
      readonly prompt_tokens_details?: { readonly cached_tokens?: number };
    };
  };
  const choice = payload.choices?.[0];
  const toolCalls = (choice?.message?.tool_calls ?? [])
    .map((call, index) => ({
      id: call.id ?? `rpc-tool-${index + 1}`,
      name: call.function?.name ?? "",
      argumentsJson: call.function?.arguments ?? "{}",
    }))
    .filter((call) => call.name.length > 0);
  const rawFinish = choice?.finish_reason;
  const finishReason: OpenAiProviderRpcResponse["finishReason"] =
    rawFinish === "length"
      ? "length"
      : rawFinish === "tool_calls"
        ? "tool_calls"
        : "stop";
  return {
    modelId,
    content: choice?.message?.content ?? "",
    finishReason,
    ...(typeof payload.usage?.prompt_tokens === "number"
      ? { inputTokens: payload.usage.prompt_tokens }
      : {}),
    ...(typeof payload.usage?.completion_tokens === "number"
      ? { outputTokens: payload.usage.completion_tokens }
      : {}),
    ...(typeof payload.usage?.prompt_tokens_details?.cached_tokens === "number"
      ? { cachedTokens: payload.usage.prompt_tokens_details.cached_tokens }
      : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };
}

/**
 * Dispatches a provider worker RPC method to the completion implementation.
 *
 * @param method Requested RPC method name.
 * @param params Raw JSON parameters forwarded by the plugin host.
 * @returns Normalized completion payload.
 * @throws {Error} If the method is unsupported or parameters are malformed.
 */
export async function handleProviderRpc(
  method: string,
  params: unknown,
): Promise<OpenAiProviderRpcResponse> {
  if (method !== "llm.complete") {
    throw new Error(`Unsupported custom provider method: ${method}`);
  }
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    throw new Error("llm.complete params must be a plain object.");
  }
  const record = params as Record<string, unknown>;
  return await completeOpenAiCompatibleRpc({
    modelId: typeof record.modelId === "string" ? record.modelId : "",
    messages: Array.isArray(record.messages)
      ? (record.messages as ProviderRpcMessage[])
      : [],
    ...(typeof record.temperature === "number"
      ? { temperature: record.temperature }
      : {}),
    ...(typeof record.maxTokens === "number"
      ? { maxTokens: record.maxTokens }
      : {}),
    ...(typeof record.stream === "boolean" ? { stream: record.stream } : {}),
    ...(typeof record.baseUrl === "string" ? { baseUrl: record.baseUrl } : {}),
    ...(typeof record.apiKey === "string" ? { apiKey: record.apiKey } : {}),
  });
}

async function handleWorkerMessage(
  port: MessagePort,
  message: unknown,
): Promise<void> {
  if (typeof message !== "object" || message === null) {
    return;
  }
  const record = message as Record<string, unknown>;
  if (typeof record.id !== "string") {
    return;
  }
  const id = record.id;
  const method = typeof record.method === "string" ? record.method : "";
  try {
    const result = await handleProviderRpc(method, record.params);
    port.postMessage({ id, result });
  } catch (error) {
    port.postMessage({
      id,
      error: {
        code: "PLUGIN_EXEC_ERROR",
        message: error instanceof Error ? error.message : String(error),
      },
    });
  }
}

if (parentPort !== null) {
  const port: MessagePort = parentPort;
  port.on("message", (message: unknown) => {
    void handleWorkerMessage(port, message);
  });
}
