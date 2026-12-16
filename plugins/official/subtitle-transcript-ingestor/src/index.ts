import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { parentPort, type MessagePort } from "node:worker_threads";

/** Deterministic safety limits applied while ingesting subtitle transcripts. */
export interface SubtitleIngestorLimits {
  /** Maximum grounded cue spans emitted for one document. */
  readonly maxCues: number;
  /** Maximum UTF-16 characters included in a single cue excerpt span. */
  readonly maxCueExcerptChars: number;
}

/** Hard caps preventing pathological subtitle files from exhausting resources. */
export const SUBTITLE_INGESTOR_LIMITS: SubtitleIngestorLimits = Object.freeze({
  maxCues: 1000,
  maxCueExcerptChars: 16_384,
});

/** Grounded KVCS K-5 evidence span emitted for one subtitle cue. */
export interface GroundedSubtitleSpan {
  /** Stable vault source identifier matching the ingest request. */
  readonly sourceId: string;
  /** Inclusive UTF-16 start offset into the original subtitle content. */
  readonly startOffset: number;
  /** Exclusive UTF-16 end offset into the original subtitle content. */
  readonly endOffset: number;
  /** Lowercase hexadecimal SHA-256 digest of the UTF-8 excerpt. */
  readonly quoteHash: string;
  /** Exact original text covered by `[startOffset, endOffset)`. */
  readonly excerpt: string;
  /** Deterministic subtitle, cue sequence, and timestamp metadata tags. */
  readonly tags: readonly string[];
}

/** Input parameters forwarded to the `ingestor.ingest` RPC method. */
export interface SubtitleIngestorParams {
  /** Optional contributed ingestor identifier (`"subtitle-transcript"`). */
  readonly ingestorId?: string;
  /** Stable vault source identifier for emitted spans. */
  readonly sourceId: string;
  /** Detected MIME media type (for example `application/x-subrip`). */
  readonly mediaType: string;
  /** Canonical UTF-8 subtitle text when available. */
  readonly content?: string;
  /** Base64-encoded subtitle bytes used only when `content` is empty or absent. */
  readonly contentBase64?: string;
  /** Active Vault identifier. */
  readonly vaultId?: string;
  /** Vault `SourceRef` identifier owning the subtitle file. */
  readonly sourceRefId?: string;
}

/** Verified ingestor result wrapper returned by `ingestor.ingest`. */
export interface SubtitleIngestorResult {
  /** Grounded K-5 cue spans ordered by appearance in the subtitle file. */
  readonly spans: readonly GroundedSubtitleSpan[];
}

interface OffsetLine {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

interface ParsedTiming {
  readonly start: string;
  readonly end: string;
}

const TIMING_LINE_RE =
  /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})(?:\s+.*)?$/;
const SKIPPED_METADATA_BLOCK_RE = /^(?:NOTE|STYLE|REGION)(?:\s|$)/;

function splitLinesWithOffsets(content: string): OffsetLine[] {
  const lines: OffsetLine[] = [];
  let position = 0;
  while (position < content.length) {
    const lineStart = position;
    while (
      position < content.length &&
      content[position] !== "\n" &&
      content[position] !== "\r"
    ) {
      position += 1;
    }
    const textEnd = position;
    lines.push({
      text: content.slice(lineStart, textEnd),
      start: lineStart,
      end: textEnd,
    });
    if (position < content.length) {
      if (content[position] === "\r" && content[position + 1] === "\n") {
        position += 2;
      } else {
        position += 1;
      }
    }
  }
  return lines;
}

function groupBlocks(lines: readonly OffsetLine[]): OffsetLine[][] {
  const blocks: OffsetLine[][] = [];
  let current: OffsetLine[] = [];
  for (const line of lines) {
    if (line.text.trim().length === 0) {
      if (current.length > 0) {
        blocks.push(current);
        current = [];
      }
      continue;
    }
    current.push(line);
  }
  if (current.length > 0) {
    blocks.push(current);
  }
  return blocks;
}

