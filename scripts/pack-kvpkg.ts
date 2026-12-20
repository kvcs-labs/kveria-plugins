import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import * as zlib from "node:zlib";
import type { RegistryCatalog } from "./verify-registry.ts";

/** Input descriptor for encoding a regular file into a POSIX USTAR tar archive. */
export interface TarEntryInput {
  /** Relative POSIX path of the entry inside the archive. */
  readonly path: string;
  /** Raw uncompressed entry payload bytes. */
  readonly data: Uint8Array;
  /** Optional POSIX file permissions mode (`0o755` or `0o644`). */
  readonly mode?: number;
}

/** Validated plugin manifest fields embedded inside `manifest.json`. */
export interface KvpkgManifestData {
  /** Reverse-DNS plugin identifier. */
  readonly id: string;
  /** Human-readable plugin display name. */
  readonly name: string;
  /** Semantic version string. */
  readonly version: string;
  /** Functional plugin category. */
  readonly kind: "provider" | "ingestor" | "retriever" | "workbench-panel";
  /** Execution runtime isolation mode. */
  readonly runtime?: "js-utility" | "wasm" | "sidecar" | "remote";
  /** Supported OS/architecture targets. */
  readonly platforms?: readonly string[];
  /** Relative POSIX entry point inside the plugin archive. */
  readonly entryPoint: string;
  /** Minimum compatible Kveria core version. */
  readonly minKveriaVersion: string;
  /** SPDX license expression or `"PROPRIETARY"`. */
  readonly license: string;
  /** Declared capability identifiers required by the plugin. */
  readonly capabilities: readonly string[];
  /** Outbound host allowlist rules (required, may be empty). */
  readonly networkAllow: readonly string[];
  /** Optional structured extension contributions declared by the plugin. */
  readonly contributes?: Readonly<Record<string, unknown>>;
  /** Optional backwards-compatible alias of `contributes`. */
  readonly extensions?: Readonly<Record<string, unknown>>;
}

/** Deterministic `.kvpkg` packing result compatible with `@kveria/core`. */
export interface PackKvpkgResult {
  /** Deterministic gzip-compressed `.kvpkg` bundle bytes. */
  readonly bundleBytes: Uint8Array;
  /** Lowercase SHA-256 hex digest of `bundleBytes`. */
  readonly bundleSha256: string;
  /** Lowercase SHA-256 hex digest of `manifest.json`. */
  readonly manifestSha256: string;
  /** Validated manifest parsed from `manifest.json`. */
  readonly manifest: KvpkgManifestData;
  /** Total regular file entries packed (including `manifest.json` and `CHECKSUMS.sha256`). */
  readonly entryCount: number;
  /** Ordered relative POSIX entry paths written into the tar stream. */
  readonly entryPaths: readonly string[];
}

/** Packing summary produced for a single active registry plugin entry. */
export interface PackedBundleRecord {
  /** Reverse-DNS plugin identifier. */
  readonly id: string;
  /** Semantic plugin version. */
  readonly version: string;
  /** Bundle path relative to `bundles/` (`<id>/<version>/<id>-<version>.kvpkg`). */
  readonly relativePath: string;
  /** Lowercase SHA-256 hex digest of `manifest.json`. */
  readonly manifestSha256: string;
  /** Lowercase SHA-256 hex digest of the deterministic `.kvpkg` archive. */
  readonly bundleSha256: string;
  /** Packed `.kvpkg` byte buffer size. */
  readonly byteLength: number;
  /** Ordered archive entries inside the `.kvpkg` tar stream. */
  readonly entryPaths: readonly string[];
  /** Effective merged contribution descriptors declared by the manifest. */
  readonly contributions: Readonly<Record<string, readonly unknown[]>>;
}

/** Aggregate result emitted by `packActiveRegistryBundles`. */
export interface PackRegistryResult {
  /** Packed bundle records ordered by `relativePath`. */
  readonly bundles: readonly PackedBundleRecord[];
  /** Deterministic `CHECKSUMS.sha256` payload covering all packed bundles. */
  readonly checksumsText: string;
}

/** Options controlling deterministic Cloudflare R2 catalog staging. */
export interface StageR2Options {
  /** Optional output directory override (defaults to `<repoRoot>/dist/r2`). */
  readonly outputDir?: string;
  /** Optional directory containing packed `.kvpkg` bundles (defaults to `<repoRoot>/dist/bundles`). */
  readonly bundlesDir?: string;
  /** Optional in-memory catalog override for testing advertised URL validation. */
  readonly catalog?: RegistryCatalog;
  /** Optional raw `revoked.json` text override. */
  readonly revokedJson?: string;
  /** Optional raw `CHECKSUMS.sha256` text override. */
  readonly checksumsText?: string;
}

/** Metadata describing one emitted file inside the staged R2 tree. */
export interface StagedR2File {
  /** POSIX path relative to the staged R2 root. */
  readonly relativePath: string;
  /** Lowercase SHA-256 hex digest of the emitted file bytes. */
  readonly sha256: string;
  /** Emitted byte length. */
  readonly byteLength: number;
}

/** Result emitted by `stageR2Distribution`. */
export interface StageR2Result {
  /** Absolute path of the staged R2 distribution root. */
  readonly outputDir: string;
  /** Sorted emitted files inside the staged R2 tree (including checksum sidecars). */
  readonly stagedFiles: readonly StagedR2File[];
  /** SHA-256 digest of staged `catalog.v1.json`. */
  readonly catalogSha256: string;
  /** SHA-256 digest of staged `revoked.json`. */
  readonly revokedSha256: string;
}

const TAR_BLOCK_SIZE = 512;
const MAX_USTAR_NAME_BYTES = 100;
const MAX_USTAR_PREFIX_BYTES = 155;
const MANIFEST_PATH = "manifest.json";
const CHECKSUMS_PATH = "CHECKSUMS.sha256";

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-]{0,38}\.[a-z0-9][a-z0-9-]{0,62}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(-[a-z0-9.-]+)?$/;
const LICENSE_CHAR_RE = /^[A-Za-z0-9.\-+() ]+$/;
const SPDX_ID_RE = /^[A-Za-z0-9][A-Za-z0-9.-]*\+?$/;
const SPDX_OPERATORS = new Set(["AND", "OR", "WITH"]);
const CONTRIBUTION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const FILE_EXTENSION_RE = /^\.[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/;
const WINDOWS_DRIVE_PREFIX_RE = /^[a-zA-Z]:/;
const BUNDLE_CHECKSUM_LINE_RE = /^([a-f0-9]{64}) {2}(.+)$/;

const VALID_KINDS = new Set([
  "provider",
  "ingestor",
  "retriever",
  "workbench-panel",
]);
const VALID_RUNTIMES = new Set(["js-utility", "wasm", "sidecar", "remote"]);
const VALID_PLATFORMS = new Set([
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
  "win32-arm64",
]);
const VALID_CAPABILITIES = new Set([
  "vault:read",
  "vault:write",
  "llm:complete",
  "llm:embed",
  "network:outbound",
  "pty:spawn",
  "ui:panel",
  "process:spawn",
]);
const VALID_PANEL_KINDS = new Set([
  "file-viewer",
  "custom-panel",
  "canvas-projection",
]);
const CANVAS_NODE_TYPE_RE = /^[A-Za-z][A-Za-z0-9._:-]{0,63}$/;
const CANVAS_NODE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const CANVAS_ICON_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,31}$/;
const CANVAS_COLOR_RE =
  /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|token:[a-z0-9_.-]+|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i;
const RESERVED_CANVAS_NODE_TYPES = new Set([
  "note",
  "vault-note",
  "file",
  "image",
  "visual-reference",
  "evidence",
  "group",
  "generator",
  "control",
]);
const CANVAS_CONFIG_FIELD_TYPES = new Set([
  "text",
  "textarea",
  "markdown",
  "number",
  "integer",
  "boolean",
  "select",
  "color",
]);
const CANVAS_DECLARATIVE_VIEWS = new Set([
  "form",
  "table",
  "markdown",
  "image",
  "key-value",
  "controls",
]);
const CANVAS_EXPORT_FORMATS = new Set([
  "markdown",
  "mermaid",
  "svg",
  "png",
  "html",
  "pdf",
  "json",
  "video",
]);
const CANVAS_EXPORT_KINDS = new Set([
  "semantic",
  "static-frame",
  "snapshot",
  "stream",
]);
const CANVAS_NODE_ALLOWED_KEYS = new Set([
  "type",
  "typeVersion",
  "label",
  "labelI18n",
  "description",
  "descriptionI18n",
  "category",
  "icon",
  "inputs",
  "outputs",
  "configSchema",
  "defaultData",
  "renderer",
  "exportCapabilities",
  "agentDescription",
  "agentReadableFields",
  "agentWritableFields",
  "migrations",
  "styleDefaults",
  "layoutHints",
  "status",
]);
const VALID_PROVIDER_DEPLOY_KINDS = new Set(["local", "intranet", "cloud"]);
const VALID_TOOL_OPERATION_KINDS = new Set([
  "vault_read",
  "vault_write",
  "prompt_proposal",
  "process_spawn",
  "external_network",
]);
const ALLOWED_MANIFEST_KEYS = new Set([
  "id",
  "name",
  "version",
  "kind",
  "runtime",
  "platforms",
  "entryPoint",
  "minKveriaVersion",
  "license",
  "capabilities",
  "networkAllow",
  "contributes",
  "extensions",
]);
const ALLOWED_CONTRIBUTES_KEYS = new Set([
  "llmProviders",
  "fileViewers",
  "ingestors",
  "tools",
  "canvasNodes",
]);
const FORBIDDEN_OBJECT_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);
const CANONICAL_PLUGIN_ORIGIN = "https://plugins.kveria.com";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function compareLexical(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function normalizePosixMode(mode: number | undefined): number {
  return mode !== undefined && (mode & 0o111) !== 0 ? 0o755 : 0o644;
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

/**
 * Validates and normalizes a tar archive entry path against traversal,
 * absolute paths, backslashes, drive prefixes, and NUL injection.
 *
 * Time Complexity: O(L), where L is `rawPath.length`.
 * Space Complexity: O(L).
 *
 * @param rawPath Raw entry path read from input or manifest.
 * @returns Normalized relative POSIX path with no leading `./`.
 * @throws {Error} If the path violates tar entry safety invariants.
 */
export function validateTarEntryPath(rawPath: string): string {
  if (rawPath.includes("\0")) {
    throw new Error("Tar entry path contains a NUL byte.");
  }
  if (rawPath.includes("\\")) {
    throw new Error(`Tar entry path contains backslash: ${rawPath}`);
  }
  if (rawPath.startsWith("/")) {
    throw new Error(
      `Tar entry path must be relative, not absolute: ${rawPath}`,
    );
  }
  if (WINDOWS_DRIVE_PREFIX_RE.test(rawPath)) {
    throw new Error(
      `Tar entry path must not contain a drive prefix: ${rawPath}`,
    );
  }

  const normalized = rawPath.startsWith("./") ? rawPath.slice(2) : rawPath;
  if (normalized.length === 0) {
    throw new Error("Tar entry path must not be empty.");
  }
  if (normalized.endsWith("/")) {
    throw new Error(
      `Tar regular file entry path must not end with '/': ${rawPath}`,
    );
  }
  if (WINDOWS_DRIVE_PREFIX_RE.test(normalized)) {
    throw new Error(
      `Tar entry path must not contain a drive prefix: ${rawPath}`,
    );
  }

  const segments = normalized.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new Error(
        `Tar entry path contains forbidden segment "${segment}": ${rawPath}`,
      );
    }
  }

  return normalized;
}

