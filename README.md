# kveria-plugins

> Incubation repository (`v0.0.1`) in [Kveria](https://github.com/kvcs-labs/kveria) (`kvcs-labs/kveria-plugins`).

Official optional plugins, SHA-256 pinned plugin registry, automated capability-escalation PR triage, and Cloudflare R2 catalog distribution for the Kveria workbench.

## Overview

`kveria-plugins` decouples optional, heavy, or domain-specific integrations from the core Kveria monorepo (`https://github.com/kvcs-labs/kveria`) and the domain-agnostic [KVCS](https://github.com/kvcs-labs/kvcs) kernel.

This repository hosts:

- **JSON Schemas** (`schemas/`): Strict structural contracts for individual plugin manifests and catalog registry entries.
- **Registry Catalog & Revocations** (`registry/`): `catalog.v1.json` and `revoked.json` tracking active, planned, and revoked plugins.
- **Starter Template** (`templates/plugin-starter/`): Reference TypeScript starter showing Google JSDoc conventions and sandboxed `ctx.kvcs` / `ctx.fetch` capability guards.
- **Automated Verification & Publishing** (`scripts/verify-registry.ts`, `.github/workflows/`): Deterministic schema validation, immutable release URL and SHA-256 verification, capability-escalation diffing, and Cloudflare R2 artifact publishing.

## R2 Catalog Distribution

On pushes to `main` touching `registry/` or `plugins/` (and via manual `workflow_dispatch`), `.github/workflows/publish-catalog-r2.yml`:

1. Validates `registry/catalog.v1.json`, `registry/revoked.json`, and `templates/plugin-starter/manifest.json` in strict mode.
2. Emits deterministic distribution artifacts into `dist/r2/`, including `catalog.v1.json`, `revoked.json`, and their `.sha256` digests.
3. Publishes artifacts to Cloudflare R2 via `wrangler` when `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` secrets are configured (cleanly skipping with a workflow notice during private `v0.0.1` incubation when credentials are absent).

## PR Submission Rules

Every pull request modifying `registry/` is automatically evaluated by `.github/workflows/verify-registry-pr.yml`:

1. **Canonical IDs**: Plugin identifiers must use `owner.name` lowercase alphanumeric/hyphen syntax (for example, `official.mixu-narrative`).
2. **Immutable Pinning**: Active entries must reference `https://` immutable release URLs (no mutable branch archives or `http://`) and declare 64-character lowercase hex `bundle_sha256` and `manifest_sha256` digests.
3. **SPDX Licensing**: Every entry must declare a valid SPDX license identifier or expression.
4. **Capability-Escalation Gate**:
   - Version and checksum bumps that do not expand `capabilities`, `networkAllow`, `kind`, or `trustLevel` classify as `safe-update-auto-merge`.
   - Expanding `capabilities`, adding `networkAllow` hosts, or changing `kind` classifies as `capability-escalation-review` and applies the `capability-escalation` label for manual security review.
   - New plugins or transitions from `planned` to `active` classify as `new-plugin-review`.
5. **Zero Host Paths or Secrets**: Registry metadata, schemas, templates, and logs must never contain local filesystem paths or credentials.

## Local Verification

Install dependencies and run all quality gates with [Bun](https://bun.sh) and `just`:

```bash
bun install
just check
just codeql
```

Run the registry verifier directly:

```bash
bun run scripts/verify-registry.ts
```
