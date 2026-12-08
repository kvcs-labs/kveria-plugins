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
