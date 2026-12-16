import { Buffer } from "node:buffer";
import { parentPort, type MessagePort } from "node:worker_threads";

/** Supported delimiter characters for CSV and TSV table files. */
export type CsvDelimiter = "," | "\t";

/** Hard rendering caps applied to delimited table previews. */
export interface CsvTableLimits {
  /** Maximum parsed rows included in the rendered Markdown table (including header). */
  readonly maxRenderedRows: number;
  /** Maximum rendered columns per row. */
  readonly maxColumns: number;
  /** Maximum characters retained per rendered cell before ellipsis truncation. */
  readonly maxCellChars: number;
  /** Maximum input characters parsed from a single file preview. */
  readonly maxInputChars: number;
}

/** Deterministic safety limits guarding the viewer against pathological files. */
export const CSV_TABLE_LIMITS: CsvTableLimits = Object.freeze({
  maxRenderedRows: 500,
  maxColumns: 64,
  maxCellChars: 512,
  maxInputChars: 2_000_000,
});

/** Input parameters forwarded to the `viewer.render` RPC method. */
export interface CsvTableViewerRenderParams {
  /** Optional contributed file-viewer identifier (`"csv-table"`). */
  readonly viewerId?: string;
  /** Vault-relative or canonical path of the viewed file. */
  readonly filePath: string;
  /** Dot-prefixed normalized file extension (`.csv` or `.tsv`). */
  readonly extension: string;
  /** UTF-8 text content when the file is text-decodable. */
  readonly contentText?: string;
  /** Base64-encoded raw bytes used as a fallback when `contentText` is absent. */
  readonly contentBase64?: string;
  /** Optional detected MIME media type. */
  readonly mimeType?: string;
  /** Active Vault identifier. */
  readonly vaultId?: string;
  /** Vault `SourceRef` identifier owning the file. */
  readonly sourceRefId?: string;
}

/** Sanitized Markdown table viewer payload returned by `viewer.render`. */
export interface CsvTableViewerRenderResult {
  /** Payload discriminator always set to `"markdown"`. */
  readonly kind: "markdown";
  /** Safe basename-derived document title. */
  readonly title: string;
  /** Sanitized Markdown table document containing no raw HTML or scripts. */
  readonly markdown: string;
  /** Honest summary of rendered rows, columns, and any truncation applied. */
  readonly summary: string;
}

/**
 * Detects the delimiter for a delimited text file using the extension and
 * media type first, then an unquoted delimiter count heuristic on the content.
 *
 * Time Complexity: O(min(N, 8192)) over the sampled input prefix.
 * Space Complexity: O(1).
 *
 * @param extension Normalized or raw file extension (for example `.tsv`).
 * @param mediaType Optional detected MIME media type.
 * @param content Optional file text used for heuristic detection.
 * @returns `"\t"` for tab-separated data, otherwise `","`.
 */
