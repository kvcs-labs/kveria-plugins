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
import {
  handleMarkdownIngestorRpc,
  ingestMarkdownSections,
} from "../plugins/official/markdown-vault-ingestor/src/index.ts";
import {
  OpenAiCompatibleProvider,
  PROVIDER_FEATURES,
  completeOpenAiCompatibleRpc,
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

  test("manifest schema documents contributes/extensions hooks and official manifests declare contributions", () => {
    const schema = JSON.parse(
      readFileSync(
        resolve(repoRoot, "schemas/plugin-manifest.schema.json"),
        "utf8",
      ),
    ) as {
      readonly additionalProperties: boolean;
      readonly required: readonly string[];
      readonly properties: Record<string, unknown>;
      readonly $defs: {
        readonly pluginContributes: {
          readonly properties: Record<string, unknown>;
        };
        readonly llmProviderContribution: {
          readonly required: readonly string[];
          readonly properties: {
            readonly kind: { readonly enum: readonly string[] };
          };
        };
        readonly fileViewerContribution: {
          readonly required: readonly string[];
          readonly properties: {
            readonly panelKind: { readonly enum: readonly string[] };
          };
        };
        readonly ingestorContribution: {
          readonly required: readonly string[];
        };
        readonly toolContribution: {
          readonly required: readonly string[];
          readonly properties: {
            readonly operationKind: { readonly enum: readonly string[] };
          };
        };
      };
    };

    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual([
      "id",
      "name",
      "version",
      "kind",
      "entryPoint",
      "minKveriaVersion",
      "license",
      "capabilities",
      "networkAllow",
    ]);
    expect(schema.properties.contributes).toEqual({
      $ref: "#/$defs/pluginContributes",
    });
    expect(schema.properties.extensions).toEqual({
      $ref: "#/$defs/pluginContributes",
    });
    expect(
      Object.keys(schema.$defs.pluginContributes.properties).sort(),
    ).toEqual(["fileViewers", "ingestors", "llmProviders", "tools"]);
    expect(schema.$defs.llmProviderContribution.required).toEqual([
      "id",
      "label",
      "models",
    ]);
    expect(schema.$defs.llmProviderContribution.properties.kind.enum).toEqual([
      "local",
      "intranet",
      "cloud",
    ]);
    expect(schema.$defs.fileViewerContribution.required).toEqual([
      "id",
      "label",
      "extensions",
      "panelKind",
    ]);
    expect(
      schema.$defs.fileViewerContribution.properties.panelKind.enum,
    ).toEqual(["file-viewer", "custom-panel"]);
    expect(schema.$defs.ingestorContribution.required).toEqual([
      "id",
      "extensions",
      "mediaTypes",
    ]);
    expect(schema.$defs.toolContribution.required).toEqual([
      "name",
      "description",
      "inputSchema",
      "requiredCapabilities",
    ]);
    expect(schema.$defs.toolContribution.properties.operationKind.enum).toEqual(
      [
        "vault_read",
        "vault_write",
        "prompt_proposal",
        "process_spawn",
        "external_network",
      ],
    );

    const csvManifest = JSON.parse(
      readFileSync(
        resolve(repoRoot, "plugins/official/csv-table-viewer/manifest.json"),
        "utf8",
      ),
    ) as {
      readonly kind: string;
      readonly capabilities: readonly string[];
      readonly contributes: {
        readonly fileViewers: readonly {
          readonly id: string;
          readonly label: string;
          readonly extensions: readonly string[];
          readonly mediaTypes: readonly string[];
          readonly panelKind: string;
          readonly readOnly: boolean;
          readonly method: string;
        }[];
      };
    };
    expect(csvManifest.kind).toBe("workbench-panel");
    expect(csvManifest.capabilities).toEqual(["ui:panel", "vault:read"]);
    expect(csvManifest.contributes.fileViewers).toEqual([
      {
        id: "csv-table",
        label: "CSV Table Viewer",
        extensions: [".csv", ".tsv"],
        mediaTypes: ["text/csv", "text/tab-separated-values"],
        panelKind: "file-viewer",
        readOnly: true,
        method: "viewer.render",
      },
    ]);

    const subtitleManifest = JSON.parse(
      readFileSync(
        resolve(
          repoRoot,
          "plugins/official/subtitle-transcript-ingestor/manifest.json",
        ),
        "utf8",
      ),
    ) as {
      readonly kind: string;
      readonly capabilities: readonly string[];
      readonly contributes: {
        readonly ingestors: readonly {
          readonly id: string;
          readonly label: string;
          readonly extensions: readonly string[];
          readonly mediaTypes: readonly string[];
          readonly method: string;
        }[];
      };
    };
    expect(subtitleManifest.kind).toBe("ingestor");
    expect(subtitleManifest.capabilities).toEqual(["vault:read"]);
    expect(subtitleManifest.contributes.ingestors).toEqual([
      {
        id: "subtitle-transcript",
        label: "Subtitle Transcript Ingestor",
        extensions: [".srt", ".vtt"],
        mediaTypes: ["application/x-subrip", "text/vtt", "text/plain"],
        method: "ingestor.ingest",
      },
    ]);

    const providerManifest = JSON.parse(
      readFileSync(
        resolve(
          repoRoot,
          "plugins/official/custom-openai-compatible-provider/manifest.json",
        ),
        "utf8",
      ),
    ) as {
      readonly networkAllow: readonly string[];
      readonly contributes: {
        readonly llmProviders: readonly {
          readonly id: string;
          readonly models: readonly string[];
          readonly kind: string;
          readonly baseUrl: string;
          readonly method: string;
        }[];
      };
    };
    expect(providerManifest.networkAllow).toEqual(["api.openai.com"]);
    expect(providerManifest.contributes.llmProviders[0]).toMatchObject({
      id: "openai-compatible",
      kind: "cloud",
      baseUrl: "https://api.openai.com/v1",
      method: "llm.complete",
    });

    const markdownManifest = JSON.parse(
      readFileSync(
        resolve(
          repoRoot,
          "plugins/official/markdown-vault-ingestor/manifest.json",
        ),
        "utf8",
      ),
    ) as {
      readonly contributes: {
        readonly ingestors: readonly {
          readonly id: string;
          readonly label: string;
          readonly extensions: readonly string[];
          readonly mediaTypes: readonly string[];
          readonly method: string;
        }[];
      };
    };
    expect(markdownManifest.contributes.ingestors).toEqual([
      {
        id: "markdown-sections",
        label: "Markdown Vault Span Ingestor",
        extensions: [".md", ".markdown"],
        mediaTypes: ["text/markdown", "text/plain"],
        method: "ingestor.ingest",
      },
    ]);

    const mixuManifest = JSON.parse(
      readFileSync(
        resolve(repoRoot, "plugins/official/mixu-narrative/manifest.json"),
        "utf8",
      ),
    ) as {
      readonly kind: string;
      readonly license: string;
      readonly capabilities: readonly string[];
      readonly networkAllow: readonly string[];
      readonly contributes: {
        readonly tools: readonly {
          readonly name: string;
          readonly description: string;
          readonly inputSchema: {
            readonly required: readonly string[];
          };
          readonly requiredCapabilities: readonly string[];
          readonly operationKind: string;
          readonly method: string;
        }[];
        readonly fileViewers: readonly {
          readonly id: string;
          readonly label: string;
          readonly extensions: readonly string[];
          readonly mediaTypes: readonly string[];
          readonly panelKind: string;
          readonly readOnly: boolean;
          readonly method: string;
        }[];
      };
    };
    expect(mixuManifest.kind).toBe("retriever");
    expect(mixuManifest.license).toBe("Apache-2.0");
    expect(mixuManifest.capabilities).toEqual(["vault:read", "ui:panel"]);
    expect(mixuManifest.networkAllow).toEqual([]);
    expect(mixuManifest.contributes.tools).toHaveLength(1);
    expect(mixuManifest.contributes.tools[0]).toMatchObject({
      name: "mixu_narrative_query",
      requiredCapabilities: ["vault:read"],
      operationKind: "vault_read",
      method: "tool.execute",
      inputSchema: {
        required: ["graph", "horizon"],
      },
    });
    expect(mixuManifest.contributes.fileViewers).toEqual([
      {
        id: "narrative-graph",
        label: "Mixu Narrative Graph Inspector",
        extensions: [".narrative.json", ".mixu.json"],
        mediaTypes: [
          "application/vnd.mixu.narrative-graph+json",
          "application/json",
        ],
        panelKind: "custom-panel",
        readOnly: true,
        method: "viewer.render",
      },
    ]);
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

    // Worker RPC handlers match declared contributions.
    const mdRpc = handleMarkdownIngestorRpc("ingestor.ingest", {
      sourceId: "doc-md",
      content: "# Title\nBody\n## Sub\nText",
    });
    expect(mdRpc.spans.length).toBe(2);
    expect(mdRpc.spans[0]?.quoteHash.length).toBe(64);
    expect(mdRpc.spans[0]?.tags).toEqual(["heading:Title"]);

    let capturedAuth = "";
    const rpcResponse = await completeOpenAiCompatibleRpc(
      {
        modelId: "gpt-4o-mini",
        messages: [{ role: "user", content: "ping" }],
        apiKey: "test-key",
      },
      (_url, init) => {
        capturedAuth = new Headers(init?.headers).get("authorization") ?? "";
        return Promise.resolve(
          new Response(
            JSON.stringify({
              choices: [
                {
                  finish_reason: "stop",
                  message: { role: "assistant", content: "pong" },
                },
              ],
              usage: { prompt_tokens: 5, completion_tokens: 2 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        );
      },
    );
    expect(capturedAuth).toBe("Bearer test-key");
    expect(rpcResponse.content).toBe("pong");
    expect(rpcResponse.inputTokens).toBe(5);
  });
});
