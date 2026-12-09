import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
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
  /** Optional outbound network allowlist for `network:outbound` plugins. */
  readonly networkAllow?: readonly string[];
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
}

/** Aggregate result emitted by `packActiveRegistryBundles`. */
export interface PackRegistryResult {
  /** Packed bundle records ordered by `relativePath`. */
  readonly bundles: readonly PackedBundleRecord[];
  /** Deterministic `CHECKSUMS.sha256` payload covering all packed bundles. */
  readonly checksumsText: string;
}

const TAR_BLOCK_SIZE = 512;
const MAX_USTAR_NAME_BYTES = 100;
const MAX_USTAR_PREFIX_BYTES = 155;
const MANIFEST_PATH = "manifest.json";
const CHECKSUMS_PATH = "CHECKSUMS.sha256";

const PLUGIN_ID_RE = /^[a-z0-9]+(\.[a-z0-9-]+){1,5}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(-[a-z0-9.-]+)?$/;
const WINDOWS_DRIVE_PREFIX_RE = /^[a-zA-Z]:/;
const BUNDLE_CHECKSUM_LINE_RE = /^([a-f0-9]{64}) {2}(.+)$/;

const VALID_KINDS = new Set([
  "provider",
  "ingestor",
  "retriever",
  "workbench-panel",
]);
const VALID_RUNTIMES = new Set(["js-utility", "wasm", "sidecar", "remote"]);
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

function parseAndValidateManifest(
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

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("manifest.json must be a JSON object.");
  }

  const record = parsed as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof record.id !== "string" || !PLUGIN_ID_RE.test(record.id)) {
    errors.push(`Invalid reverse-DNS plugin id: ${String(record.id)}`);
  }
  if (typeof record.name !== "string" || record.name.trim().length === 0) {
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

  if (record.platforms !== undefined && !isStringArray(record.platforms)) {
    errors.push("platforms must be an array of strings when present.");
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

  if (
    typeof record.license !== "string" ||
    record.license.trim().length === 0
  ) {
    errors.push("license must be a non-empty string.");
  }

  if (!isStringArray(record.capabilities)) {
    errors.push("capabilities must be an array of capability strings.");
  } else {
    const seenCaps = new Set<string>();
    for (const cap of record.capabilities) {
      if (!VALID_CAPABILITIES.has(cap)) {
        errors.push(`Unknown capability declared: ${cap}`);
      } else if (seenCaps.has(cap)) {
        errors.push(`Duplicate capability declared: ${cap}`);
      } else {
        seenCaps.add(cap);
      }
    }

    if (runtime === "sidecar" && !seenCaps.has("process:spawn")) {
      errors.push(
        'Sidecar runtime plugins must declare the "process:spawn" capability.',
      );
    }
    if (seenCaps.has("process:spawn") && runtime !== "sidecar") {
      const runtimeLabel =
        typeof runtime === "string" ? runtime : typeof runtime;
      errors.push(
        `Capability "process:spawn" is only permitted for "sidecar" runtime plugins (got "${runtimeLabel}").`,
      );
    }
    if (runtime === "remote") {
      if (!seenCaps.has("network:outbound")) {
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
    if (
      record.networkAllow !== undefined &&
      (!isStringArray(record.networkAllow) ||
        (record.networkAllow.length > 0 && !seenCaps.has("network:outbound")))
    ) {
      errors.push(
        'networkAllow must be a string array and requires the "network:outbound" capability.',
      );
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }

  return parsed as KvpkgManifestData;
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

  const manifest = parseAndValidateManifest(manifestEntry.data);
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

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dir, "..");
  const writeCatalog = process.argv.includes("--write-catalog");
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
}