function writeAsciiField(
  header: Uint8Array,
  offset: number,
  length: number,
  value: string,
): void {
  const bytes = TEXT_ENCODER.encode(value);
  if (bytes.length > length) {
    throw new Error(
      `Tar header field overflow at offset ${offset}: ${bytes.length} > ${length}`,
    );
  }
  header.set(bytes, offset);
}

function writeOctalField(
  header: Uint8Array,
  offset: number,
  length: number,
  value: number,
): void {
  const digitsWidth = length - 1;
  const octal = value.toString(8);
  if (octal.length > digitsWidth) {
    throw new Error(
      `Numeric value ${value} exceeds ${digitsWidth} octal digits`,
    );
  }
  const padded = octal.padStart(digitsWidth, "0");
  writeAsciiField(header, offset, digitsWidth, padded);
  header[offset + digitsWidth] = 0;
}

function splitUstarPath(normalizedPath: string): {
  readonly nameBytes: Uint8Array;
  readonly prefixBytes: Uint8Array;
} {
  const fullBytes = TEXT_ENCODER.encode(normalizedPath);
  if (fullBytes.length <= MAX_USTAR_NAME_BYTES) {
    return {
      nameBytes: fullBytes,
      prefixBytes: new Uint8Array(0),
    };
  }

  let slashIndex = normalizedPath.lastIndexOf("/");
  while (slashIndex > 0) {
    const prefixCandidate = normalizedPath.slice(0, slashIndex);
    const nameCandidate = normalizedPath.slice(slashIndex + 1);
    const prefixBytes = TEXT_ENCODER.encode(prefixCandidate);
    const nameBytes = TEXT_ENCODER.encode(nameCandidate);
    if (
      prefixBytes.length <= MAX_USTAR_PREFIX_BYTES &&
      nameBytes.length <= MAX_USTAR_NAME_BYTES
    ) {
      return { nameBytes, prefixBytes };
    }
    slashIndex = normalizedPath.lastIndexOf("/", slashIndex - 1);
  }

  throw new Error(
    `Entry path cannot fit USTAR prefix/name limits: ${normalizedPath}`,
  );
}

function buildUstarHeader(entry: TarEntryInput): Uint8Array {
  const normalizedPath = validateTarEntryPath(entry.path);
  const { nameBytes, prefixBytes } = splitUstarPath(normalizedPath);
  const mode = (entry.mode ?? 0o644) & 0o777;
  const size = entry.data.length;

  const header = new Uint8Array(TAR_BLOCK_SIZE);
  header.set(nameBytes, 0);
  writeOctalField(header, 100, 8, mode);
  writeOctalField(header, 108, 8, 0);
  writeOctalField(header, 116, 8, 0);
  writeOctalField(header, 124, 12, size);
  writeOctalField(header, 136, 12, 0);

  // Fill checksum field with ASCII spaces prior to computing unsigned byte sum.
  header.fill(0x20, 148, 156);

  // Typeflag '0' (regular file).
  header[156] = 0x30;

  // USTAR magic ("ustar\0") and version ("00").
  writeAsciiField(header, 257, 6, "ustar\0");
  writeAsciiField(header, 263, 2, "00");

  writeOctalField(header, 329, 8, 0);
  writeOctalField(header, 337, 8, 0);
  if (prefixBytes.length > 0) {
    header.set(prefixBytes, 345);
  }

  let checksum = 0;
  for (let i = 0; i < TAR_BLOCK_SIZE; i += 1) {
    checksum += header[i] ?? 0;
  }

  const checksumOctal = checksum.toString(8).padStart(6, "0");
  writeAsciiField(header, 148, 6, checksumOctal);
  header[154] = 0;
  header[155] = 0x20;

  return header;
}

/**
 * Encodes ordered regular file entries into a deterministic POSIX USTAR tar
 * buffer with zeroed `uid`, `gid`, and `mtime` fields and two 512-byte EOF blocks.
 *
 * Time Complexity: O(N + B), where N is entries and B is total payload bytes.
 * Space Complexity: O(N + B).
 *
 * @param entries Ordered regular file entries to serialize.
 * @returns Complete POSIX USTAR tar byte buffer.
 * @throws {Error} If any entry path fails validation or exceeds USTAR field limits.
 */
export function encodePosixTar(entries: readonly TarEntryInput[]): Uint8Array {
  let totalBytes = TAR_BLOCK_SIZE * 2;
  const prepared: {
    readonly header: Uint8Array;
    readonly data: Uint8Array;
    readonly paddedSize: number;
  }[] = [];

  for (const entry of entries) {
    const header = buildUstarHeader(entry);
    const paddedSize =
      Math.ceil(entry.data.length / TAR_BLOCK_SIZE) * TAR_BLOCK_SIZE;
    totalBytes += TAR_BLOCK_SIZE + paddedSize;
    prepared.push({ header, data: entry.data, paddedSize });
  }

  const output = new Uint8Array(totalBytes);
  let offset = 0;
  for (const item of prepared) {
    output.set(item.header, offset);
    offset += TAR_BLOCK_SIZE;
    if (item.data.length > 0) {
      output.set(item.data, offset);
    }
    offset += item.paddedSize;
  }

  return output;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasForbiddenObjectKeys(value: unknown, depth = 0): boolean {
  if (depth > 12) {
    return true;
  }
  if (value === null || typeof value !== "object") {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenObjectKeys(item, depth + 1));
  }
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenObjectKeys(child, depth + 1)) {
      return true;
    }
  }
  return false;
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidSpdxLicense(license: string): boolean {
  if (!LICENSE_CHAR_RE.test(license)) {
    return false;
  }
  const trimmed = license.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (trimmed === "PROPRIETARY") {
    return true;
  }
  if (/\(\s*\)/.test(trimmed)) {
    return false;
  }
  const tokens = trimmed
    .replaceAll("(", " ( ")
    .replaceAll(")", " ) ")
    .trim()
    .split(/\s+/);
  let parenDepth = 0;
  let expectOperand = true;
  for (const token of tokens) {
    if (expectOperand) {
      if (token === "(") {
        parenDepth += 1;
        continue;
      }
      if (
        token === ")" ||
        SPDX_OPERATORS.has(token) ||
        !SPDX_ID_RE.test(token)
      ) {
        return false;
      }
      expectOperand = false;
      continue;
    }
    if (token === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) {
        return false;
      }
      continue;
    }
    if (SPDX_OPERATORS.has(token)) {
      expectOperand = true;
      continue;
    }
    return false;
  }
  return parenDepth === 0 && !expectOperand;
}

/**
 * Validates a single outbound `networkAllow` host rule (bare public hostname
 * with optional port; rejects URLs, wildcards, whitespace, private, and
 * loopback literals).
 *
 * Time Complexity: O(L), where L is `hostRule.length`.
 * Space Complexity: O(L).
 *
 * @param hostRule Candidate host-rule string from a manifest or catalog.
 * @returns `true` when the rule is safe and canonical.
 */
export function isSafeOutboundHost(hostRule: string): boolean {
  if (
    hostRule.length === 0 ||
    hostRule.includes("://") ||
    hostRule.includes("*") ||
    /\s/.test(hostRule)
  ) {
    return false;
  }
  const colonParts = hostRule.split(":");
  if (colonParts.length > 2) {
    return false;
  }
  const hostPart = colonParts[0] ?? "";
  const portStr = colonParts[1];
  if (portStr !== undefined) {
    if (!/^\d{1,5}$/.test(portStr)) {
      return false;
    }
    const port = Number.parseInt(portStr, 10);
    if (port < 1 || port > 65_535) {
      return false;
    }
  }
  const lowerHost = hostPart.toLowerCase();
  if (
    lowerHost === "localhost" ||
    /^127\./.test(lowerHost) ||
    /^10\./.test(lowerHost) ||
    /^192\.168\./.test(lowerHost) ||
    /^169\.254\./.test(lowerHost) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(lowerHost) ||
    lowerHost === "0.0.0.0" ||
    lowerHost === "::1"
  ) {
    return false;
  }
  return /^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/.test(
    hostPart,
  );
}