function formatCanonicalTimestamp(
  hoursRaw: string | undefined,
  minutesRaw: string,
  secondsRaw: string,
  millisRaw: string,
): string | undefined {
  const hours = hoursRaw === undefined ? 0 : Number.parseInt(hoursRaw, 10);
  const minutes = Number.parseInt(minutesRaw, 10);
  const seconds = Number.parseInt(secondsRaw, 10);
  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  ) {
    return undefined;
  }
  const millis = millisRaw.padEnd(3, "0").slice(0, 3);
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${millis}`;
}

function parseTimingLine(lineText: string): ParsedTiming | undefined {
  const match = TIMING_LINE_RE.exec(lineText);
  if (match === null) {
    return undefined;
  }
  const start = formatCanonicalTimestamp(
    match[1],
    match[2] ?? "",
    match[3] ?? "",
    match[4] ?? "",
  );
  const end = formatCanonicalTimestamp(
    match[5],
    match[6] ?? "",
    match[7] ?? "",
    match[8] ?? "",
  );
  if (start === undefined || end === undefined) {
    return undefined;
  }
  return { start, end };
}

function computeQuoteHash(excerpt: string): string {
  return createHash("sha256").update(excerpt, "utf8").digest("hex");
}

function adjustCappedEnd(
  content: string,
  startOffset: number,
  endOffset: number,
  maxChars: number,
): number {
  if (endOffset - startOffset <= maxChars) {
    return endOffset;
  }
  let cappedEnd = startOffset + Math.max(1, maxChars);
  const lastCodeUnit = content.charCodeAt(cappedEnd - 1);
  if (
    lastCodeUnit >= 0xd800 &&
    lastCodeUnit <= 0xdbff &&
    cappedEnd - 1 > startOffset
  ) {
    cappedEnd -= 1;
  }
  return Math.min(cappedEnd, endOffset);
}

/**
 * Parses SRT or WebVTT subtitle content into K-5 grounded cue spans with exact
 * UTF-16 offsets into the original content, SHA-256 quote hashes, and
 * deterministic subtitle/cue/timestamp tags.
 *
 * Time Complexity: O(N), linear scan over subtitle content length N.
 * Space Complexity: O(C), proportional to emitted cue count C (capped).
 *
 * @param sourceId Stable vault source identifier attached to every span.
 * @param content Raw SRT or WebVTT UTF-8 text.
 * @returns Ordered grounded cue spans; empty content yields `[]`.
 */
export function parseSubtitleTranscript(
  sourceId: string,
  content: string,
): GroundedSubtitleSpan[] {
  if (content.length === 0) {
    return [];
  }
  const limits = SUBTITLE_INGESTOR_LIMITS;
  const lines = splitLinesWithOffsets(content);
  const blocks = groupBlocks(lines);
  const spans: GroundedSubtitleSpan[] = [];

  for (const block of blocks) {
    if (spans.length >= limits.maxCues) {
      break;
    }
    const firstText = (block[0]?.text ?? "").trim();
    if (SKIPPED_METADATA_BLOCK_RE.test(firstText)) {
      continue;
    }

    let timingIndex = -1;
    let timing: ParsedTiming | undefined;
    for (let index = 0; index < block.length; index += 1) {
      const line = block[index];
      if (line === undefined) {
        continue;
      }
      const parsed = parseTimingLine(line.text);
      if (parsed !== undefined) {
        timingIndex = index;
        timing = parsed;
        break;
      }
    }
    if (timingIndex === -1 || timing === undefined) {
      continue;
    }

    const textLines = block.slice(timingIndex + 1);
    if (textLines.length === 0) {
      continue;
    }
    const firstLine = textLines[0];
    const lastLine = textLines[textLines.length - 1];
    if (firstLine === undefined || lastLine === undefined) {
      continue;
    }

    const startOffset = firstLine.start;
    const cappedEnd = adjustCappedEnd(
      content,
      startOffset,
      lastLine.end,
      limits.maxCueExcerptChars,
    );
    if (cappedEnd <= startOffset) {
      continue;
    }
    const excerpt = content.slice(startOffset, cappedEnd);
    if (excerpt.length === 0) {
      continue;
    }

    const cueNumber = spans.length + 1;
    spans.push({
      sourceId,
      startOffset,
      endOffset: cappedEnd,
      quoteHash: computeQuoteHash(excerpt),
      excerpt,
      tags: [
        "subtitle",
        `cue:${cueNumber}`,
        `timestamp:${timing.start}-${timing.end}`,
      ],
    });
  }

  return spans;
}

function resolveSubtitleContent(
  content: string | undefined,
  contentBase64: string | undefined,
): string {
  if (typeof content === "string" && content.length > 0) {
    return content;
  }
  if (typeof contentBase64 === "string" && contentBase64.length > 0) {
    try {
      return Buffer.from(contentBase64, "base64").toString("utf8");
    } catch {
      return "";
    }
  }
  return typeof content === "string" ? content : "";
}

/**
 * Executes subtitle transcript ingestion from structured RPC parameters,
 * preferring plain `content` and falling back to `contentBase64` only when
 * `content` is empty or absent.
 *
 * Time Complexity: O(N), linear in subtitle content length N.
 * Space Complexity: O(C), proportional to emitted cue count C.
 *
 * @param params Ingestor invocation parameters.
 * @returns `{ spans }` containing grounded K-5 cue spans.
 */
export function ingestSubtitleTranscript(
  params: SubtitleIngestorParams,
): SubtitleIngestorResult {
  const content = resolveSubtitleContent(params.content, params.contentBase64);
  return {
    spans: parseSubtitleTranscript(params.sourceId, content),
  };
}

/**
 * Dispatches a plugin worker RPC method to the subtitle transcript ingestor.
 *
 * Time Complexity: O(N), linear in subtitle content length N.
 * Space Complexity: O(C), proportional to emitted cue count C.
 *
 * @param method Requested RPC method name.
 * @param params Raw JSON parameters forwarded by the plugin host.
 * @returns `{ spans }` grounded subtitle cue spans for `ingestor.ingest`.
 * @throws {Error} If the method is unsupported or parameters are malformed.
 */
export function handleSubtitleIngestorRpc(
  method: string,
  params: unknown,
): SubtitleIngestorResult {
  if (method !== "ingestor.ingest") {
    throw new Error(`Unsupported subtitle ingestor method: ${method}`);
  }
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    throw new Error("ingestor.ingest params must be a plain object.");
  }
  const record = params as Record<string, unknown>;
  const sourceId = typeof record.sourceId === "string" ? record.sourceId : "";
  const mediaType =
    typeof record.mediaType === "string" ? record.mediaType : "";
  return ingestSubtitleTranscript({
    sourceId,
    mediaType,
    ...(typeof record.ingestorId === "string"
      ? { ingestorId: record.ingestorId }
      : {}),
    ...(typeof record.content === "string" ? { content: record.content } : {}),
    ...(typeof record.contentBase64 === "string"
      ? { contentBase64: record.contentBase64 }
      : {}),
    ...(typeof record.vaultId === "string" ? { vaultId: record.vaultId } : {}),
    ...(typeof record.sourceRefId === "string"
      ? { sourceRefId: record.sourceRefId }
      : {}),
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
    const result = await Promise.resolve(
      handleSubtitleIngestorRpc(method, record.params),
    );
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
