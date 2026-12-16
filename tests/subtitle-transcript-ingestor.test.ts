import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { Worker } from "node:worker_threads";
import { describe, expect, test } from "bun:test";
import {
  SUBTITLE_INGESTOR_LIMITS,
  handleSubtitleIngestorRpc,
  ingestSubtitleTranscript,
  parseSubtitleTranscript,
  type SubtitleIngestorResult,
} from "../plugins/official/subtitle-transcript-ingestor/src/index.ts";

interface WorkerResponse {
  readonly id?: string;
  readonly result?: unknown;
  readonly error?: { readonly code?: string; readonly message?: string };
}

function sendWorkerRequest(
  worker: Worker,
  payload: unknown,
  timeoutMs = 5000,
): Promise<WorkerResponse> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Worker RPC request timed out."));
    }, timeoutMs);
    const onMessage = (message: unknown): void => {
      cleanup();
      resolve(message as WorkerResponse);
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      worker.off("message", onMessage);
      worker.off("error", onError);
    };
    worker.on("message", onMessage);
    worker.on("error", onError);
    worker.postMessage(payload);
  });
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

describe("Subtitle Transcript Ingestor Official Plugin", () => {
  test("parses SRT cues with CRLF offsets, K-5 hashes, and deterministic tags", () => {
    const srt =
      "1\r\n00:00:01,000 --> 00:00:04,000\r\nHello\r\nworld\r\n\r\n" +
      "2\r\n00:00:05,500 --> 00:00:07,250\r\nSecond line\r\n";
    const spans = parseSubtitleTranscript("src-srt", srt);

    expect(spans.length).toBe(2);
    const first = spans[0];
    const second = spans[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first === undefined || second === undefined) {
      return;
    }

    expect(first.sourceId).toBe("src-srt");
    expect(first.excerpt).toBe("Hello\r\nworld");
    expect(srt.slice(first.startOffset, first.endOffset)).toBe(first.excerpt);
    expect(first.startOffset).toBe(srt.indexOf("Hello"));
    expect(first.quoteHash).toBe(sha256(first.excerpt));
    expect(first.tags).toEqual([
      "subtitle",
      "cue:1",
      "timestamp:00:00:01.000-00:00:04.000",
    ]);

    expect(second.excerpt).toBe("Second line");
    expect(srt.slice(second.startOffset, second.endOffset)).toBe(
      second.excerpt,
    );
    expect(second.quoteHash).toBe(sha256(second.excerpt));
    expect(second.tags).toEqual([
      "subtitle",
      "cue:2",
      "timestamp:00:00:05.500-00:00:07.250",
    ]);
  });

  test("parses WebVTT cues while skipping WEBVTT, NOTE, STYLE, and REGION blocks", () => {
    const vtt = [
      "WEBVTT",
      "Kind: captions",
      "Language: en",
      "",
      "NOTE this is a comment",
      "ignored --> line",
      "",
      "STYLE",
      "::cue { color: white; }",
      "",
      "REGION",
      "id:fred",
      "",
      "intro",
      "00:00:01.000 --> 00:00:03.000 align:middle position:10%",
      "Welcome <b>home</b>",
      "Second line",
      "",
      "00:01.000 --> 00:02.500",
      "Short timestamp cue",
    ].join("\n");
    const spans = parseSubtitleTranscript("src-vtt", vtt);

    expect(spans.length).toBe(2);
    const metaSkipped = spans.some(
      (span) =>
        span.excerpt.includes("comment") ||
        span.excerpt.includes("::cue") ||
        span.excerpt.includes("id:fred"),
    );
    expect(metaSkipped).toBe(false);

    const first = spans[0];
    const second = spans[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first === undefined || second === undefined) {
      return;
    }

    expect(first.excerpt).toBe("Welcome <b>home</b>\nSecond line");
    expect(vtt.slice(first.startOffset, first.endOffset)).toBe(first.excerpt);
    expect(first.quoteHash).toBe(sha256(first.excerpt));
    expect(first.tags).toEqual([
      "subtitle",
      "cue:1",
      "timestamp:00:00:01.000-00:00:03.000",
    ]);

    expect(second.excerpt).toBe("Short timestamp cue");
    expect(vtt.slice(second.startOffset, second.endOffset)).toBe(
      second.excerpt,
    );
    expect(second.quoteHash).toBe(sha256(second.excerpt));
    expect(second.tags).toEqual([
      "subtitle",
      "cue:2",
      "timestamp:00:00:01.000-00:00:02.500",
    ]);
  });

  test("handles empty content, base64 fallback, and content precedence", () => {
    expect(parseSubtitleTranscript("src-empty", "")).toEqual([]);
    expect(
      handleSubtitleIngestorRpc("ingestor.ingest", {
        sourceId: "src-empty",
        mediaType: "application/x-subrip",
        content: "",
      }),
    ).toEqual({ spans: [] });

    const srt = "1\n00:00:01,000 --> 00:00:02,000\nFrom base64\n";
    const base64 = Buffer.from(srt, "utf8").toString("base64");
    const fromBase64 = ingestSubtitleTranscript({
      sourceId: "src-b64",
      mediaType: "application/x-subrip",
      content: "",
      contentBase64: base64,
    });
    expect(fromBase64.spans.length).toBe(1);
    expect(fromBase64.spans[0]?.excerpt).toBe("From base64");
    expect(fromBase64.spans[0]?.quoteHash).toBe(sha256("From base64"));

    const plain = "1\n00:00:03,000 --> 00:00:04,000\nFrom text\n";
    const preferred = ingestSubtitleTranscript({
      sourceId: "src-plain",
      mediaType: "application/x-subrip",
      content: plain,
      contentBase64: base64,
    });
    expect(preferred.spans.length).toBe(1);
    expect(preferred.spans[0]?.excerpt).toBe("From text");
    expect(
      plain.slice(
        preferred.spans[0]?.startOffset ?? 0,
        preferred.spans[0]?.endOffset ?? 0,
      ),
    ).toBe("From text");
  });

  test("caps extreme cue counts and cue sizes while preserving K-5 offsets", () => {
    const cueBlocks = Array.from(
      { length: 1005 },
      (_, index) =>
        `${index + 1}\n00:00:01,000 --> 00:00:02,000\nCue ${index + 1}`,
    );
    const huge = cueBlocks.join("\n\n");
    const capped = parseSubtitleTranscript("src-huge", huge);
    expect(capped.length).toBe(SUBTITLE_INGESTOR_LIMITS.maxCues);
    expect(capped[capped.length - 1]?.tags).toContain(
      `cue:${SUBTITLE_INGESTOR_LIMITS.maxCues}`,
    );

    const longText = "x".repeat(
      SUBTITLE_INGESTOR_LIMITS.maxCueExcerptChars + 500,
    );
    const longContent = `1\n00:00:01,000 --> 00:00:02,000\n${longText}`;
    const longSpans = parseSubtitleTranscript("src-long", longContent);
    expect(longSpans.length).toBe(1);
    const longSpan = longSpans[0];
    expect(longSpan).toBeDefined();
    if (longSpan === undefined) {
      return;
    }
    expect(longSpan.excerpt.length).toBe(
      SUBTITLE_INGESTOR_LIMITS.maxCueExcerptChars,
    );
    expect(longContent.slice(longSpan.startOffset, longSpan.endOffset)).toBe(
      longSpan.excerpt,
    );
    expect(longSpan.quoteHash).toBe(sha256(longSpan.excerpt));
  });

  test("RPC handler returns grounded spans and rejects unknown methods", () => {
    const result = handleSubtitleIngestorRpc("ingestor.ingest", {
      ingestorId: "subtitle-transcript",
      sourceId: "src-rpc",
      mediaType: "application/x-subrip",
      content: "1\n00:00:01,000 --> 00:00:02,000\nRPC cue\n",
    });
    expect(result.spans.length).toBe(1);
    expect(result.spans[0]?.excerpt).toBe("RPC cue");
    expect(() => handleSubtitleIngestorRpc("ingestor.unknown", {})).toThrow(
      "Unsupported subtitle ingestor method",
    );
    expect(() => handleSubtitleIngestorRpc("ingestor.ingest", null)).toThrow(
      "params must be a plain object",
    );
  });

  test("worker entrypoint serves ingestor.ingest and reports unknown-method errors", async () => {
    const worker = new Worker(
      new URL(
        "../plugins/official/subtitle-transcript-ingestor/src/index.ts",
        import.meta.url,
      ),
    );
    try {
      const okResponse = await sendWorkerRequest(worker, {
        id: "sub-ok",
        method: "ingestor.ingest",
        params: {
          ingestorId: "subtitle-transcript",
          sourceId: "src-worker",
          mediaType: "text/vtt",
          content: "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nWorker cue\n",
        },
      });
      expect(okResponse.id).toBe("sub-ok");
      expect(okResponse.error).toBeUndefined();
      const result = okResponse.result as SubtitleIngestorResult;
      expect(result.spans.length).toBe(1);
      expect(result.spans[0]?.excerpt).toBe("Worker cue");
      expect(result.spans[0]?.quoteHash).toBe(sha256("Worker cue"));

      const errorResponse = await sendWorkerRequest(worker, {
        id: "sub-error",
        method: "ingestor.unknown",
        params: {},
      });
      expect(errorResponse.id).toBe("sub-error");
      expect(errorResponse.error?.code).toBe("PLUGIN_EXEC_ERROR");
      expect(errorResponse.error?.message).toContain("Unsupported");
    } finally {
      await worker.terminate();
    }
  });
});
