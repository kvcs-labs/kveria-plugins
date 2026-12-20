import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  formatBundleRelativePath,
  formatCanonicalBundleUrl,
  formatCanonicalManifestUrl,
  isSafeOutboundHost,
  packKvpkgFromDirectory,
  parseAndValidateKvpkgManifest,
  parseBundleChecksums,
  resolveManifestContributions,
  type KvpkgManifestData,
} from "./pack-kvpkg.ts";

/** Registry entry contract stored inside `registry/catalog.v1.json`. */
export interface RegistryPluginEntry {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly kind: "provider" | "ingestor" | "retriever" | "workbench-panel";
  readonly runtime?: "js-utility" | "wasm" | "sidecar" | "remote";
  readonly platforms?: readonly string[];
  readonly status: "active" | "deprecated" | "planned";
  readonly trustLevel: "official" | "verified" | "community";
  readonly license: string;
  readonly capabilities: readonly string[];
  readonly networkAllow: readonly string[];
  readonly localManifestPath?: string;
  readonly manifestUrl?: string;
  readonly bundleUrl?: string;
  readonly manifest_sha256?: string;
  readonly bundle_sha256?: string;
  readonly contributions?: Readonly<Record<string, unknown>>;
}

/** Root catalog structure for `registry/catalog.v1.json`. */
export interface RegistryCatalog {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly plugins: readonly RegistryPluginEntry[];
}

/** Revoked plugin item inside `registry/revoked.json`. */
export interface RevocationEntry {
  readonly id: string;
  readonly version?: string;
  readonly bundle_sha256?: string;
  readonly reason: string;
}

/** Revocation list structure for `registry/revoked.json`. */
export interface RevocationList {
  readonly schemaVersion: 1;
  readonly revocations: readonly RevocationEntry[];
}

/** Classification result returned when comparing old and new catalog revisions. */
export type EscalationClassification =
  | "safe-update-auto-merge"
  | "capability-escalation-review"
  | "new-plugin-review";

/** Optional inputs overriding disk reads during `verifyRegistryCatalog` tests. */
export interface VerifyRegistryOptions {
  /** Optional raw UTF-8 `registry/CHECKSUMS.sha256` payload override. */
  readonly checksumsText?: string;
}

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,38}\.[a-z0-9][a-z0-9-]{0,62}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const MUTABLE_URL_SEGMENTS = [
  "/refs/heads/",
  "/archive/main",
  "/archive/master",
  "/blob/",
  "/raw/",
  "/latest/",
] as const;

const ALLOWED_CAPABILITIES = new Set([
  "vault:read",
  "vault:write",
  "llm:complete",
  "llm:embed",
  "network:outbound",
  "process:spawn",
  "pty:spawn",
  "ui:panel",
]);

const ALLOWED_RUNTIMES = new Set(["js-utility", "wasm", "sidecar", "remote"]);

function isImmutableHttpsUrl(rawUrl: string): boolean {
  if (!rawUrl.startsWith("https://")) {
    return false;
  }
  return !MUTABLE_URL_SEGMENTS.some((segment) => rawUrl.includes(segment));
}

const ALLOWED_CATALOG_ROOT_KEYS = new Set([
  "schemaVersion",
  "generatedAt",
  "plugins",
]);
const ALLOWED_CATALOG_ENTRY_KEYS = new Set([
  "id",
  "name",
  "version",
  "kind",
  "runtime",
  "platforms",
  "status",
  "trustLevel",
  "license",
  "capabilities",
  "networkAllow",
  "localManifestPath",
  "manifestUrl",
  "bundleUrl",
  "manifest_sha256",
  "bundle_sha256",
  "contributions",
]);
const CONTRIBUTION_CATEGORIES = new Set([
  "llmProviders",
  "fileViewers",
  "ingestors",
  "tools",
  "canvasNodes",
]);

