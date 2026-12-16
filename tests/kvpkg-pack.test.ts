import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as zlib from "node:zlib";
import { describe, expect, test } from "bun:test";
import {
  formatBundleRelativePath,
  packActiveRegistryBundles,
  packKvpkgFromDirectory,
  packKvpkgFromEntries,
  parseBundleChecksums,
  validateTarEntryPath,
} from "../scripts/pack-kvpkg.ts";
import {
  verifyRegistryCatalog,
  type RegistryCatalog,
  type RevocationList,
} from "../scripts/verify-registry.ts";

function readNullTerminatedAscii(
  bytes: Uint8Array,
  start: number,
  end: number,
): string {
  let actualEnd = start;
  while (actualEnd < end && bytes[actualEnd] !== 0) {
    actualEnd += 1;
  }
  return new TextDecoder("utf-8").decode(bytes.subarray(start, actualEnd));
}

function listTarEntries(tarBytes: Uint8Array): {
  readonly path: string;
  readonly magic: string;
  readonly data: Uint8Array;
}[] {
  const entries: {
    readonly path: string;
    readonly magic: string;
    readonly data: Uint8Array;
  }[] = [];
  let offset = 0;

  while (offset + 512 <= tarBytes.length) {
    const header = tarBytes.subarray(offset, offset + 512);
    offset += 512;

    if (header.every((byte) => byte === 0)) {
      break;
    }

    const name = readNullTerminatedAscii(header, 0, 100);
    const prefix = readNullTerminatedAscii(header, 345, 500);
    const path = prefix.length > 0 ? `${prefix}/${name}` : name;
    const magic = readNullTerminatedAscii(header, 257, 263);
    const sizeOctal = readNullTerminatedAscii(header, 124, 136).trim();
    const size = sizeOctal.length > 0 ? Number.parseInt(sizeOctal, 8) : 0;
    const data = tarBytes.subarray(offset, offset + size);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    entries.push({ path, magic, data });
  }

  return entries;
}