function validateContributesField(
  raw: unknown,
  fieldName: "contributes" | "extensions",
  declaredCapabilities: ReadonlySet<string>,
  seenContributionIds: Readonly<Record<string, Set<string>>>,
  errors: string[],
): void {
  if (raw === undefined) {
    return;
  }
  if (!isPlainRecord(raw)) {
    errors.push(`${fieldName} must be a plain object when present.`);
    return;
  }
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_CONTRIBUTES_KEYS.has(key)) {
      errors.push(`${fieldName} contains unknown property: ${key}`);
    }
  }

  const validateExtensionList = (
    value: unknown,
    label: string,
    requireNonEmpty: boolean,
  ): readonly string[] => {
    if (!Array.isArray(value)) {
      errors.push(`${label} must be an array of file extensions.`);
      return [];
    }
    if (requireNonEmpty && value.length === 0) {
      errors.push(`${label} must declare at least one file extension.`);
    }
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const rawExt of value) {
      if (typeof rawExt !== "string" || !FILE_EXTENSION_RE.test(rawExt)) {
        errors.push(
          `${label} contains invalid file extension: ${String(rawExt)}`,
        );
        continue;
      }
      const lower = rawExt.toLowerCase();
      if (seen.has(lower)) {
        errors.push(`${label} contains duplicate extension: ${lower}`);
        continue;
      }
      seen.add(lower);
      valid.push(rawExt);
    }
    return valid;
  };

  const validateMediaTypes = (
    value: unknown,
    label: string,
  ): readonly string[] => {
    if (!Array.isArray(value)) {
      errors.push(`${label} must be an array of media type strings.`);
      return [];
    }
    const valid: string[] = [];
    for (const mediaType of value) {
      if (!isNonBlankString(mediaType)) {
        errors.push(`${label} entries must be non-empty strings.`);
        continue;
      }
      valid.push(mediaType);
    }
    return valid;
  };

  const validateIndexedObject = (
    item: unknown,
    label: string,
    allowedKeys: ReadonlySet<string>,
  ): Record<string, unknown> | undefined => {
    if (!isPlainRecord(item)) {
      errors.push(`${label} entries must be plain objects.`);
      return undefined;
    }
    for (const key of Object.keys(item)) {
      if (!allowedKeys.has(key)) {
        errors.push(`${label} contains unknown property: ${key}`);
      }
    }
    return item;
  };

  const validateContributionId = (
    category: string,
    idValue: unknown,
    label: string,
    seen: Set<string>,
  ): string | undefined => {
    if (typeof idValue !== "string" || !CONTRIBUTION_ID_RE.test(idValue)) {
      errors.push(
        `Invalid ${fieldName}.${category} id: ${typeof idValue === "string" ? idValue : typeof idValue}`,
      );
      return undefined;
    }
    if (seen.has(idValue)) {
      errors.push(`Duplicate ${fieldName}.${category} id: ${idValue}`);
      return idValue;
    }
    seen.add(idValue);
    if (seenContributionIds[category]?.has(idValue)) {
      errors.push(
        `Duplicate ${category} id "${idValue}" across contributes and extensions.`,
      );
    }
    seenContributionIds[category]?.add(idValue);
    return idValue;
  };

  if (raw.llmProviders !== undefined) {
    const rawProviders = raw.llmProviders;
    if (!Array.isArray(rawProviders)) {
      errors.push(`${fieldName}.llmProviders must be an array.`);
    } else {
      const seen = new Set<string>();
      for (const item of rawProviders) {
        const label = `${fieldName}.llmProviders`;
        const provider = validateIndexedObject(
          item,
          label,
          new Set([
            "id",
            "label",
            "models",
            "capabilities",
            "featureFlags",
            "kind",
            "baseUrl",
            "method",
          ]),
        );
        if (provider === undefined) {
          continue;
        }
        const providerId = validateContributionId(
          "llmProviders",
          provider.id,
          label,
          seen,
        );
        const safeId = providerId ?? "unknown";
        if (!isNonBlankString(provider.label)) {
          errors.push(`${label} "${safeId}" label must be non-empty.`);
        }
        if (
          !Array.isArray(provider.models) ||
          provider.models.length === 0 ||
          provider.models.some((model) => !isNonBlankString(model))
        ) {
          errors.push(
            `${label} "${safeId}" must declare at least one non-empty model.`,
          );
        }
        if (
          provider.capabilities !== undefined &&
          (typeof provider.capabilities !== "number" ||
            !Number.isFinite(provider.capabilities))
        ) {
          errors.push(
            `${label} "${safeId}" capabilities must be a finite number.`,
          );
        }
        if (provider.featureFlags !== undefined) {
          if (!isPlainRecord(provider.featureFlags)) {
            errors.push(
              `${label} "${safeId}" featureFlags must be a plain object.`,
            );
          } else {
            for (const [flag, flagValue] of Object.entries(
              provider.featureFlags,
            )) {
              if (
                !new Set([
                  "streaming",
                  "toolCalling",
                  "structuredJson",
                  "embeddings",
                  "rerank",
                  "vision",
                ]).has(flag)
              ) {
                errors.push(
                  `${label} "${safeId}" featureFlags contains unknown property: ${flag}`,
                );
              } else if (typeof flagValue !== "boolean") {
                errors.push(
                  `${label} "${safeId}" featureFlags.${flag} must be a boolean.`,
                );
              }
            }
          }
        }
        if (
          provider.kind !== undefined &&
          (typeof provider.kind !== "string" ||
            !VALID_PROVIDER_DEPLOY_KINDS.has(provider.kind))
        ) {
          errors.push(
            `Unsupported ${label} kind "${typeof provider.kind === "string" ? provider.kind : typeof provider.kind}" for "${safeId}".`,
          );
        }
        if (
          provider.baseUrl !== undefined &&
          (typeof provider.baseUrl !== "string" ||
            provider.baseUrl.length === 0)
        ) {
          errors.push(
            `${label} "${safeId}" baseUrl must be a non-empty string.`,
          );
        }
        if (
          provider.method !== undefined &&
          (typeof provider.method !== "string" || provider.method.length === 0)
        ) {
          errors.push(
            `${label} "${safeId}" method must be a non-empty string.`,
          );
        }
      }
    }
  }

  if (raw.fileViewers !== undefined) {
    const rawViewers = raw.fileViewers;
    if (!Array.isArray(rawViewers)) {
      errors.push(`${fieldName}.fileViewers must be an array.`);
    } else {
      const seen = new Set<string>();
      for (const item of rawViewers) {
        const label = `${fieldName}.fileViewers`;
        const viewer = validateIndexedObject(
          item,
          label,
          new Set([
            "id",
            "label",
            "extensions",
            "mediaTypes",
            "panelKind",
            "readOnly",
            "method",
            "projection",
          ]),
        );
        if (viewer === undefined) {
          continue;
        }
        const viewerId = validateContributionId(
          "fileViewers",
          viewer.id,
          label,
          seen,
        );
        const safeId = viewerId ?? "unknown";
        if (!isNonBlankString(viewer.label)) {
          errors.push(`${label} "${safeId}" label must be non-empty.`);
        }
        validateExtensionList(
          viewer.extensions,
          `${label}["${safeId}"].extensions`,
          true,
        );
        if (viewer.mediaTypes !== undefined) {
          validateMediaTypes(
            viewer.mediaTypes,
            `${label}["${safeId}"].mediaTypes`,
          );
        }
        if (
          typeof viewer.panelKind !== "string" ||
          !VALID_PANEL_KINDS.has(viewer.panelKind)
        ) {
          errors.push(
            `Unsupported ${label} panelKind "${typeof viewer.panelKind === "string" ? viewer.panelKind : typeof viewer.panelKind}" for "${safeId}".`,
          );
        }
        if (
          viewer.readOnly !== undefined &&
          typeof viewer.readOnly !== "boolean"
        ) {
          errors.push(`${label} "${safeId}" readOnly must be a boolean.`);
        }
        if (
          viewer.method !== undefined &&
          (typeof viewer.method !== "string" || viewer.method.length === 0)
        ) {
          errors.push(
            `${label} "${safeId}" method must be a non-empty string.`,
          );
        }
        if (viewer.projection !== undefined) {
          const projectionLabel = `${label}["${safeId}"].projection`;
          if (!isPlainRecord(viewer.projection)) {
            errors.push(`${projectionLabel} must be a plain object.`);
          } else {
            for (const key of Object.keys(viewer.projection)) {
              if (
                key !== "method" &&
                key !== "timeoutMs" &&
                key !== "maxPayloadBytes"
              ) {
                errors.push(
                  `${projectionLabel} contains unknown property: ${key}`,
                );
              }
            }
            const projectionMethod = viewer.projection.method;
            if (
              projectionMethod !== undefined &&
              (typeof projectionMethod !== "string" ||
                !CANVAS_NODE_TYPE_RE.test(projectionMethod))
            ) {
              errors.push(
                `${projectionLabel}.method must be a safe RPC method token.`,
              );
            }
            const timeoutMs = viewer.projection.timeoutMs;
            if (
              timeoutMs !== undefined &&
              (typeof timeoutMs !== "number" ||
                !Number.isInteger(timeoutMs) ||
                timeoutMs < 100 ||
                timeoutMs > 30_000)
            ) {
              errors.push(
                `${projectionLabel}.timeoutMs must be an integer between 100 and 30000.`,
              );
            }
            const maxPayloadBytes = viewer.projection.maxPayloadBytes;
            if (
              maxPayloadBytes !== undefined &&
              (typeof maxPayloadBytes !== "number" ||
                !Number.isInteger(maxPayloadBytes) ||
                maxPayloadBytes < 1024 ||
                maxPayloadBytes > 16 * 1024 * 1024)
            ) {
              errors.push(
                `${projectionLabel}.maxPayloadBytes must be an integer between 1024 and 16777216.`,
              );
            }
          }
        }
      }
    }
  }

  if (raw.ingestors !== undefined) {
    const rawIngestors = raw.ingestors;
    if (!Array.isArray(rawIngestors)) {
      errors.push(`${fieldName}.ingestors must be an array.`);
    } else {
      const seen = new Set<string>();
      for (const item of rawIngestors) {
        const label = `${fieldName}.ingestors`;
        const ingestor = validateIndexedObject(
          item,
          label,
          new Set(["id", "label", "extensions", "mediaTypes", "method"]),
        );
        if (ingestor === undefined) {
          continue;
        }
        const ingestorId = validateContributionId(
          "ingestors",
          ingestor.id,
          label,
          seen,
        );
        const safeId = ingestorId ?? "unknown";
        if (ingestor.label !== undefined && !isNonBlankString(ingestor.label)) {
          errors.push(`${label} "${safeId}" label must be non-empty.`);
        }
        const extensions =
          ingestor.extensions === undefined
            ? []
            : validateExtensionList(
                ingestor.extensions,
                `${label}["${safeId}"].extensions`,
                false,
              );
        if (ingestor.extensions === undefined) {
          errors.push(`${label} "${safeId}" extensions is required.`);
        }
        const mediaTypes =
          ingestor.mediaTypes === undefined
            ? []
            : validateMediaTypes(
                ingestor.mediaTypes,
                `${label}["${safeId}"].mediaTypes`,
              );
        if (ingestor.mediaTypes === undefined) {
          errors.push(`${label} "${safeId}" mediaTypes is required.`);
        }
        if (extensions.length === 0 && mediaTypes.length === 0) {
          errors.push(
            `${label} "${safeId}" must declare at least one extension or mediaType.`,
          );
        }
        if (
          ingestor.method !== undefined &&
          (typeof ingestor.method !== "string" || ingestor.method.length === 0)
        ) {
          errors.push(
            `${label} "${safeId}" method must be a non-empty string.`,
          );
        }
      }
    }
  }

  if (raw.tools !== undefined) {
    const rawTools = raw.tools;
    if (!Array.isArray(rawTools)) {
      errors.push(`${fieldName}.tools must be an array.`);
    } else {
      const seen = new Set<string>();
      for (const item of rawTools) {
        const label = `${fieldName}.tools`;
        const tool = validateIndexedObject(
          item,
          label,
          new Set([
            "name",
            "description",
            "inputSchema",
            "requiredCapabilities",
            "operationKind",
            "requiresApproval",
            "method",
          ]),
        );
        if (tool === undefined) {
          continue;
        }
        const toolName = validateContributionId(
          "tools",
          tool.name,
          label,
          seen,
        );
        const safeName = toolName ?? "unknown";
        if (!isNonBlankString(tool.description)) {
          errors.push(`${label} "${safeName}" description must be non-empty.`);
        }
        if (!isPlainRecord(tool.inputSchema)) {
          errors.push(
            `${label} "${safeName}" inputSchema must be a plain object.`,
          );
        }
        if (!Array.isArray(tool.requiredCapabilities)) {
          errors.push(
            `${label} "${safeName}" requiredCapabilities must be an array.`,
          );
        } else {
          const seenRequired = new Set<string>();
          for (const cap of tool.requiredCapabilities) {
            if (typeof cap !== "string" || !VALID_CAPABILITIES.has(cap)) {
              errors.push(
                `Unknown capability "${typeof cap === "string" ? cap : typeof cap}" in ${label} "${safeName}".`,
              );
            } else if (seenRequired.has(cap)) {
              errors.push(
                `Duplicate capability "${cap}" in ${label} "${safeName}" requiredCapabilities.`,
              );
            } else {
              seenRequired.add(cap);
              if (!declaredCapabilities.has(cap)) {
                errors.push(
                  `${label} "${safeName}" requires undeclared capability "${cap}" missing from manifest.capabilities.`,
                );
              }
            }
          }
        }
        if (
          tool.operationKind !== undefined &&
          (typeof tool.operationKind !== "string" ||
            !VALID_TOOL_OPERATION_KINDS.has(tool.operationKind))
        ) {
          errors.push(
            `Unsupported ${label} operationKind "${typeof tool.operationKind === "string" ? tool.operationKind : typeof tool.operationKind}" for "${safeName}".`,
          );
        }
        if (
          tool.requiresApproval !== undefined &&
          typeof tool.requiresApproval !== "boolean"
        ) {
          errors.push(
            `${label} "${safeName}" requiresApproval must be a boolean.`,
          );
        }
        if (
          tool.method !== undefined &&
          (typeof tool.method !== "string" || tool.method.length === 0)
        ) {
          errors.push(
            `${label} "${safeName}" method must be a non-empty string.`,
          );
        }
      }
    }
  }

  if (raw.canvasNodes !== undefined) {
    const rawNodes = raw.canvasNodes;
    const nodesLabel = `${fieldName}.canvasNodes`;
    if (!Array.isArray(rawNodes)) {
      errors.push(`${nodesLabel} must be an array.`);
    } else {
      if (rawNodes.length === 0) {
        errors.push(`${nodesLabel} must not be empty when present.`);
      }
      if (rawNodes.length > 128) {
        errors.push(`${nodesLabel} must not exceed 128 entries.`);
      }
      if (!declaredCapabilities.has("ui:panel")) {
        errors.push(
          `${nodesLabel} requires declaring the "ui:panel" capability.`,
        );
      }
      const seenNodeKeys = new Set<string>();
      for (const rawNode of rawNodes) {
        if (!isPlainRecord(rawNode)) {
          errors.push(`${nodesLabel} entries must be plain objects.`);
          continue;
        }
        for (const key of Object.keys(rawNode)) {
          if (!CANVAS_NODE_ALLOWED_KEYS.has(key)) {
            errors.push(`${nodesLabel} contains unknown property: ${key}`);
          }
        }
        const nodeType = rawNode.type;
        const typeVersion = rawNode.typeVersion;
        const nodeKey =
          typeof nodeType === "string"
            ? `${nodeType}@${String(typeVersion)}`
            : "unknown";
        if (
          typeof nodeType !== "string" ||
          !CANVAS_NODE_TYPE_RE.test(nodeType)
        ) {
          errors.push(`${nodesLabel}.type must be a safe node type token.`);
        } else if (RESERVED_CANVAS_NODE_TYPES.has(nodeType)) {
          errors.push(
            `${nodesLabel} type "${nodeType}" is reserved for bundled Canvas nodes.`,
          );
        }
        if (
          typeof typeVersion !== "number" ||
          !Number.isInteger(typeVersion) ||
          typeVersion < 1 ||
          typeVersion > 100_000
        ) {
          errors.push(`${nodesLabel}.typeVersion must be a positive integer.`);
        }
        if (seenNodeKeys.has(nodeKey)) {
          errors.push(`${nodesLabel} duplicates node definition "${nodeKey}".`);
        }
        seenNodeKeys.add(nodeKey);
        if (!isNonBlankString(rawNode.label) || rawNode.label.length > 128) {
          errors.push(
            `${nodesLabel} "${nodeKey}" label must be a bounded non-empty string.`,
          );
        }
        if (
          rawNode.description !== undefined &&
          (typeof rawNode.description !== "string" ||
            rawNode.description.length > 1024)
        ) {
          errors.push(
            `${nodesLabel} "${nodeKey}" description must be bounded text.`,
          );
        }
        if (
          typeof rawNode.category !== "string" ||
          !CANVAS_NODE_TYPE_RE.test(rawNode.category)
        ) {
          errors.push(
            `${nodesLabel} "${nodeKey}" category must be a safe category token.`,
          );
        }
        if (
          typeof rawNode.icon !== "string" ||
          !CANVAS_ICON_RE.test(rawNode.icon)
        ) {
          errors.push(
            `${nodesLabel} "${nodeKey}" icon must be a safe icon token.`,
          );
        }
        const portIds = new Set<string>();
        for (const portSide of ["inputs", "outputs"] as const) {
          const ports = rawNode[portSide];
          const portsLabel = `${nodesLabel} "${nodeKey}".${portSide}`;
          if (!Array.isArray(ports)) {
            errors.push(`${portsLabel} must be an array.`);
            continue;
          }
          if (ports.length > 32) {
            errors.push(`${portsLabel} must not exceed 32 ports.`);
          }
          for (const port of ports) {
            if (!isPlainRecord(port)) {
              errors.push(`${portsLabel} entries must be plain objects.`);
              continue;
            }
            const portId = port.id;
            if (typeof portId !== "string" || !CANVAS_NODE_ID_RE.test(portId)) {
              errors.push(`${portsLabel}.id must be a safe port id.`);
            } else if (portIds.has(portId)) {
              errors.push(`${portsLabel}.id duplicates port id "${portId}".`);
            } else {
              portIds.add(portId);
            }
            if (
              typeof port.dataType !== "string" ||
              !CANVAS_NODE_TYPE_RE.test(port.dataType)
            ) {
              errors.push(`${portsLabel}.dataType must be a safe type token.`);
            }
            if (
              port.label !== undefined &&
              (!isNonBlankString(port.label) || port.label.length > 128)
            ) {
              errors.push(`${portsLabel}.label must be a bounded string.`);
            }
            if (
              port.multiple !== undefined &&
              typeof port.multiple !== "boolean"
            ) {
              errors.push(`${portsLabel}.multiple must be a boolean.`);
            }
            if (
              port.required !== undefined &&
              typeof port.required !== "boolean"
            ) {
              errors.push(`${portsLabel}.required must be a boolean.`);
            }
          }
        }
        const configSchema = rawNode.configSchema;
        const configKeys = new Set<string>();
        if (!isPlainRecord(configSchema)) {
          errors.push(
            `${nodesLabel} "${nodeKey}".configSchema must be an object.`,
          );
        } else {
          const fields = configSchema.fields;
          if (!Array.isArray(fields)) {
            errors.push(
              `${nodesLabel} "${nodeKey}".configSchema.fields must be an array.`,
            );
          } else {
            if (fields.length > 64) {
              errors.push(
                `${nodesLabel} "${nodeKey}".configSchema.fields must not exceed 64 fields.`,
              );
            }
            for (const field of fields) {
              if (!isPlainRecord(field)) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".configSchema.fields entries must be plain objects.`,
                );
                continue;
              }
              const fieldKey = field.key;
              if (
                typeof fieldKey !== "string" ||
                !CANVAS_NODE_TYPE_RE.test(fieldKey)
              ) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".configSchema field key must be a safe key.`,
                );
              } else if (configKeys.has(fieldKey)) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".configSchema duplicates field key "${fieldKey}".`,
                );
              } else {
                configKeys.add(fieldKey);
              }
              if (
                typeof field.type !== "string" ||
                !CANVAS_CONFIG_FIELD_TYPES.has(field.type)
              ) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".configSchema field "${String(fieldKey)}" has unsupported type.`,
                );
              }
              if (!isNonBlankString(field.label) || field.label.length > 128) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".configSchema field "${String(fieldKey)}" label must be bounded.`,
                );
              }
              if (
                field.type === "select" &&
                (!Array.isArray(field.options) || field.options.length === 0)
              ) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".configSchema select field "${String(fieldKey)}" requires options.`,
                );
              }
              if (
                field.maxLength !== undefined &&
                (typeof field.maxLength !== "number" ||
                  !Number.isInteger(field.maxLength) ||
                  field.maxLength < 1 ||
                  field.maxLength > 100_000)
              ) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".configSchema field "${String(fieldKey)}" maxLength must be bounded.`,
                );
              }
            }
          }
        }
        if (!isPlainRecord(rawNode.defaultData)) {
          errors.push(
            `${nodesLabel} "${nodeKey}".defaultData must be a plain object.`,
          );
        } else if (hasForbiddenObjectKeys(rawNode.defaultData)) {
          errors.push(
            `${nodesLabel} "${nodeKey}".defaultData contains forbidden key.`,
          );
        }
        const renderer = rawNode.renderer;
        if (!isPlainRecord(renderer)) {
          errors.push(`${nodesLabel} "${nodeKey}".renderer must be an object.`);
        } else if (renderer.tier === "trusted") {
          errors.push(
            `${nodesLabel} "${nodeKey}".renderer tier "trusted" is not permitted in plugin manifests.`,
          );
        } else if (renderer.tier === "declarative") {
          if (
            typeof renderer.view !== "string" ||
            !CANVAS_DECLARATIVE_VIEWS.has(renderer.view)
          ) {
            errors.push(
              `${nodesLabel} "${nodeKey}".renderer.view must be a supported declarative view.`,
            );
          }
          if (renderer.fields !== undefined) {
            if (!Array.isArray(renderer.fields)) {
              errors.push(
                `${nodesLabel} "${nodeKey}".renderer.fields must be an array.`,
              );
            } else {
              for (const fieldKey of renderer.fields) {
                if (typeof fieldKey !== "string" || !configKeys.has(fieldKey)) {
                  errors.push(
                    `${nodesLabel} "${nodeKey}".renderer.fields references undeclared config field "${String(fieldKey)}".`,
                  );
                }
              }
            }
          }
          if (
            renderer.readOnly !== undefined &&
            typeof renderer.readOnly !== "boolean"
          ) {
            errors.push(
              `${nodesLabel} "${nodeKey}".renderer.readOnly must be a boolean.`,
            );
          }
        } else if (
          renderer.tier !== "sandboxed" ||
          typeof renderer.entry !== "string" ||
          typeof renderer.sha256 !== "string" ||
          !/^[a-f0-9]{64}$/i.test(renderer.sha256)
        ) {
          errors.push(
            `${nodesLabel} "${nodeKey}".renderer must be a valid declarative or sandboxed descriptor.`,
          );
        }
        const exportCapabilities = rawNode.exportCapabilities;
        if (!Array.isArray(exportCapabilities)) {
          errors.push(
            `${nodesLabel} "${nodeKey}".exportCapabilities must be an array.`,
          );
        } else {
          const seenFormats = new Set<string>();
          for (const capability of exportCapabilities) {
            if (!isPlainRecord(capability)) {
              errors.push(
                `${nodesLabel} "${nodeKey}".exportCapabilities entries must be plain objects.`,
              );
              continue;
            }
            const format = capability.format;
            if (
              typeof format !== "string" ||
              !CANVAS_EXPORT_FORMATS.has(format)
            ) {
              errors.push(
                `${nodesLabel} "${nodeKey}".exportCapabilities has unsupported format.`,
              );
            } else if (seenFormats.has(format)) {
              errors.push(
                `${nodesLabel} "${nodeKey}".exportCapabilities duplicates format "${format}".`,
              );
            } else {
              seenFormats.add(format);
            }
            if (
              typeof capability.kind !== "string" ||
              !CANVAS_EXPORT_KINDS.has(capability.kind)
            ) {
              errors.push(
                `${nodesLabel} "${nodeKey}".exportCapabilities has unsupported kind.`,
              );
            }
          }
        }
        if (
          !isNonBlankString(rawNode.agentDescription) ||
          rawNode.agentDescription.length > 4096
        ) {
          errors.push(
            `${nodesLabel} "${nodeKey}".agentDescription must be bounded non-empty text.`,
          );
        }
        for (const listName of [
          "agentReadableFields",
          "agentWritableFields",
        ] as const) {
          const list = rawNode[listName];
          if (list === undefined) {
            continue;
          }
          if (!Array.isArray(list) || list.length > 64) {
            errors.push(
              `${nodesLabel} "${nodeKey}".${listName} must be an array of up to 64 field keys.`,
            );
          } else {
            for (const fieldKey of list) {
              if (
                typeof fieldKey !== "string" ||
                !CANVAS_NODE_TYPE_RE.test(fieldKey)
              ) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".${listName} contains an invalid field key.`,
                );
              }
            }
          }
        }
        if (
          rawNode.migrations !== undefined &&
          !Array.isArray(rawNode.migrations)
        ) {
          errors.push(
            `${nodesLabel} "${nodeKey}".migrations must be an array.`,
          );
        }
        if (rawNode.styleDefaults !== undefined) {
          if (!isPlainRecord(rawNode.styleDefaults)) {
            errors.push(
              `${nodesLabel} "${nodeKey}".styleDefaults must be an object.`,
            );
          } else {
            for (const colorKey of ["fill", "stroke", "textColor"] as const) {
              const colorValue = rawNode.styleDefaults[colorKey];
              if (
                colorValue !== undefined &&
                (typeof colorValue !== "string" ||
                  !CANVAS_COLOR_RE.test(colorValue))
              ) {
                errors.push(
                  `${nodesLabel} "${nodeKey}".styleDefaults.${colorKey} must be a safe allowlisted color.`,
                );
              }
            }
          }
        }
        if (
          rawNode.layoutHints !== undefined &&
          !isPlainRecord(rawNode.layoutHints)
        ) {
          errors.push(
            `${nodesLabel} "${nodeKey}".layoutHints must be an object.`,
          );
        }
        if (
          rawNode.status !== undefined &&
          rawNode.status !== "stable" &&
          rawNode.status !== "preview" &&
          rawNode.status !== "deprecated"
        ) {
          errors.push(
            `${nodesLabel} "${nodeKey}".status must be stable, preview or deprecated.`,
          );
        }
      }
    }
  }
}