function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map(
      (key) => `${JSON.stringify(key)}:${canonicalJsonStringify(record[key])}`,
    )
    .join(",")}}`;
}

function stringArraysEqualAsSets(
  left: readonly string[],
  right: readonly string[],
): boolean {
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  if (sortedLeft.length !== sortedRight.length) {
    return false;
  }
  return sortedLeft.every((value, index) => value === sortedRight[index]);
}

function normalizeCatalogContributions(
  raw: unknown,
  entryId: string,
  errors: string[],
): Readonly<Record<string, readonly unknown[]>> {
  const normalized: Record<string, readonly unknown[]> = {};
  if (raw === undefined) {
    return normalized;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    errors.push(`Catalog entry ${entryId} contributions must be an object.`);
    return normalized;
  }
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!CONTRIBUTION_CATEGORIES.has(key)) {
      errors.push(
        `Catalog entry ${entryId} contributions contains unknown category: ${key}`,
      );
      continue;
    }
    if (!Array.isArray(value)) {
      errors.push(
        `Catalog entry ${entryId} contributions.${key} must be an array.`,
      );
      continue;
    }
    if (value.length > 0) {
      normalized[key] = value;
    }
  }
  return normalized;
}

function verifyManifestCatalogParity(
  entry: RegistryPluginEntry,
  manifest: KvpkgManifestData,
  catalogContributions: Readonly<Record<string, readonly unknown[]>>,
  errors: string[],
): void {
  if (manifest.kind !== entry.kind) {
    errors.push(
      `Manifest kind mismatch for ${entry.id}: catalog=${entry.kind}, manifest=${manifest.kind}`,
    );
  }
  const catalogRuntime = entry.runtime ?? "js-utility";
  const manifestRuntime = manifest.runtime ?? "js-utility";
  if (manifestRuntime !== catalogRuntime) {
    errors.push(
      `Manifest runtime mismatch for ${entry.id}: catalog=${catalogRuntime}, manifest=${manifestRuntime}`,
    );
  }
  if (manifest.license !== entry.license) {
    errors.push(
      `Manifest license mismatch for ${entry.id}: catalog=${entry.license}, manifest=${manifest.license}`,
    );
  }
  if (!Array.isArray(entry.capabilities)) {
    errors.push(`Catalog entry ${entry.id} missing capabilities array.`);
  } else if (
    !stringArraysEqualAsSets(manifest.capabilities, entry.capabilities)
  ) {
    errors.push(
      `Manifest capabilities mismatch for ${entry.id}: catalog=${JSON.stringify(entry.capabilities)}, manifest=${JSON.stringify(manifest.capabilities)}`,
    );
  }
  if (!Array.isArray(entry.networkAllow)) {
    errors.push(`Catalog entry ${entry.id} missing networkAllow array.`);
  } else if (
    !stringArraysEqualAsSets(manifest.networkAllow, entry.networkAllow)
  ) {
    errors.push(
      `Manifest networkAllow mismatch for ${entry.id}: catalog=${JSON.stringify(entry.networkAllow)}, manifest=${JSON.stringify(manifest.networkAllow)}`,
    );
  }
  const catalogPlatforms = entry.platforms ?? [];
  const manifestPlatforms = manifest.platforms ?? [];
  if (!stringArraysEqualAsSets(catalogPlatforms, manifestPlatforms)) {
    errors.push(
      `Manifest platforms mismatch for ${entry.id}: catalog=${JSON.stringify(catalogPlatforms)}, manifest=${JSON.stringify(manifestPlatforms)}`,
    );
  }
  const manifestContributions = resolveManifestContributions(manifest);
  if (
    canonicalJsonStringify(catalogContributions) !==
    canonicalJsonStringify(manifestContributions)
  ) {
    errors.push(
      `Manifest contributions mismatch for ${entry.id}: catalog=${canonicalJsonStringify(catalogContributions)}, manifest=${canonicalJsonStringify(manifestContributions)}`,
    );
  }
}

/**
 * Classifies catalog mutations between `baseCatalog` and `headCatalog` to enforce
 * manual review on capability escalation or new plugin onboarding.
 *
 * Time Complexity: O(P), where P is the total plugin count across catalogs.
 * Space Complexity: O(P).
 *
 * @param baseCatalog Previous catalog snapshot on base branch.
 * @param headCatalog Proposed catalog snapshot in PR branch.
 * @returns Deterministic PR triage classification label.
 */
export function classifyCapabilityDiff(
  baseCatalog: RegistryCatalog,
  headCatalog: RegistryCatalog,
): EscalationClassification {
  const baseById = new Map(baseCatalog.plugins.map((p) => [p.id, p]));
  let hasEscalation = false;

  for (const next of headCatalog.plugins) {
    const prev = baseById.get(next.id);
    if (prev === undefined) {
      return "new-plugin-review";
    }
    if (prev.status === "planned" && next.status === "active") {
      return "new-plugin-review";
    }
    if (
      prev.kind !== next.kind ||
      prev.trustLevel !== next.trustLevel ||
      (prev.runtime ?? "js-utility") !== (next.runtime ?? "js-utility")
    ) {
      hasEscalation = true;
    }
    const prevCaps = new Set(prev.capabilities);
    if (next.capabilities.some((cap) => !prevCaps.has(cap))) {
      hasEscalation = true;
    }
    const prevHosts = new Set(prev.networkAllow);
    if (next.networkAllow.some((host) => !prevHosts.has(host))) {
      hasEscalation = true;
    }
  }

  return hasEscalation
    ? "capability-escalation-review"
    : "safe-update-auto-merge";
}

/**
 * Validates all structural, SHA-256 pinning, deterministic `.kvpkg` bundle hash,
 * `CHECKSUMS.sha256`, revocation, network allowlist, and path-hygiene invariants
 * on a plugin registry catalog.
 *
 * @param catalog Parsed `catalog.v1.json` object.
 * @param revoked Parsed `revoked.json` object.
 * @param repoRoot Repository root directory used to verify `localManifestPath` digests and bundles.
 * @param options Optional overrides such as in-memory `CHECKSUMS.sha256` text for testing.
 * @returns List of validation errors (empty array indicates strict pass).
 */
export function verifyRegistryCatalog(
  catalog: RegistryCatalog,
  revoked: RevocationList,
  repoRoot: string,
  options?: VerifyRegistryOptions,
): string[] {
  const errors: string[] = [];
  if (catalog.schemaVersion !== 1) {
    errors.push(
      `Unsupported catalog schemaVersion: ${String(catalog.schemaVersion)}`,
    );
  }
  for (const key of Object.keys(catalog)) {
    if (!ALLOWED_CATALOG_ROOT_KEYS.has(key)) {
      errors.push(`Catalog contains unknown root property: ${key}`);
    }
  }

  const checksumsPath = resolve(repoRoot, "registry/CHECKSUMS.sha256");
  let checksumMap: Map<string, string> | undefined;
  let checksumLoadError: string | undefined;
  if (options?.checksumsText !== undefined) {
    try {
      checksumMap = parseBundleChecksums(options.checksumsText);
    } catch (error) {
      checksumLoadError =
        error instanceof Error ? error.message : String(error);
    }
  } else if (existsSync(checksumsPath)) {
    try {
      checksumMap = parseBundleChecksums(readFileSync(checksumsPath, "utf8"));
    } catch (error) {
      checksumLoadError =
        error instanceof Error ? error.message : String(error);
    }
  } else {
    checksumLoadError = "Missing registry/CHECKSUMS.sha256.";
  }

  let reportedChecksumLoadError = false;
  const matchedChecksumPaths = new Set<string>();
  let verifiedActiveLocalCount = 0;

  const seenIds = new Set<string>();
  for (const entry of catalog.plugins) {
    for (const key of Object.keys(entry)) {
      if (!ALLOWED_CATALOG_ENTRY_KEYS.has(key)) {
        errors.push(
          `Catalog entry ${entry.id} contains unknown property: ${key}`,
        );
      }
    }
    const catalogContributions = normalizeCatalogContributions(
      entry.contributions,
      entry.id,
      errors,
    );
    if (!ID_PATTERN.test(entry.id)) {
      errors.push(`Invalid plugin id: ${entry.id}`);
    } else if (seenIds.has(entry.id)) {
      errors.push(`Duplicate plugin id: ${entry.id}`);
    } else {
      seenIds.add(entry.id);
    }

    if (entry.license.trim().length === 0) {
      errors.push(`Plugin ${entry.id} missing SPDX license.`);
    }

    for (const cap of entry.capabilities) {
      if (!ALLOWED_CAPABILITIES.has(cap)) {
        errors.push(`Plugin ${entry.id} declares unknown capability: ${cap}`);
      }
    }

    if (entry.runtime !== undefined && !ALLOWED_RUNTIMES.has(entry.runtime)) {
      errors.push(
        `Plugin ${entry.id} declares unknown runtime: ${entry.runtime}`,
      );
    }

    for (const host of entry.networkAllow) {
      if (!isSafeOutboundHost(host)) {
        errors.push(
          `Plugin ${entry.id} uses unsafe networkAllow host: ${host}`,
        );
      }
    }

    for (const rev of revoked.revocations) {
      const idMatch = rev.id === entry.id;
      const versionMatch =
        rev.version === undefined || rev.version === entry.version;
      const hashMatch =
        rev.bundle_sha256 !== undefined &&
        rev.bundle_sha256 === entry.bundle_sha256;
      if ((idMatch && versionMatch) || hashMatch) {
        errors.push(
          `Plugin ${entry.id}@${entry.version} matches revocation list.`,
        );
      }
    }

    if (entry.status === "planned") {
      if (
        entry.manifest_sha256 !== undefined ||
        entry.bundle_sha256 !== undefined ||
        entry.manifestUrl !== undefined ||
        entry.bundleUrl !== undefined
      ) {
        errors.push(
          `Planned entry ${entry.id} must not publish URLs or SHA-256 digests yet.`,
        );
      }
      continue;
    }

    if (entry.manifestUrl === undefined || entry.bundleUrl === undefined) {
      errors.push(
        `Active entry ${entry.id} must declare immutable https:// manifestUrl and bundleUrl.`,
      );
    } else {
      const expectedManifestUrl = formatCanonicalManifestUrl(
        entry.id,
        entry.version,
      );
      const expectedBundleUrl = formatCanonicalBundleUrl(
        entry.id,
        entry.version,
      );
      if (
        !isImmutableHttpsUrl(entry.manifestUrl) ||
        entry.manifestUrl !== expectedManifestUrl
      ) {
        errors.push(
          `Active entry ${entry.id} manifestUrl must use canonical immutable URL ${expectedManifestUrl}: ${entry.manifestUrl}`,
        );
      }
      if (
        !isImmutableHttpsUrl(entry.bundleUrl) ||
        entry.bundleUrl !== expectedBundleUrl
      ) {
        errors.push(
          `Active entry ${entry.id} bundleUrl must use canonical immutable .kvpkg URL ${expectedBundleUrl}: ${entry.bundleUrl}`,
        );
      }
    }

    if (
      entry.manifest_sha256 === undefined ||
      !SHA256_PATTERN.test(entry.manifest_sha256) ||
      entry.bundle_sha256 === undefined ||
      !SHA256_PATTERN.test(entry.bundle_sha256)
    ) {
      errors.push(`Active entry ${entry.id} missing 64-hex SHA-256 digests.`);
    } else if (entry.bundle_sha256 === entry.manifest_sha256) {
      errors.push(
        `Active entry ${entry.id} bundle_sha256 must not equal manifest_sha256 placeholder.`,
      );
    }

    if (entry.localManifestPath !== undefined) {
      const resolvedManifest = resolve(repoRoot, entry.localManifestPath);
      if (!existsSync(resolvedManifest)) {
        errors.push(
          `Missing localManifestPath for ${entry.id}: ${entry.localManifestPath}`,
        );
      } else {
        const manifestRawBytes = new Uint8Array(readFileSync(resolvedManifest));
        if (entry.manifest_sha256 !== undefined) {
          const actualSha = createHash("sha256")
            .update(manifestRawBytes)
            .digest("hex");
          if (actualSha !== entry.manifest_sha256) {
            errors.push(
              `Manifest SHA-256 mismatch for ${entry.id}: expected ${entry.manifest_sha256}, got ${actualSha}`,
            );
          }
        }

        let validatedManifest: KvpkgManifestData | undefined;
        try {
          validatedManifest = parseAndValidateKvpkgManifest(manifestRawBytes);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          errors.push(`Invalid manifest for ${entry.id}: ${message}`);
        }
        if (validatedManifest !== undefined) {
          verifyManifestCatalogParity(
            entry,
            validatedManifest,
            catalogContributions,
            errors,
          );
        }

        if (entry.status === "active") {
          verifiedActiveLocalCount += 1;
          try {
            const packed = packKvpkgFromDirectory(dirname(resolvedManifest));
            if (packed.manifest.id !== entry.id) {
              errors.push(
                `Packed manifest id mismatch for ${entry.id}: got ${packed.manifest.id}`,
              );
            }
            if (packed.manifest.version !== entry.version) {
              errors.push(
                `Packed manifest version mismatch for ${entry.id}: expected ${entry.version}, got ${packed.manifest.version}`,
              );
            }
            if (
              entry.bundle_sha256 !== undefined &&
              packed.bundleSha256 !== entry.bundle_sha256
            ) {
              errors.push(
                `Bundle SHA-256 mismatch for ${entry.id}: expected ${entry.bundle_sha256}, got ${packed.bundleSha256}`,
              );
            }

            const relBundlePath = formatBundleRelativePath(
              entry.id,
              entry.version,
            );
            if (checksumMap === undefined) {
              if (!reportedChecksumLoadError) {
                errors.push(
                  checksumLoadError ?? "Missing registry/CHECKSUMS.sha256.",
                );
                reportedChecksumLoadError = true;
              }
            } else {
              const recordedBundleSha = checksumMap.get(relBundlePath);
              if (recordedBundleSha === undefined) {
                errors.push(
                  `Missing bundle checksum in registry/CHECKSUMS.sha256 for ${relBundlePath}`,
                );
              } else {
                if (recordedBundleSha !== packed.bundleSha256) {
                  errors.push(
                    `CHECKSUMS.sha256 mismatch for ${relBundlePath}: expected ${packed.bundleSha256}, got ${recordedBundleSha}`,
                  );
                } else if (
                  entry.bundle_sha256 !== undefined &&
                  recordedBundleSha !== entry.bundle_sha256
                ) {
                  errors.push(
                    `CHECKSUMS.sha256 differs from catalog bundle_sha256 for ${relBundlePath}: catalog ${entry.bundle_sha256}, checksums ${recordedBundleSha}`,
                  );
                }
                matchedChecksumPaths.add(relBundlePath);
              }
            }
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            errors.push(
              `Failed deterministic .kvpkg build for ${entry.id}: ${message}`,
            );
          }
        }
      }
    }
  }

  if (checksumMap !== undefined && verifiedActiveLocalCount > 0) {
    for (const listedPath of checksumMap.keys()) {
      if (!matchedChecksumPaths.has(listedPath)) {
        errors.push(
          `Unexpected entry in registry/CHECKSUMS.sha256: ${listedPath}`,
        );
      }
    }
  }

  return errors;
}