describe("Deterministic .kvpkg Bundling & Pinning Verification", () => {
  const repoRoot = resolve(import.meta.dir, "..");
  const catalog = JSON.parse(
    readFileSync(resolve(repoRoot, "registry/catalog.v1.json"), "utf8"),
  ) as RegistryCatalog;
  const revoked = JSON.parse(
    readFileSync(resolve(repoRoot, "registry/revoked.json"), "utf8"),
  ) as RevocationList;
  const realChecksumsText = readFileSync(
    resolve(repoRoot, "registry/CHECKSUMS.sha256"),
    "utf8",
  );

  test("packs every active official plugin deterministically across repeated runs", () => {
    const activeEntries = catalog.plugins.filter(
      (entry) =>
        entry.status === "active" && entry.localManifestPath !== undefined,
    );
    expect(activeEntries.length).toBe(5);

    for (const entry of activeEntries) {
      const pluginDir = dirname(
        resolve(repoRoot, entry.localManifestPath ?? ""),
      );
      const first = packKvpkgFromDirectory(pluginDir);
      const second = packKvpkgFromDirectory(pluginDir);

      expect(first.bundleSha256).toBe(second.bundleSha256);
      expect(first.manifestSha256).toBe(second.manifestSha256);
      expect(Buffer.compare(first.bundleBytes, second.bundleBytes)).toBe(0);
      expect(first.bundleSha256).not.toBe(first.manifestSha256);
      expect(first.bundleSha256).toBe(entry.bundle_sha256 ?? "");
      expect(first.manifestSha256).toBe(entry.manifest_sha256 ?? "");
    }
  });

  test("produces valid gzip (1F 8B) and POSIX USTAR tar with manifest.json and CHECKSUMS.sha256", () => {
    const providerDir = resolve(
      repoRoot,
      "plugins/official/custom-openai-compatible-provider",
    );
    const packed = packKvpkgFromDirectory(providerDir);

    expect(packed.bundleBytes[0]).toBe(0x1f);
    expect(packed.bundleBytes[1]).toBe(0x8b);

    const gunzipped = new Uint8Array(zlib.gunzipSync(packed.bundleBytes));
    expect(gunzipped.length % 512).toBe(0);
    expect(
      gunzipped.subarray(gunzipped.length - 1024).every((byte) => byte === 0),
    ).toBe(true);

    const tarEntries = listTarEntries(gunzipped);
    expect(tarEntries.map((entry) => entry.path)).toEqual([
      "manifest.json",
      "CHECKSUMS.sha256",
      "src/index.ts",
    ]);
    for (const tarEntry of tarEntries) {
      expect(tarEntry.magic).toBe("ustar");
    }

    const innerChecksums = parseBundleChecksums(
      new TextDecoder("utf-8").decode(tarEntries[1]?.data),
    );
    const manifestDigest = createHash("sha256")
      .update(tarEntries[0]?.data ?? new Uint8Array())
      .digest("hex");
    const entryPointDigest = createHash("sha256")
      .update(tarEntries[2]?.data ?? new Uint8Array())
      .digest("hex");
    expect(innerChecksums.get("manifest.json")).toBe(manifestDigest);
    expect(innerChecksums.get("src/index.ts")).toBe(entryPointDigest);
  });

  test("detects tampered bundle_sha256, placeholder hash regression, and tampered CHECKSUMS.sha256", () => {
    expect(verifyRegistryCatalog(catalog, revoked, repoRoot)).toEqual([]);

    const tamperedBundleHash: RegistryCatalog = {
      ...catalog,
      plugins: catalog.plugins.map((entry) =>
        entry.id === "official.custom-openai-compatible-provider"
          ? { ...entry, bundle_sha256: "a".repeat(64) }
          : entry,
      ),
    };
    const bundleErrors = verifyRegistryCatalog(
      tamperedBundleHash,
      revoked,
      repoRoot,
    );
    expect(
      bundleErrors.some((msg) => msg.includes("Bundle SHA-256 mismatch")),
    ).toBe(true);

    const placeholderRegression: RegistryCatalog = {
      ...catalog,
      plugins: catalog.plugins.map((entry) =>
        entry.id === "official.markdown-vault-ingestor"
          ? { ...entry, bundle_sha256: entry.manifest_sha256 }
          : entry,
      ),
    };
    const placeholderErrors = verifyRegistryCatalog(
      placeholderRegression,
      revoked,
      repoRoot,
    );
    expect(placeholderErrors.some((msg) => msg.includes("placeholder"))).toBe(
      true,
    );

    const tamperedChecksumsText = realChecksumsText.replace(
      /[a-f0-9]{64}/,
      "b".repeat(64),
    );
    const checksumMismatchErrors = verifyRegistryCatalog(
      catalog,
      revoked,
      repoRoot,
      { checksumsText: tamperedChecksumsText },
    );
    expect(
      checksumMismatchErrors.some((msg) =>
        msg.includes("CHECKSUMS.sha256 mismatch"),
      ),
    ).toBe(true);

    const extraLineChecksums = `${realChecksumsText}${"c".repeat(64)}  official.rogue/0.0.1/official.rogue-0.0.1.kvpkg\n`;
    const extraLineErrors = verifyRegistryCatalog(catalog, revoked, repoRoot, {
      checksumsText: extraLineChecksums,
    });
    expect(
      extraLineErrors.some((msg) =>
        msg.includes("Unexpected entry in registry/CHECKSUMS.sha256"),
      ),
    ).toBe(true);

    const missingChecksumsErrors = verifyRegistryCatalog(
      catalog,
      revoked,
      repoRoot,
      { checksumsText: "" },
    );
    expect(
      missingChecksumsErrors.some((msg) =>
        msg.includes("Missing bundle checksum"),
      ),
    ).toBe(true);
  });

  test("rejects traversal paths and missing entryPoint during packing", () => {
    expect(() => validateTarEntryPath("../evil.ts")).toThrow();
    expect(() => validateTarEntryPath("/etc/passwd")).toThrow();
    expect(() => validateTarEntryPath("src\\index.ts")).toThrow();

    const manifestBytes = new TextEncoder().encode(
      JSON.stringify({
        id: "official.test-plugin",
        name: "Test Plugin",
        version: "0.0.1",
        kind: "ingestor",
        runtime: "js-utility",
        entryPoint: "src/missing.ts",
        minKveriaVersion: "0.0.1",
        license: "MIT",
        capabilities: ["vault:read"],
        networkAllow: [],
      }),
    );

    expect(() =>
      packKvpkgFromEntries([{ path: "manifest.json", data: manifestBytes }]),
    ).toThrow("missing from package entries");
  });

  test("packActiveRegistryBundles matches committed registry/CHECKSUMS.sha256", () => {
    const packed = packActiveRegistryBundles(repoRoot, {
      writeDist: false,
      writeCatalog: false,
    });
    expect(packed.checksumsText).toBe(realChecksumsText);
    expect(packed.bundles.map((bundle) => bundle.relativePath)).toEqual([
      formatBundleRelativePath("official.csv-table-viewer", "0.0.1"),
      formatBundleRelativePath(
        "official.custom-openai-compatible-provider",
        "0.0.1",
      ),
      formatBundleRelativePath("official.markdown-vault-ingestor", "0.0.1"),
      formatBundleRelativePath("official.mixu-narrative", "0.1.0"),
      formatBundleRelativePath(
        "official.subtitle-transcript-ingestor",
        "0.0.1",
      ),
    ]);
  });
});
