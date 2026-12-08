# kveria-plugins Agent Guide

## Scope

This repository (`https://github.com/kvcs-labs/kveria-plugins`) is the official plugin registry, schema authority, starter template host, and Cloudflare R2 catalog publisher for Kveria (`https://github.com/kvcs-labs/kveria`).

## Non-Negotiable Registry Rules

1. **Plugin IDs (`owner.name`)**: Every plugin ID must match `^[a-z0-9][a-z0-9-]{0,38}\.[a-z0-9][a-z0-9-]{0,62}$`. Duplicate IDs in `registry/catalog.v1.json` are rejected.
2. **SHA-256 Immutable Pinning**:
   - Every `active` or `deprecated` plugin release must pin exact 64-character lowercase hexadecimal `bundle_sha256` and `manifest_sha256` digests alongside immutable `https://` release URLs (`bundleUrl`, `manifestUrl`).
   - Mutable URLs (`/refs/heads/`, `/archive/main`, `/archive/master`, `/blob/`, `/raw/`, `/latest/`) and non-HTTPS URLs are rejected.
   - Entries in `"status": "planned"` state must never invent release checksums or release URLs.
3. **Revocation Integrity**: `registry/revoked.json` is append-only. Any `active` catalog entry matching a revoked plugin ID (globally or by version) or revoked `bundle_sha256` fails verification.
4. **Capability-Escalation Gate**:
   - Every PR modifying `registry/` runs `bun run scripts/verify-registry.ts --diff`.
   - Expanding `capabilities`, adding hosts to `networkAllow`, or changing `kind` triggers `capability-escalation-review` (`capability-escalation` label) and blocks auto-merge.
   - `networkAllow` must never contain wildcards (`*`), `http://` URLs, or private/loopback IP literals.
5. **Zero Host Paths or Secrets**: Never commit local machine paths, usernames, hostnames, API tokens, or R2 bucket credentials. Derive runtime paths and credentials solely from environment variables and GitHub Actions secrets.
6. **English & Google JS/TS Style Guide**:
   - All code, identifiers, JSDoc comments, Markdown documentation, and commit subjects must be in English.
   - Every exported interface, type, constant, class, and function must include complete JSDoc (`@param`, `@returns`, `@throws`). No `TODO` placeholders.

## Toolchain & Verification Gates

- Pure Bun (`>= 1.4.6`) configured via `bunfig.toml` and `tsconfig.json`.
- `just check` is the single mandatory verification gate (`fmt-check`, `typecheck`, `lint`, `test`, `verify`, `lint-ci`).
- `just codeql` runs local GitHub CodeQL (`javascript-typescript`) analysis and enforces zero `error`-level SARIF findings.
- Git hooks are managed by `lefthook` (`just hooks-install`).
- Commit subjects must follow `[KVP-<num>] <type>(<scope>): <description>` (or `<type>(<scope>): <description>`).