/**
 * Parses and strictly validates a `manifest.json` payload against the
 * registry manifest schema (unknown keys, required `networkAllow`, SPDX
 * license, host rules, runtime invariants, and `contributes`/`extensions`).
 *
 * Time Complexity: O(M + C), where M is manifest size and C is contributions.
 * Space Complexity: O(M + C).
 *
 * @param manifestBytes Raw UTF-8 bytes of `manifest.json`.
 * @returns Validated manifest object preserving declared fields.
 * @throws {Error} If JSON parsing, schema constraints, or semantic invariants fail.
 */
export function parseAndValidateKvpkgManifest(
  manifestBytes: Uint8Array,
): KvpkgManifestData {
  let rawJson: string;
  try {
    rawJson = TEXT_DECODER.decode(manifestBytes);
  } catch {
    throw new Error("manifest.json is not valid UTF-8.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`manifest.json is not valid JSON: ${message}`, {
      cause: error,
    });
  }

  if (!isPlainRecord(parsed)) {
    throw new Error("manifest.json must be a JSON object.");
  }

  const record = parsed;
  const errors: string[] = [];
  if (hasForbiddenObjectKeys(record)) {
    errors.push("manifest.json contains forbidden prototype key.");
  }
  for (const key of Object.keys(record)) {
    if (!ALLOWED_MANIFEST_KEYS.has(key)) {
      errors.push(`manifest.json contains unknown property: ${key}`);
    }
  }

  if (typeof record.id !== "string" || !PLUGIN_ID_RE.test(record.id)) {
    errors.push(`Invalid reverse-DNS plugin id: ${String(record.id)}`);
  }
  if (!isNonBlankString(record.name)) {
    errors.push("Plugin name must be a non-empty string.");
  }
  if (typeof record.version !== "string" || !SEMVER_RE.test(record.version)) {
    errors.push(`Invalid semver version: ${String(record.version)}`);
  }
  if (
    typeof record.minKveriaVersion !== "string" ||
    !SEMVER_RE.test(record.minKveriaVersion)
  ) {
    errors.push(
      `Invalid semver minKveriaVersion: ${String(record.minKveriaVersion)}`,
    );
  }
  if (typeof record.kind !== "string" || !VALID_KINDS.has(record.kind)) {
    errors.push(`Unsupported plugin kind: ${String(record.kind)}`);
  }

  const runtime = record.runtime === undefined ? "js-utility" : record.runtime;
  if (typeof runtime !== "string" || !VALID_RUNTIMES.has(runtime)) {
    errors.push(`Unsupported plugin runtime: ${String(record.runtime)}`);
  }

  if (record.platforms !== undefined) {
    if (!isStringArray(record.platforms)) {
      errors.push("platforms must be an array of strings when present.");
    } else {
      const seenPlatforms = new Set<string>();
      for (const platform of record.platforms) {
        if (!VALID_PLATFORMS.has(platform)) {
          errors.push(`Unsupported plugin platform target: ${platform}`);
        } else if (seenPlatforms.has(platform)) {
          errors.push(`Duplicate plugin platform target: ${platform}`);
        } else {
          seenPlatforms.add(platform);
        }
      }
    }
  }

  if (typeof record.entryPoint !== "string") {
    errors.push("entryPoint must be a string.");
  } else {
    try {
      validateTarEntryPath(record.entryPoint);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      errors.push(`Invalid entryPoint: ${msg}`);
    }
  }

  if (typeof record.license !== "string") {
    errors.push("license must be a non-empty string.");
  } else if (!isValidSpdxLicense(record.license)) {
    errors.push(
      `License must be "PROPRIETARY" or a valid SPDX expression: ${record.license}`,
    );
  }

  const declaredCapabilities = new Set<string>();
  if (!isStringArray(record.capabilities)) {
    errors.push("capabilities must be an array of capability strings.");
  } else {
    for (const cap of record.capabilities) {
      if (!VALID_CAPABILITIES.has(cap)) {
        errors.push(`Unknown capability declared: ${cap}`);
      } else if (declaredCapabilities.has(cap)) {
        errors.push(`Duplicate capability declared: ${cap}`);
      } else {
        declaredCapabilities.add(cap);
      }
    }
  }

  if (record.networkAllow === undefined) {
    errors.push(
      "networkAllow is required and must be an array of host rules (use [] when no outbound access is needed).",
    );
  } else if (!isStringArray(record.networkAllow)) {
    errors.push("networkAllow must be an array of host rule strings.");
  } else {
    const seenHosts = new Set<string>();
    for (const host of record.networkAllow) {
      if (!isSafeOutboundHost(host)) {
        errors.push(`Invalid networkAllow host rule: ${host}`);
      } else if (seenHosts.has(host)) {
        errors.push(`Duplicate networkAllow host rule: ${host}`);
      } else {
        seenHosts.add(host);
      }
    }
    if (
      record.networkAllow.length > 0 &&
      !declaredCapabilities.has("network:outbound")
    ) {
      errors.push(
        'networkAllow entries require declaring the "network:outbound" capability.',
      );
    }
  }

  if (runtime === "sidecar" && !declaredCapabilities.has("process:spawn")) {
    errors.push(
      'Sidecar runtime plugins must declare the "process:spawn" capability.',
    );
  }
  if (declaredCapabilities.has("process:spawn") && runtime !== "sidecar") {
    const runtimeLabel = typeof runtime === "string" ? runtime : typeof runtime;
    errors.push(
      `Capability "process:spawn" is only permitted for "sidecar" runtime plugins (got "${runtimeLabel}").`,
    );
  }
  if (runtime === "remote") {
    if (!declaredCapabilities.has("network:outbound")) {
      errors.push(
        'Remote runtime plugins must declare the "network:outbound" capability.',
      );
    }
    if (
      !isStringArray(record.networkAllow) ||
      record.networkAllow.length === 0
    ) {
      errors.push(
        "Remote runtime plugins must specify a non-empty networkAllow allowlist.",
      );
    }
  }

  const seenContributionIds: Record<string, Set<string>> = {
    llmProviders: new Set<string>(),
    fileViewers: new Set<string>(),
    ingestors: new Set<string>(),
    tools: new Set<string>(),
    canvasNodes: new Set<string>(),
  };
  validateContributesField(
    record.contributes,
    "contributes",
    declaredCapabilities,
    seenContributionIds,
    errors,
  );
  validateContributesField(
    record.extensions,
    "extensions",
    declaredCapabilities,
    seenContributionIds,
    errors,
  );

  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }

  return parsed as unknown as KvpkgManifestData;
}
function entrySortRank(path: string): number {
  if (path === MANIFEST_PATH) {
    return 0;
  }
  if (path === CHECKSUMS_PATH) {
    return 1;
  }
  if (path === "icon.svg" || path === "icon.png") {
    return 2;
  }
  if (path === "LICENSE") {
    return 3;
  }
  if (path === "README.md") {
    return 4;
  }
  return 5;
}

