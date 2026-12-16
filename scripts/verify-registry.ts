import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  formatBundleRelativePath,
  packKvpkgFromDirectory,
  parseBundleChecksums,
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

function isSafeOutboundHost(hostRule: string): boolean {
  if (
    hostRule.length === 0 ||
    hostRule.includes("://") ||
    hostRule.includes("*") ||
    /\s/.test(hostRule)
  ) {
    return false;
  }
  const colonIdx = hostRule.lastIndexOf(":");
  const hostPart = colonIdx === -1 ? hostRule : hostRule.slice(0, colonIdx);
  if (colonIdx !== -1) {
    const portStr = hostRule.slice(colonIdx + 1);
    if (!/^\d{1,5}$/.test(portStr)) {
      return false;
    }
    const port = Number.parseInt(portStr, 10);
    if (port < 1 || port > 65_535) {
      return false;
    }
  }
  if (
    hostPart.toLowerCase() === "localhost" ||
    /^127\./.test(hostPart) ||
    /^10\./.test(hostPart) ||
    /^192\.168\./.test(hostPart) ||
    /^169\.254\./.test(hostPart) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostPart) ||
    hostPart === "0.0.0.0" ||
    hostPart === "::1"
  ) {
    return false;
  }
  return /^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)(\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/.test(
    hostPart,
  );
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

    if (
      entry.manifestUrl === undefined ||
      !isImmutableHttpsUrl(entry.manifestUrl) ||
      entry.bundleUrl === undefined ||
      !isImmutableHttpsUrl(entry.bundleUrl)
    ) {
      errors.push(
        `Active entry ${entry.id} must declare immutable https:// manifestUrl and bundleUrl.`,
      );
    } else if (!entry.bundleUrl.endsWith(".kvpkg")) {
      errors.push(
        `Active entry ${entry.id} bundleUrl must reference a unified .kvpkg archive: ${entry.bundleUrl}`,
      );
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
        if (entry.manifest_sha256 !== undefined) {
          const raw = readFileSync(resolvedManifest, "utf8");
          const actualSha = createHash("sha256")
            .update(raw, "utf8")
            .digest("hex");
          if (actualSha !== entry.manifest_sha256) {
            errors.push(
              `Manifest SHA-256 mismatch for ${entry.id}: expected ${entry.manifest_sha256}, got ${actualSha}`,
            );
          }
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

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dir, "..");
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
