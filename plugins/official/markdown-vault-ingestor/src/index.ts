import { createHash } from "node:crypto";
import { parentPort, type MessagePort } from "node:worker_threads";

/** Deterministic K-5 grounded section record emitted for Markdown Vault files. */
export interface MarkdownSectionSpan {
  readonly sourceId: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly quoteHash: string;
  readonly heading: string;
}

/**
 * Splits a UTF-8 Markdown file into grounded heading sections carrying exact
 * character offsets and SHA-256 quote hashes (KVCS K-5).
 *
 * Time Complexity: O(N), single linear scan over document text length N.
 * Space Complexity: O(S), proportional to the number of Markdown headings S.
 *
 * @param sourceId Stable vault source identifier.
 * @param markdown Raw Markdown file text.
 * @returns Ordered list of grounded evidence spans.
 */
export function ingestMarkdownSections(
  sourceId: string,
  markdown: string,
): MarkdownSectionSpan[] {
  if (markdown.length === 0) {
    return [];
  }
  const headingMatches = [...markdown.matchAll(/^#{1,6}\s+(.+)$/gm)];
  if (headingMatches.length === 0) {
    const hash = createHash("sha256").update(markdown, "utf8").digest("hex");
    return [
      {
        sourceId,
        startOffset: 0,
        endOffset: markdown.length,
        quoteHash: hash,
        heading: "root",
      },
    ];
  }

  const spans: MarkdownSectionSpan[] = [];
  for (let i = 0; i < headingMatches.length; i += 1) {
    const current = headingMatches[i];
    if (current === undefined || current.index === undefined) {
      continue;
    }
    const next = headingMatches[i + 1];
    const startOffset = current.index;
    const endOffset = next?.index ?? markdown.length;
    if (endOffset <= startOffset) {
      continue;
    }
    const excerpt = markdown.slice(startOffset, endOffset);
    spans.push({
      sourceId,
      startOffset,
      endOffset,
      quoteHash: createHash("sha256").update(excerpt, "utf8").digest("hex"),
      heading: (current[1] ?? "section").trim(),
    });
  }
  return spans;
}

/** Grounded K-5 span shape returned by the `ingestor.ingest` worker RPC. */
export interface MarkdownIngestorRpcSpan {
  readonly sourceId: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly quoteHash: string;
  readonly excerpt: string;
  readonly tags: readonly string[];
}

/** Result returned by the Markdown ingestor worker RPC. */
export interface MarkdownIngestorRpcResult {
  readonly spans: readonly MarkdownIngestorRpcSpan[];
}

/**
 * Converts heading-bounded Markdown sections into grounded K-5 spans carrying
 * exact excerpts and `heading:*` semantic tags.
 *
 * Time Complexity: O(N), linear in Markdown length N.
 * Space Complexity: O(S), proportional to emitted section count S.
 *
 * @param sourceId Stable document source identifier.
 * @param markdown Raw Markdown text.
 * @returns Grounded spans for `ingestor.ingest`.
 */
export function ingestMarkdownDocument(
  sourceId: string,
  markdown: string,
): MarkdownIngestorRpcResult {
  const spans: MarkdownIngestorRpcSpan[] = [];
  for (const section of ingestMarkdownSections(sourceId, markdown)) {
    const excerpt = markdown.slice(section.startOffset, section.endOffset);
    if (excerpt.length === 0) {
      continue;
    }
    spans.push({
      sourceId,
      startOffset: section.startOffset,
      endOffset: section.endOffset,
      quoteHash: section.quoteHash,
      excerpt,
      tags: [`heading:${section.heading}`],
    });
  }
  return { spans };
}

/**
 * Dispatches a worker RPC method to the Markdown ingestor implementation.
 *
 * @param method Requested RPC method name.
 * @param params Raw JSON parameters forwarded by the plugin host.
 * @returns `{ spans }` grounded Markdown spans.
 * @throws {Error} If the method is unsupported or parameters are malformed.
 */
export function handleMarkdownIngestorRpc(
  method: string,
  params: unknown,
): MarkdownIngestorRpcResult {
  if (method !== "ingestor.ingest") {
    throw new Error(`Unsupported markdown ingestor method: ${method}`);
  }
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    throw new Error("ingestor.ingest params must be a plain object.");
  }
  const record = params as Record<string, unknown>;
  const sourceId = typeof record.sourceId === "string" ? record.sourceId : "";
  let content = typeof record.content === "string" ? record.content : "";
  if (
    content.length === 0 &&
    typeof record.contentBase64 === "string" &&
    record.contentBase64.length > 0
  ) {
    content = Buffer.from(record.contentBase64, "base64").toString("utf8");
  }
  return ingestMarkdownDocument(sourceId, content);
}

function handleWorkerMessage(port: MessagePort, message: unknown): void {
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
    const result = handleMarkdownIngestorRpc(method, record.params);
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
    handleWorkerMessage(port, message);
  });
}