function orderKvpkgEntries(entries: readonly TarEntryInput[]): TarEntryInput[] {
  return [...entries].sort((a, b) => {
    const rankDiff = entrySortRank(a.path) - entrySortRank(b.path);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    return compareLexical(a.path, b.path);
  });
}

/**
 * Packs validated file entries into a deterministic, gzip level-6 `.kvpkg`
 * archive byte-identical to `@kveria/core`'s `packKvpkgFromEntries`.
 *
 * Time Complexity: O(N log N + B), where N is entry count and B is total bytes.
 * Space Complexity: O(N + B).
 *
 * @param entries Raw input file entries to include in the `.kvpkg` bundle.
 * @returns Deterministic `.kvpkg` bytes, bundle/manifest digests, and ordered paths.
 * @throws {Error} If `manifest.json` is missing/invalid, paths fail safety checks, or `entryPoint` is missing.
 */
export function packKvpkgFromEntries(
  entries: readonly TarEntryInput[],
): PackKvpkgResult {
  const seenPaths = new Set<string>();
  const normalizedEntries: TarEntryInput[] = [];
  let manifestEntry: TarEntryInput | undefined;

  for (const entry of entries) {
    const normalizedPath = validateTarEntryPath(entry.path);
    if (normalizedPath === CHECKSUMS_PATH) {
      continue;
    }
    if (seenPaths.has(normalizedPath)) {
      throw new Error(`Duplicate entry path in pack input: ${normalizedPath}`);
    }
    seenPaths.add(normalizedPath);
    const normalized: TarEntryInput = {
      path: normalizedPath,
      data: entry.data,
      mode: normalizePosixMode(entry.mode),
    };
    if (normalizedPath === MANIFEST_PATH) {
      manifestEntry = normalized;
    }
    normalizedEntries.push(normalized);
  }

  if (manifestEntry === undefined) {
    throw new Error("Plugin package is missing required manifest.json.");
  }

  const manifest = parseAndValidateKvpkgManifest(manifestEntry.data);
  const normalizedEntryPoint = validateTarEntryPath(manifest.entryPoint);
  if (!seenPaths.has(normalizedEntryPoint)) {
    throw new Error(
      `Declared entryPoint "${normalizedEntryPoint}" is missing from package entries.`,
    );
  }

  const checksumTargetEntries = [...normalizedEntries].sort((a, b) =>
    compareLexical(a.path, b.path),
  );
  const checksumLines = checksumTargetEntries.map(
    (entry) => `${sha256Hex(entry.data)}  ${entry.path}\n`,
  );
  const checksumBytes = TEXT_ENCODER.encode(checksumLines.join(""));

  const allEntries: TarEntryInput[] = [
    ...normalizedEntries,
    {
      path: CHECKSUMS_PATH,
      data: checksumBytes,
      mode: 0o644,
    },
  ];

  const orderedEntries = orderKvpkgEntries(allEntries);
  const tarBytes = encodePosixTar(orderedEntries);
  const compressed = zlib.gzipSync(tarBytes, {
    level: 6,
    strategy: zlib.constants.Z_DEFAULT_STRATEGY,
  });
  const bundleBytes = new Uint8Array(
    compressed.buffer,
    compressed.byteOffset,
    compressed.byteLength,
  );

  return {
    bundleBytes,
    bundleSha256: sha256Hex(bundleBytes),
    manifestSha256: sha256Hex(manifestEntry.data),
    manifest,
    entryCount: orderedEntries.length,
    entryPaths: orderedEntries.map((entry) => entry.path),
  };
}