interface RegistryCliOptions {
  readonly diff: boolean;
  readonly baseCatalogPath?: string;
  readonly headCatalogPath?: string;
  readonly classificationFile?: string;
}

function parseRegistryCliArgs(argv: readonly string[]): RegistryCliOptions {
  let diff = false;
  let baseCatalogPath: string | undefined;
  let headCatalogPath: string | undefined;
  let classificationFile: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--diff") {
      diff = true;
      continue;
    }
    if (
      arg === "--base-catalog" ||
      arg === "--base" ||
      arg === "--head-catalog" ||
      arg === "--head" ||
      arg === "--classification-file"
    ) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`Missing value for ${arg}`);
      }
      index += 1;
      if (arg === "--base-catalog" || arg === "--base") {
        baseCatalogPath = value;
      } else if (arg === "--head-catalog" || arg === "--head") {
        headCatalogPath = value;
      } else {
        classificationFile = value;
      }
      continue;
    }
    throw new Error(`Unknown argument: ${String(arg)}`);
  }
  return { diff, baseCatalogPath, headCatalogPath, classificationFile };
}

function loadCatalogForDiff(path: string): RegistryCatalog {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read catalog ${path}: ${message}`, {
      cause: error,
    });
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed) ||
    !Array.isArray((parsed as Record<string, unknown>).plugins)
  ) {
    throw new Error(`Invalid catalog JSON structure: ${path}`);
  }
  return parsed as RegistryCatalog;
}

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dir, "..");
  let cliOptions: RegistryCliOptions;
  try {
    cliOptions = parseRegistryCliArgs(process.argv.slice(2));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`ERROR: ${message}`);
    process.exit(1);
  }

  if (cliOptions.diff) {
    if (cliOptions.baseCatalogPath === undefined) {
      console.error(
        "ERROR: --diff requires --base-catalog <path> to the base branch catalog.v1.json.",
      );
      process.exit(1);
    }
    let baseCatalog: RegistryCatalog;
    let headCatalog: RegistryCatalog;
    try {
      baseCatalog = loadCatalogForDiff(cliOptions.baseCatalogPath);
      headCatalog = loadCatalogForDiff(
        cliOptions.headCatalogPath ??
          resolve(repoRoot, "registry/catalog.v1.json"),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`ERROR: ${message}`);
      process.exit(1);
    }
    const classification = classifyCapabilityDiff(baseCatalog, headCatalog);
    if (cliOptions.classificationFile !== undefined) {
      mkdirSync(dirname(cliOptions.classificationFile), { recursive: true });
      writeFileSync(
        cliOptions.classificationFile,
        `${classification}\n`,
        "utf8",
      );
    }
    console.log(`Registry diff classification: ${classification}`);
    if (classification === "capability-escalation-review") {
      console.error(
        "ERROR: Capability escalation requires manual security review (capability-escalation label).",
      );
      process.exit(2);
    }
    if (classification === "new-plugin-review") {
      console.error(
        "ERROR: New plugin or planned-to-active activation requires manual review (new-plugin-review label).",
      );
      process.exit(3);
    }
  } else {
    const catalog = JSON.parse(
      readFileSync(resolve(repoRoot, "registry/catalog.v1.json"), "utf8"),
    ) as RegistryCatalog;
    const revoked = JSON.parse(
      readFileSync(resolve(repoRoot, "registry/revoked.json"), "utf8"),
    ) as RevocationList;

    const errors = verifyRegistryCatalog(catalog, revoked, repoRoot);
    if (errors.length > 0) {
      for (const err of errors) {
        console.error(`ERROR: ${err}`);
      }
      process.exit(1);
    }
    console.log(
      `Verified ${catalog.plugins.length} registry entries cleanly with strict SHA-256 pins.`,
    );
  }
}
