import { createHash } from "node:crypto";

/** Host-provided minimal execution context for starter plugins. */
export interface StarterPluginContext {
  readonly kvcs: {
    readonly computeQuoteHash: (excerpt: string) => string;
  };
  readonly fetch: typeof fetch;
}

/**
 * Starter ingestor emitting K-5 grounded evidence spans using deterministic hashes.
 *
 * @param text Raw source document content.
 * @param sourceId Stable vault source identifier.
 * @param ctx Capability-gated host context (`ctx.kvcs`, `ctx.fetch`).
 * @returns Non-empty grounded span descriptor.
 */
export function ingestSampleSpan(
  text: string,
  sourceId: string,
  ctx?: StarterPluginContext,
): {
  readonly sourceId: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly quoteHash: string;
} {
  const excerpt = text.slice(0, Math.min(text.length, 256));
  const quoteHash =
    ctx?.kvcs.computeQuoteHash(excerpt) ??
    createHash("sha256").update(excerpt, "utf8").digest("hex");
  return {
    sourceId,
    startOffset: 0,
    endOffset: excerpt.length,
    quoteHash,
  };
}