/**
 * Recursively packs a local plugin directory into a deterministic `.kvpkg`
 * archive byte-identical to `@kveria/core`'s `packKvpkgFromDirectory`.
 *
 * Time Complexity: O(N log N + B), where N is files visited and B is total bytes.
 * Space Complexity: O(N + B).
 *
 * @param sourceDir Local plugin directory containing `manifest.json`.
 * @returns Deterministic `.kvpkg` bytes, bundle/manifest digests, and ordered paths.
 * @throws {Error} If `sourceDir` does not exist, has broken symlinks, or fails manifest checks.
 */
export function packKvpkgFromDirectory(sourceDir: string): PackKvpkgResult {
  if (!existsSync(sourceDir)) {
    throw new Error(`Source directory does not exist: ${sourceDir}`);
  }
  const rootStat = statSync(sourceDir);
  if (!rootStat.isDirectory()) {
    throw new Error(`Source path is not a directory: ${sourceDir}`);
  }

  const visitedDirs = new Set<string>([realpathSync(sourceDir)]);
  const collected: TarEntryInput[] = [];

  const walk = (currentDir: string, relPrefix: string): void => {
    const names = readdirSync(currentDir).sort(compareLexical);
    for (const name of names) {
      const fullPath = join(currentDir, name);
      const relPath = relPrefix.length > 0 ? `${relPrefix}/${name}` : name;
      const linkStat = lstatSync(fullPath);
      if (linkStat.isSymbolicLink()) {
        throw new Error(
          `Symbolic links are not permitted inside .kvpkg bundles: ${relPath}`,
        );
      }

      let targetStat: ReturnType<typeof statSync>;
      try {
        targetStat = statSync(fullPath);
      } catch {
        throw new Error(`Broken symbolic link encountered at ${relPath}`);
      }

      if (targetStat.isDirectory()) {
        const realChild = realpathSync(fullPath);
        if (visitedDirs.has(realChild)) {
          continue;
        }
        visitedDirs.add(realChild);
        walk(fullPath, relPath);
        continue;
      }

      if (!targetStat.isFile() || relPath === CHECKSUMS_PATH) {
        continue;
      }

      collected.push({
        path: relPath,
        data: new Uint8Array(readFileSync(fullPath)),
        mode: normalizePosixMode(targetStat.mode),
      });
    }
  };

  walk(sourceDir, "");
  return packKvpkgFromEntries(collected);
}