export function detectDelimiter(
  extension: string,
  mediaType?: string,
  content?: string,
): CsvDelimiter {
  const normalizedExtension = extension.trim().toLowerCase();
  if (normalizedExtension === ".tsv" || normalizedExtension === "tsv") {
    return "\t";
  }
  if (normalizedExtension === ".csv" || normalizedExtension === "csv") {
    return ",";
  }

  const normalizedMediaType = (mediaType ?? "").trim().toLowerCase();
  if (
    normalizedMediaType.includes("tab-separated-values") ||
    normalizedMediaType === "text/tsv"
  ) {
    return "\t";
  }
  if (
    normalizedMediaType === "text/csv" ||
    normalizedMediaType === "application/csv"
  ) {
    return ",";
  }

  const sample = (content ?? "").slice(0, 8192);
  let tabs = 0;
  let commas = 0;
  let inQuotes = false;
  for (let i = 0; i < sample.length; i += 1) {
    const ch = sample[i];
    if (ch === '"') {
      if (inQuotes && sample[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (inQuotes) {
      continue;
    }
    if (ch === "\t") {
      tabs += 1;
    } else if (ch === ",") {
      commas += 1;
    }
  }
  return tabs > commas ? "\t" : ",";
}

/**
 * Parses RFC-4180-style delimited text with support for quoted delimiters,
 * quoted newlines, `""` escaped quotes, CRLF/LF/CR line endings, UTF-8 BOM
 * tolerance, and graceful recovery from unterminated quotes.
 *
 * Time Complexity: O(N), single pass over input characters.
 * Space Complexity: O(R * C), proportional to parsed rows and columns.
 *
 * @param content Raw delimited text.
 * @param delimiter Field delimiter (`","` or `"\t"`).
 * @returns Parsed rows of raw cell strings; empty content yields `[]`.
 */
export function parseDelimitedText(
  content: string,
  delimiter: CsvDelimiter = ",",
): string[][] {
  if (content.length === 0) {
    return [];
  }
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let recordTouched = false;
  let index = 0;

  while (index < text.length) {
    const ch = text[index] ?? "";
    if (inQuotes) {
      if (ch === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += ch;
      index += 1;
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      recordTouched = true;
      index += 1;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = "";
      recordTouched = true;
      index += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
      recordTouched = false;
      index += 1;
      continue;
    }
    field += ch;
    recordTouched = true;
    index += 1;
  }

  if (recordTouched || row.length > 0 || field.length > 0 || inQuotes) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

/**
 * Escapes a single CSV/TSV cell for a Markdown table, collapsing line breaks
 * and HTML/script delimiters while escaping pipes, backslashes, and Markdown
 * formatting metacharacters.
 *
 * Time Complexity: O(L), where L is the cell length.
 * Space Complexity: O(L).
 *
 * @param value Raw cell value.
 * @returns Sanitized single-line Markdown table cell text.
 */
export function escapeMarkdownTableCell(value: string): string {
  const singleLine = normalizeCellWhitespace(value);
  return singleLine
    .replaceAll("\\", "\\\\")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("|", "\\|")
    .replaceAll("`", "\\`")
    .replaceAll("*", "\\*")
    .replaceAll("_", "\\_")
    .replaceAll("[", "\\[")
    .replaceAll("]", "\\]");
}

/**
 * Derives a safe display title from a POSIX or Windows path basename without
 * leaking directory segments or control characters.
 *
 * Time Complexity: O(L), where L is the path length.
 * Space Complexity: O(L).
 *
 * @param filePath Raw POSIX or Windows file path.
 * @returns Safe basename fallback title (`"Untitled"` when no name exists).
 */
export function deriveSafeBasename(filePath: string): string {
  const slashNormalized = filePath.replaceAll("\\", "/");
  const lastSegment = slashNormalized.split("/").pop() ?? "";
  const sanitized = replaceControlCharacters(lastSegment, " ").trim();
  if (sanitized.length === 0) {
    return "Untitled";
  }
  return sanitized.slice(0, 200);
}

function replaceControlCharacters(value: string, replacement: string): string {
  let output = "";
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      output += replacement;
    } else {
      output += value[index] ?? "";
    }
  }
  return output;
}

function truncateCellText(
  value: string,
  maxChars: number,
): { readonly text: string; readonly truncated: boolean } {
  if (value.length <= maxChars) {
    return { text: value, truncated: false };
  }
  let end = Math.max(1, maxChars - 1);
  const lastCodeUnit = value.charCodeAt(end - 1);
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff && end > 1) {
    end -= 1;
  }
  return { text: `${value.slice(0, end)}…`, truncated: true };
}

function normalizeCellWhitespace(value: string): string {
  let output = "";
  for (let index = 0; index < value.length; index += 1) {
    const ch = value[index] ?? "";
    const code = value.charCodeAt(index);
    if (ch === "\r") {
      if (value[index + 1] === "\n") {
        index += 1;
      }
      output += " ";
      continue;
    }
    if (ch === "\n" || ch === "\t") {
      output += " ";
      continue;
    }
    if (code <= 0x08 || code === 0x0b || code === 0x0c) {
      continue;
    }
    if ((code >= 0x0e && code <= 0x1f) || code === 0x7f) {
      continue;
    }
    output += ch;
  }
  return output;
}

function resolveViewerContent(params: CsvTableViewerRenderParams): string {
  if (typeof params.contentText === "string" && params.contentText.length > 0) {
    return params.contentText;
  }
  if (
    typeof params.contentBase64 === "string" &&
    params.contentBase64.trim().length > 0
  ) {
    try {
      return Buffer.from(params.contentBase64, "base64").toString("utf8");
    } catch {
      return "";
    }
  }
  return typeof params.contentText === "string" ? params.contentText : "";
}

/**
 * Renders a CSV or TSV document as a sanitized Markdown table payload with
 * deterministic row, column, cell, and input-size caps and honest truncation
 * reporting.
 *
 * Time Complexity: O(N + R * C), where N is input length and R/C are capped
 * rendered rows and columns.
 * Space Complexity: O(R * C) after input slicing.
 *
 * @param params Viewer render parameters including file metadata and content.
 * @returns Sanitized Markdown viewer result (`kind: "markdown"`).
 */
export function renderDelimitedTableViewer(
  params: CsvTableViewerRenderParams,
): CsvTableViewerRenderResult {
  const limits = CSV_TABLE_LIMITS;
  const title = deriveSafeBasename(params.filePath);
  const escapedTitle = escapeMarkdownTableCell(title);
  const rawContent = resolveViewerContent(params);
  const delimiter = detectDelimiter(
    params.extension,
    params.mimeType,
    rawContent,
  );
  const inputTruncated = rawContent.length > limits.maxInputChars;
  const content = inputTruncated
    ? rawContent.slice(0, limits.maxInputChars)
    : rawContent;
  const allRows = parseDelimitedText(content, delimiter);

  if (allRows.length === 0) {
    return {
      kind: "markdown",
      title,
      markdown: `# ${escapedTitle}\n\nNo table data available.\n`,
      summary: inputTruncated
        ? `No table rows found; input truncated to ${limits.maxInputChars} characters.`
        : "No table rows found.",
    };
  }

  const totalRowCount = allRows.length;
  const rowsTruncated = totalRowCount > limits.maxRenderedRows;
  const renderedRows = allRows.slice(0, limits.maxRenderedRows);

  let rawColumnCount = 1;
  for (const row of renderedRows) {
    if (row.length > rawColumnCount) {
      rawColumnCount = row.length;
    }
  }
  const columnsTruncated = rawColumnCount > limits.maxColumns;
  const columnCount = Math.min(rawColumnCount, limits.maxColumns);

  let anyCellTruncated = false;
  const formatCell = (rawValue: string | undefined): string => {
    const normalized = normalizeCellWhitespace(rawValue ?? "");
    const truncated = truncateCellText(normalized, limits.maxCellChars);
    if (truncated.truncated) {
      anyCellTruncated = true;
    }
    return escapeMarkdownTableCell(truncated.text);
  };

  const headerRow = renderedRows[0] ?? [];
  const headerCells: string[] = [];
  for (let column = 0; column < columnCount; column += 1) {
    const rawHeader = headerRow[column];
    headerCells.push(
      rawHeader === undefined
        ? escapeMarkdownTableCell(`Column ${column + 1}`)
        : formatCell(rawHeader),
    );
  }

  const markdownLines: string[] = [
    `# ${escapedTitle}`,
    "",
    `| ${headerCells.join(" | ")} |`,
    `| ${headerCells.map(() => "---").join(" | ")} |`,
  ];

  for (let rowIndex = 1; rowIndex < renderedRows.length; rowIndex += 1) {
    const row = renderedRows[rowIndex] ?? [];
    const cells: string[] = [];
    for (let column = 0; column < columnCount; column += 1) {
      cells.push(formatCell(row[column]));
    }
    markdownLines.push(`| ${cells.join(" | ")} |`);
  }

  const dataRowCount = Math.max(0, renderedRows.length - 1);
  const summaryParts: string[] = [
    `Rendered ${dataRowCount} data row${dataRowCount === 1 ? "" : "s"} across ${columnCount} column${columnCount === 1 ? "" : "s"}`,
  ];
  if (rowsTruncated) {
    summaryParts.push(
      `truncated to first ${limits.maxRenderedRows} of ${totalRowCount} rows`,
    );
  }
  if (columnsTruncated) {
    summaryParts.push(
      `truncated to first ${limits.maxColumns} of ${rawColumnCount} columns`,
    );
  }
  if (anyCellTruncated) {
    summaryParts.push(`cells truncated to ${limits.maxCellChars} characters`);
  }
  if (inputTruncated) {
    summaryParts.push(`input truncated to ${limits.maxInputChars} characters`);
  }

  return {
    kind: "markdown",
    title,
    markdown: `${markdownLines.join("\n")}\n`,
    summary: `${summaryParts.join("; ")}.`,
  };
}

/**
 * Dispatches a plugin worker RPC method to the CSV table viewer renderer.
 *
 * Time Complexity: O(N) aligned with `renderDelimitedTableViewer`.
 * Space Complexity: O(N) aligned with `renderDelimitedTableViewer`.
 *
 * @param method Requested RPC method name.
 * @param params Raw JSON parameters forwarded by the plugin host.
 * @returns Sanitized Markdown table payload for `viewer.render`.
 * @throws {Error} If the method is unsupported or parameters are malformed.
 */
export function handleCsvTableViewerRpc(
  method: string,
  params: unknown,
): CsvTableViewerRenderResult {
  if (method !== "viewer.render") {
    throw new Error(`Unsupported CSV table viewer method: ${method}`);
  }
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    throw new Error("viewer.render params must be a plain object.");
  }
  const record = params as Record<string, unknown>;
  const filePath =
    typeof record.filePath === "string" ? record.filePath : "Untitled";
  const extension =
    typeof record.extension === "string" ? record.extension : "";
  return renderDelimitedTableViewer({
    filePath,
    extension,
    ...(typeof record.viewerId === "string"
      ? { viewerId: record.viewerId }
      : {}),
    ...(typeof record.contentText === "string"
      ? { contentText: record.contentText }
      : {}),
    ...(typeof record.contentBase64 === "string"
      ? { contentBase64: record.contentBase64 }
      : {}),
    ...(typeof record.mimeType === "string"
      ? { mimeType: record.mimeType }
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
      handleCsvTableViewerRpc(method, record.params),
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
