import { Buffer } from "node:buffer";
import { Worker } from "node:worker_threads";
import { describe, expect, test } from "bun:test";
import {
  CSV_TABLE_LIMITS,
  deriveSafeBasename,
  detectDelimiter,
  escapeMarkdownTableCell,
  handleCsvTableViewerRpc,
  parseDelimitedText,
  renderDelimitedTableViewer,
  type CsvTableViewerRenderResult,
} from "../plugins/official/csv-table-viewer/src/index.ts";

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

describe("CSV Table Viewer Official Plugin", () => {
  test("parses RFC-4180 quoting, escaped quotes, CRLF, BOM, and unterminated quotes", () => {
    expect(parseDelimitedText("")).toEqual([]);
    expect(parseDelimitedText("\uFEFFa,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseDelimitedText('a,"line1\nline2",b')).toEqual([
      ["a", "line1\nline2", "b"],
    ]);
    expect(parseDelimitedText('"say ""hi""",x')).toEqual([['say "hi"', "x"]]);
    expect(parseDelimitedText('a,"unterminated')).toEqual([
      ["a", "unterminated"],
    ]);
    expect(parseDelimitedText("a\tb\n1\t2", "\t")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parseDelimitedText(",,")).toEqual([["", "", ""]]);
  });

  test("detects TSV and CSV delimiters from extension, media type, and content heuristics", () => {
    expect(detectDelimiter(".tsv")).toBe("\t");
    expect(detectDelimiter(".csv")).toBe(",");
    expect(detectDelimiter("", "text/tab-separated-values")).toBe("\t");
    expect(detectDelimiter("", "text/csv")).toBe(",");
    expect(detectDelimiter("", "text/plain", "a\tb\n1\t2")).toBe("\t");
    expect(detectDelimiter("", "text/plain", "a,b\n1,2")).toBe(",");
    expect(detectDelimiter(".tsv", "text/csv", "a,b")).toBe("\t");
  });

  test("escapes Markdown table delimiters, backslashes, newlines, and HTML-sensitive input", () => {
    expect(escapeMarkdownTableCell("a|b")).toBe("a\\|b");
    expect(escapeMarkdownTableCell("c\\d")).toBe("c\\\\d");
    expect(escapeMarkdownTableCell("line1\nline2")).toBe("line1 line2");
    expect(escapeMarkdownTableCell("<script>alert('x')</script>")).toBe(
      "&lt;script&gt;alert('x')&lt;/script&gt;",
    );
    expect(escapeMarkdownTableCell("a & b")).toBe("a &amp; b");
  });

  test("renders a sanitized Markdown table and derives safe basenames", () => {
    expect(deriveSafeBasename("/home/alice/private/data.csv")).toBe("data.csv");
    expect(deriveSafeBasename("C:\\Users\\alice\\secret\\data.csv")).toBe(
      "data.csv",
    );
    expect(deriveSafeBasename("")).toBe("Untitled");

    const result = renderDelimitedTableViewer({
      filePath: "/home/alice/private/report.csv",
      extension: ".csv",
      contentText: 'Name|Note,Value\n"<script>x</script>",1\n"a\\d|b",2\n',
    });
    expect(result.kind).toBe("markdown");
    expect(result.title).toBe("report.csv");
    expect(result.markdown.startsWith("# report.csv\n")).toBe(true);
    expect(result.markdown).not.toContain("/home/alice");
    expect(result.markdown).toContain("Name\\|Note");
    expect(result.markdown).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(result.markdown).not.toContain("<script>");
    expect(result.markdown).toContain("a\\\\d\\|b");
    expect(result.summary).toContain("2 data rows");
    expect(result.summary).toContain("2 columns");
  });

  test("handles TSV, base64 fallback, and empty or missing content gracefully", () => {
    const tsv = renderDelimitedTableViewer({
      filePath: "C:\\Users\\alice\\data.tsv",
      extension: ".tsv",
      contentText: "key\tvalue\n1\t2\n",
    });
    expect(tsv.title).toBe("data.tsv");
    expect(tsv.markdown).not.toContain("Users");
    expect(tsv.markdown).toContain("| key | value |");
    expect(tsv.summary).toContain("2 columns");

    const base64 = Buffer.from("x,y\n3,4\n", "utf8").toString("base64");
    const decoded = renderDelimitedTableViewer({
      filePath: "data.csv",
      extension: ".csv",
      contentBase64: base64,
    });
    expect(decoded.markdown).toContain("| x | y |");
    expect(decoded.markdown).toContain("| 3 | 4 |");

    const missing = renderDelimitedTableViewer({
      filePath: "empty.csv",
      extension: ".csv",
    });
    expect(missing.kind).toBe("markdown");
    expect(missing.markdown).toContain("No table data available.");
    expect(missing.summary).toContain("No table rows found");
  });

  test("enforces row, column, and cell caps with honest truncation summaries", () => {
    const manyRows = Array.from(
      { length: 600 },
      (_, index) => `r${index},v${index}`,
    ).join("\n");
    const rowCapped = renderDelimitedTableViewer({
      filePath: "rows.csv",
      extension: ".csv",
      contentText: manyRows,
    });
    expect(rowCapped.markdown).toContain("r499");
    expect(rowCapped.markdown).not.toContain("r500");
    expect(rowCapped.summary).toContain(
      `truncated to first ${CSV_TABLE_LIMITS.maxRenderedRows} of 600 rows`,
    );

    const wideHeader = Array.from(
      { length: 70 },
      (_, index) => `c${index}`,
    ).join(",");
    const columnCapped = renderDelimitedTableViewer({
      filePath: "wide.csv",
      extension: ".csv",
      contentText: `${wideHeader}\n${wideHeader}`,
    });
    expect(columnCapped.markdown).toContain("c63");
    expect(columnCapped.markdown).not.toContain("c64");
    expect(columnCapped.summary).toContain(
      `truncated to first ${CSV_TABLE_LIMITS.maxColumns} of 70 columns`,
    );

    const longCell = "a".repeat(CSV_TABLE_LIMITS.maxCellChars + 20);
    const cellCapped = renderDelimitedTableViewer({
      filePath: "cells.csv",
      extension: ".csv",
      contentText: `head\n${longCell}`,
    });
    expect(cellCapped.markdown).toContain("…");
    expect(cellCapped.summary).toContain(
      `cells truncated to ${CSV_TABLE_LIMITS.maxCellChars} characters`,
    );
  });

  test("RPC handler returns viewer payload and rejects unknown methods", () => {
    const result = handleCsvTableViewerRpc("viewer.render", {
      viewerId: "csv-table",
      filePath: "notes.csv",
      extension: ".csv",
      contentText: "a,b\n1,2",
    });
    expect(result.kind).toBe("markdown");
    expect(result.title).toBe("notes.csv");
    expect(() =>
      handleCsvTableViewerRpc("viewer.unknown", { filePath: "x.csv" }),
    ).toThrow("Unsupported CSV table viewer method");
    expect(() =>
      handleCsvTableViewerRpc("viewer.render", "not-an-object"),
    ).toThrow("params must be a plain object");
  });

  test("worker entrypoint serves viewer.render and reports unknown-method errors", async () => {
    const worker = new Worker(
      new URL(
        "../plugins/official/csv-table-viewer/src/index.ts",
        import.meta.url,
      ),
    );
    try {
      const okResponse = await sendWorkerRequest(worker, {
        id: "req-ok",
        method: "viewer.render",
        params: {
          viewerId: "csv-table",
          filePath: "data.csv",
          extension: ".csv",
          contentText: "h1,h2\nv1,v2",
        },
      });
      expect(okResponse.id).toBe("req-ok");
      expect(okResponse.error).toBeUndefined();
      const rendered = okResponse.result as CsvTableViewerRenderResult;
      expect(rendered.kind).toBe("markdown");
      expect(rendered.markdown).toContain("| v1 | v2 |");

      const errorResponse = await sendWorkerRequest(worker, {
        id: "req-error",
        method: "viewer.unknown",
        params: {},
      });
      expect(errorResponse.id).toBe("req-error");
      expect(errorResponse.error?.code).toBe("PLUGIN_EXEC_ERROR");
      expect(errorResponse.error?.message).toContain("Unsupported");
    } finally {
      await worker.terminate();
    }
  });
});