/**
 * Computes the canonical relative archive path under `bundles/` for a plugin release.
 *
 * @param id Reverse-DNS plugin identifier.
 * @param version Semantic version string.
 * @returns Relative archive path `<id>/<version>/<id>-<version>.kvpkg`.
 */
export function formatBundleRelativePath(id: string, version: string): string {
  return `${id}/${version}/${id}-${version}.kvpkg`;
}

/**
 * Computes the canonical relative path for a plugin manifest release under
 * the R2 distribution root.
 *
 * @param id Reverse-DNS plugin identifier.
 * @param version Semantic version string.
 * @returns Relative path `<id>/<version>/manifest.json`.
 */
export function formatManifestRelativePath(
  id: string,
  version: string,
): string {
  return `${id}/${version}/manifest.json`;
}

/**
 * Formats the canonical immutable HTTPS manifest URL for a plugin release.
 *
 * @param id Reverse-DNS plugin identifier.
 * @param version Semantic version string.
 * @returns Canonical `https://plugins.kveria.com/manifests/.../manifest.json` URL.
 */
export function formatCanonicalManifestUrl(
  id: string,
  version: string,
): string {
  return `${CANONICAL_PLUGIN_ORIGIN}/manifests/${formatManifestRelativePath(id, version)}`;
}

/**
 * Formats the canonical immutable HTTPS `.kvpkg` bundle URL for a plugin release.
 *
 * @param id Reverse-DNS plugin identifier.
 * @param version Semantic version string.
 * @returns Canonical `https://plugins.kveria.com/bundles/.../*.kvpkg` URL.
 */
export function formatCanonicalBundleUrl(id: string, version: string): string {
  return `${CANONICAL_PLUGIN_ORIGIN}/bundles/${formatBundleRelativePath(id, version)}`;
}

/**
 * Merges a manifest's optional `contributes` and legacy `extensions` sections
 * into a deterministic descriptor keyed by non-empty contribution arrays.
 *
 * Time Complexity: O(C), where C is total contribution items.
 * Space Complexity: O(C).
 *
 * @param manifest Validated manifest with optional contribution fields.
 * @returns Effective contribution map containing only non-empty categories.
 */
export function resolveManifestContributions(
  manifest: Pick<KvpkgManifestData, "contributes" | "extensions">,
): Readonly<Record<string, readonly unknown[]>> {
  const resolved: Record<string, readonly unknown[]> = {};
  for (const key of [
    "llmProviders",
    "fileViewers",
    "ingestors",
    "tools",
    "canvasNodes",
  ] as const) {
    const primary = manifest.contributes?.[key];
    const legacy = manifest.extensions?.[key];
    const primaryList: readonly unknown[] = Array.isArray(primary)
      ? (primary as readonly unknown[])
      : [];
    const legacyList: readonly unknown[] = Array.isArray(legacy)
      ? (legacy as readonly unknown[])
      : [];
    const merged = [...primaryList, ...legacyList];
    if (merged.length > 0) {
      resolved[key] = merged;
    }
  }
  return resolved;
}

/**
 * Formats deterministic `sha256sum`-compatible lines sorted lexically by `relativePath`.
 *
 * @param records Bundle checksum records to format.
 * @returns UTF-8 `CHECKSUMS.sha256` file content ending with `\n`.
 */
export function formatBundleChecksums(
  records: readonly {
    readonly relativePath: string;
    readonly bundleSha256: string;
  }[],
): string {
  const sorted = [...records].sort((a, b) =>
    compareLexical(a.relativePath, b.relativePath),
  );
  return sorted
    .map((record) => `${record.bundleSha256}  ${record.relativePath}\n`)
    .join("");
}

/**
 * Parses a `CHECKSUMS.sha256` manifest into a `relativePath -> sha256` map.
 *
 * @param content Raw UTF-8 text of `CHECKSUMS.sha256`.
 * @returns Map of normalized relative `.kvpkg` paths to lowercase 64-hex digests.
 * @throws {Error} On malformed lines, non-canonical paths, or duplicate entries.
 */
export function parseBundleChecksums(content: string): Map<string, string> {
  const lines = content.split(/\r?\n/);
  const checksums = new Map<string, string>();

  for (const rawLine of lines) {
    if (rawLine.length === 0) {
      continue;
    }
    const match = BUNDLE_CHECKSUM_LINE_RE.exec(rawLine);
    if (match === null) {
      throw new Error(`Malformed line in CHECKSUMS.sha256: ${rawLine}`);
    }
    const digest = match[1] ?? "";
    const rawPath = match[2] ?? "";
    const normalizedPath = validateTarEntryPath(rawPath);
    if (normalizedPath !== rawPath) {
      throw new Error(`Non-canonical path in CHECKSUMS.sha256: ${rawPath}`);
    }
    if (checksums.has(normalizedPath)) {
      throw new Error(`Duplicate path in CHECKSUMS.sha256: ${normalizedPath}`);
    }
    checksums.set(normalizedPath, digest);
  }

  return checksums;
}

/**
 * Packs every `"active"` plugin declaring `localManifestPath` in `registry/catalog.v1.json`,
 * optionally writing `.kvpkg` artifacts to `dist/bundles/` and updating pinned
 * `registry/catalog.v1.json` + `registry/CHECKSUMS.sha256`.
 *
 * Time Complexity: O(P * (N log N + B)), where P is active plugins, N is files per plugin, B is bytes.
 * Space Complexity: O(max(B)).
 *
 * @param repoRoot Repository root directory containing `registry/catalog.v1.json`.
 * @param options Output flags controlling writes to `dist/bundles/` and `registry/`.
 * @returns Packed bundle summaries and deterministic `CHECKSUMS.sha256` text.
 * @throws {Error} If catalog manifests are invalid or IDs/versions mismatch `manifest.json`.
 */
export function packActiveRegistryBundles(
  repoRoot: string,
  options?: {
    readonly writeDist?: boolean;
    readonly writeCatalog?: boolean;
  },
): PackRegistryResult {
  const catalogPath = resolve(repoRoot, "registry/catalog.v1.json");
  const catalog = JSON.parse(
    readFileSync(catalogPath, "utf8"),
  ) as RegistryCatalog;
  const packedById = new Map<string, PackedBundleRecord>();
  const records: PackedBundleRecord[] = [];

  for (const entry of catalog.plugins) {
    if (entry.status !== "active" || entry.localManifestPath === undefined) {
      continue;
    }

    const pluginDir = dirname(resolve(repoRoot, entry.localManifestPath));
    const packed = packKvpkgFromDirectory(pluginDir);

    if (packed.manifest.id !== entry.id) {
      throw new Error(
        `Manifest ID mismatch for ${entry.id}: got ${packed.manifest.id}`,
      );
    }
    if (packed.manifest.version !== entry.version) {
      throw new Error(
        `Manifest version mismatch for ${entry.id}: expected ${entry.version}, got ${packed.manifest.version}`,
      );
    }

    const relativePath = formatBundleRelativePath(entry.id, entry.version);
    if (options?.writeDist) {
      const bundleOutPath = resolve(repoRoot, "dist/bundles", relativePath);
      mkdirSync(dirname(bundleOutPath), { recursive: true });
      writeFileSync(bundleOutPath, packed.bundleBytes);
    }

    const record: PackedBundleRecord = {
      id: entry.id,
      version: entry.version,
      relativePath,
      manifestSha256: packed.manifestSha256,
      bundleSha256: packed.bundleSha256,
      byteLength: packed.bundleBytes.length,
      entryPaths: packed.entryPaths,
      contributions: resolveManifestContributions(packed.manifest),
    };
    packedById.set(entry.id, record);
    records.push(record);
  }

  const sortedRecords = [...records].sort((a, b) =>
    compareLexical(a.relativePath, b.relativePath),
  );
  const checksumsText = formatBundleChecksums(sortedRecords);

  if (options?.writeDist) {
    const distChecksumsPath = resolve(
      repoRoot,
      "dist/bundles/CHECKSUMS.sha256",
    );
    mkdirSync(dirname(distChecksumsPath), { recursive: true });
    writeFileSync(distChecksumsPath, checksumsText, "utf8");
  }

  if (options?.writeCatalog) {
    const updatedCatalog: RegistryCatalog = {
      ...catalog,
      plugins: catalog.plugins.map((entry) => {
        const packed = packedById.get(entry.id);
        if (packed === undefined) {
          return entry;
        }
        return {
          ...entry,
          manifest_sha256: packed.manifestSha256,
          bundle_sha256: packed.bundleSha256,
          contributions: packed.contributions,
        };
      }),
    };
    writeFileSync(
      catalogPath,
      `${JSON.stringify(updatedCatalog, null, 2)}\n`,
      "utf8",
    );
    writeFileSync(
      resolve(repoRoot, "registry/CHECKSUMS.sha256"),
      checksumsText,
      "utf8",
    );
  }

  return {
    bundles: sortedRecords,
    checksumsText,
  };
}

