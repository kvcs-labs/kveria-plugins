import { createHash } from "node:crypto";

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
