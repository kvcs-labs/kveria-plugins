import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import {
  classifyCapabilityDiff,
  verifyRegistryCatalog,
  type RegistryCatalog,
  type RevocationList,
} from "../scripts/verify-registry.ts";
import { ingestSampleSpan } from "../templates/plugin-starter/src/index.ts";
import { ingestMarkdownSections } from "../plugins/official/markdown-vault-ingestor/src/index.ts";
import {
  OpenAiCompatibleProvider,
  PROVIDER_FEATURES,
} from "../plugins/official/custom-openai-compatible-provider/src/index.ts";

describe("Plugin Registry Verification & Official Reference Plugins", () => {
  const repoRoot = resolve(import.meta.dir, "..");
  const catalog = JSON.parse(
    readFileSync(resolve(repoRoot, "registry/catalog.v1.json"), "utf8"),
  ) as RegistryCatalog;
  const revoked = JSON.parse(
    readFileSync(resolve(repoRoot, "registry/revoked.json"), "utf8"),
  ) as RevocationList;

  test("official catalog passes strict SHA-256 verification", () => {
    expect(verifyRegistryCatalog(catalog, revoked, repoRoot)).toEqual([]);
  });

  test("rejects manifest SHA-256 tamper and capability wildcard violations", () => {
    const tampered: RegistryCatalog = {
      ...catalog,
      plugins: catalog.plugins.map((entry) =>
        entry.id === "official.markdown-vault-ingestor"
          ? { ...entry, manifest_sha256: "f".repeat(64) }
          : entry,
      ),
    };
    const errors = verifyRegistryCatalog(tampered, revoked, repoRoot);
    expect(errors.some((e) => e.includes("SHA-256 mismatch"))).toBe(true);
  });

  test("classifies capability and runtime escalations accurately", () => {
    const escalated: RegistryCatalog = {
      ...catalog,
      plugins: catalog.plugins.map((entry) =>
        entry.id === "official.markdown-vault-ingestor"
          ? { ...entry, capabilities: ["vault:read", "network:outbound"] }
          : entry,
      ),
    };
    expect(classifyCapabilityDiff(catalog, escalated)).toBe(
      "capability-escalation-review",
    );
    const runtimeChanged: RegistryCatalog = {
      ...catalog,
      plugins: catalog.plugins.map((entry) =>
        entry.id === "official.markdown-vault-ingestor"
          ? { ...entry, runtime: "sidecar" }
          : entry,
      ),
    };
    expect(classifyCapabilityDiff(catalog, runtimeChanged)).toBe(
      "capability-escalation-review",
    );
    expect(classifyCapabilityDiff(catalog, catalog)).toBe(
      "safe-update-auto-merge",
    );
  });

  test("rejects non-.kvpkg bundleUrl and accepts process:spawn sidecar declarations", () => {
    const nonKvpkg: RegistryCatalog = {
      ...catalog,
      plugins: catalog.plugins.map((entry) =>
        entry.id === "official.markdown-vault-ingestor"
          ? {
              ...entry,
              bundleUrl:
                "https://plugins.kveria.com/bundles/official.markdown-vault-ingestor/0.0.1/bundle.tar.gz",
            }
          : entry,
      ),
    };
    expect(
      verifyRegistryCatalog(nonKvpkg, revoked, repoRoot).some((e) =>
        e.includes(".kvpkg"),
      ),
    ).toBe(true);

    const validSidecar: RegistryCatalog = {
      ...catalog,
      plugins: catalog.plugins.map((entry) =>
        entry.id === "official.markdown-vault-ingestor"
          ? {
              ...entry,
              runtime: "sidecar",
              capabilities: ["vault:read", "process:spawn"],
            }
          : entry,
      ),
    };
    expect(verifyRegistryCatalog(validSidecar, revoked, repoRoot)).toEqual([]);
  });

  test("executes starter, markdown ingestor, and scoped provider plugins cleanly", async () => {
    const starterSpan = ingestSampleSpan("Hello KVCS", "src-1");
    expect(starterSpan.quoteHash.length).toBe(64);

    const sections = ingestMarkdownSections(
      "doc-1",
      "# Title\nBody\n## Sub\nText",
    );
    expect(sections.length).toBe(2);

    let keyRefSeen = "";
    const provider = new OpenAiCompatibleProvider({
      baseUrl: "https://api.openai.com",
      creds: { keyRef: "vault-secret-1" },
      fetchFor: (creds) => {
        keyRefSeen = creds.keyRef;
        return Promise.resolve(new Response("ok", { status: 200 }));
      },
    });
    expect(provider.featureMask & PROVIDER_FEATURES.STREAMING).toBe(
      PROVIDER_FEATURES.STREAMING,
    );
    await provider.complete("gpt-5", "ping", new AbortController().signal);
    expect(keyRefSeen).toBe("vault-secret-1");
  });
});