/**
 * Stages the deterministic Cloudflare R2 catalog tree under `dist/r2/`,
 * emitting `catalog.v1.json`, `revoked.json`, basename-verifiable
 * `.sha256` sidecars, `bundles/CHECKSUMS.sha256`, packed `.kvpkg` bundles,
 * and `manifests/<id>/<version>/manifest.json` for active entries. Every
 * advertised URL must resolve to an emitted file inside the staged tree.
 *
 * Time Complexity: O(P + B), where P is active plugin count and B is total bytes.
 * Space Complexity: O(B).
 *
 * @param repoRoot Repository root containing `registry/`, `plugins/`, and packed bundles.
 * @param options Optional overrides for output directory, bundle source, and fixtures.
 * @returns Sorted staged file metadata and emitted catalog/revocation digests.
 * @throws {Error} If a bundle is missing, hashes mismatch, or an advertised URL is non-canonical/unmapped.
 */
export function stageR2Distribution(
  repoRoot: string,
  options?: StageR2Options,
): StageR2Result {
  const catalogPath = resolve(repoRoot, "registry/catalog.v1.json");
  let catalog: RegistryCatalog;
  let catalogText: string;
  if (options?.catalog !== undefined) {
    catalog = options.catalog;
    catalogText = `${JSON.stringify(catalog, null, 2)}\n`;
  } else {
    catalogText = readFileSync(catalogPath, "utf8");
    catalog = JSON.parse(catalogText) as RegistryCatalog;
  }
  const revokedText =
    options?.revokedJson ??
    readFileSync(resolve(repoRoot, "registry/revoked.json"), "utf8");
  const checksumsText =
    options?.checksumsText ??
    readFileSync(resolve(repoRoot, "registry/CHECKSUMS.sha256"), "utf8");
  const outputDir = options?.outputDir ?? resolve(repoRoot, "dist/r2");
  const bundlesDir = options?.bundlesDir ?? resolve(repoRoot, "dist/bundles");

  const emitted = new Map<string, Uint8Array>();
  emitted.set("catalog.v1.json", TEXT_ENCODER.encode(catalogText));
  emitted.set("revoked.json", TEXT_ENCODER.encode(revokedText));

  const activeEntries = catalog.plugins.filter(
    (entry) => entry.status === "active",
  );
  for (const entry of activeEntries) {
    if (entry.localManifestPath === undefined) {
      throw new Error(
        `Active entry ${entry.id} is missing localManifestPath required for R2 manifest staging.`,
      );
    }
    const manifestAbsPath = resolve(repoRoot, entry.localManifestPath);
    if (!existsSync(manifestAbsPath)) {
      throw new Error(
        `Missing manifest for R2 staging: ${entry.localManifestPath}`,
      );
    }
    const manifestBytes = new Uint8Array(readFileSync(manifestAbsPath));
    const actualManifestSha = sha256Hex(manifestBytes);
    if (
      entry.manifest_sha256 !== undefined &&
      actualManifestSha !== entry.manifest_sha256
    ) {
      throw new Error(
        `Manifest SHA-256 mismatch during R2 staging for ${entry.id}: expected ${entry.manifest_sha256}, got ${actualManifestSha}`,
      );
    }
    emitted.set(
      `manifests/${formatManifestRelativePath(entry.id, entry.version)}`,
      manifestBytes,
    );

    const bundleRelativePath = formatBundleRelativePath(
      entry.id,
      entry.version,
    );
    const bundleAbsPath = resolve(bundlesDir, bundleRelativePath);
    if (!existsSync(bundleAbsPath)) {
      throw new Error(
        `Missing packed bundle for R2 staging: ${bundleRelativePath} (run pack-kvpkg.ts first).`,
      );
    }
    const bundleBytes = new Uint8Array(readFileSync(bundleAbsPath));
    const actualBundleSha = sha256Hex(bundleBytes);
    if (
      entry.bundle_sha256 !== undefined &&
      actualBundleSha !== entry.bundle_sha256
    ) {
      throw new Error(
        `Bundle SHA-256 mismatch during R2 staging for ${entry.id}: expected ${entry.bundle_sha256}, got ${actualBundleSha}`,
      );
    }
    emitted.set(`bundles/${bundleRelativePath}`, bundleBytes);
  }

  emitted.set("bundles/CHECKSUMS.sha256", TEXT_ENCODER.encode(checksumsText));
  const checksumMap = parseBundleChecksums(checksumsText);
  for (const [bundleRelPath, expectedSha] of checksumMap) {
    const bundleBytes = emitted.get(`bundles/${bundleRelPath}`);
    if (bundleBytes === undefined) {
      throw new Error(
        `CHECKSUMS.sha256 references missing staged bundle: ${bundleRelPath}`,
      );
    }
    const actualSha = sha256Hex(bundleBytes);
    if (actualSha !== expectedSha) {
      throw new Error(
        `Staged bundle CHECKSUMS.sha256 mismatch for ${bundleRelPath}: expected ${expectedSha}, got ${actualSha}`,
      );
    }
  }
  for (const entry of activeEntries) {
    const bundleRelativePath = formatBundleRelativePath(
      entry.id,
      entry.version,
    );
    if (!checksumMap.has(bundleRelativePath)) {
      throw new Error(
        `Missing staged bundle checksum for ${bundleRelativePath}.`,
      );
    }
  }

  for (const entry of catalog.plugins) {
    if (entry.manifestUrl !== undefined) {
      const expectedManifestUrl = formatCanonicalManifestUrl(
        entry.id,
        entry.version,
      );
      if (entry.manifestUrl !== expectedManifestUrl) {
        throw new Error(
          `Advertised manifestUrl for ${entry.id} must be canonical ${expectedManifestUrl}: ${entry.manifestUrl}`,
        );
      }
      const manifestRelPath = `manifests/${formatManifestRelativePath(entry.id, entry.version)}`;
      if (!emitted.has(manifestRelPath)) {
        throw new Error(
          `Advertised manifestUrl for ${entry.id} does not map to an emitted file: ${entry.manifestUrl}`,
        );
      }
    }
    if (entry.bundleUrl !== undefined) {
      const expectedBundleUrl = formatCanonicalBundleUrl(
        entry.id,
        entry.version,
      );
      if (entry.bundleUrl !== expectedBundleUrl) {
        throw new Error(
          `Advertised bundleUrl for ${entry.id} must be canonical ${expectedBundleUrl}: ${entry.bundleUrl}`,
        );
      }
      const bundleRelPath = `bundles/${formatBundleRelativePath(entry.id, entry.version)}`;
      if (!emitted.has(bundleRelPath)) {
        throw new Error(
          `Advertised bundleUrl for ${entry.id} does not map to an emitted file: ${entry.bundleUrl}`,
        );
      }
    }
  }

  const catalogBytes = emitted.get("catalog.v1.json") ?? new Uint8Array();
  const revokedBytes = emitted.get("revoked.json") ?? new Uint8Array();
  const catalogSha256 = sha256Hex(catalogBytes);
  const revokedSha256 = sha256Hex(revokedBytes);
  emitted.set(
    "catalog.v1.json.sha256",
    TEXT_ENCODER.encode(`${catalogSha256}  catalog.v1.json\n`),
  );
  emitted.set(
    "revoked.json.sha256",
    TEXT_ENCODER.encode(`${revokedSha256}  revoked.json\n`),
  );

  rmSync(outputDir, { recursive: true, force: true });
  mkdirSync(outputDir, { recursive: true });
  const stagedFiles: StagedR2File[] = [];
  for (const relativePath of [...emitted.keys()].sort(compareLexical)) {
    const bytes = emitted.get(relativePath) ?? new Uint8Array();
    const absolutePath = resolve(outputDir, relativePath);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, bytes);
    stagedFiles.push({
      relativePath,
      sha256: sha256Hex(bytes),
      byteLength: bytes.length,
    });
  }

  return {
    outputDir,
    stagedFiles,
    catalogSha256,
    revokedSha256,
  };
}

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dir, "..");
  const writeCatalog = process.argv.includes("--write-catalog");
  const stageR2 = process.argv.includes("--stage-r2");
  const result = packActiveRegistryBundles(repoRoot, {
    writeDist: true,
    writeCatalog,
  });
  for (const bundle of result.bundles) {
    console.log(
      `Packed ${bundle.relativePath} (${bundle.byteLength} bytes, sha256=${bundle.bundleSha256})`,
    );
  }
  if (writeCatalog) {
    console.log(
      "Updated registry/catalog.v1.json and registry/CHECKSUMS.sha256.",
    );
  }
  if (stageR2) {
    const staged = stageR2Distribution(repoRoot);
    console.log(
      `Staged ${staged.stagedFiles.length} R2 distribution files under ${staged.outputDir}.`,
    );
  }
}
