# Security Policy

## Reporting a Vulnerability

Report security vulnerabilities or malicious registry submissions privately via GitHub Security Advisories at <https://github.com/kvcs-labs/kveria-plugins/security/advisories/new>. Do not disclose active exploits, compromised tokens, or unpatched plugin supply-chain issues in public issues.

## Scope

`kveria-plugins` hosts official plugins, the SHA-256 pinned plugin registry (`registry/catalog.v1.json`), revocation lists (`registry/revoked.json`), and verification automation. Security-critical invariants include:

- **Manifest & Bundle Pinning**: Every active registry entry must match verified SHA-256 `manifest_sha256` and `bundle_sha256` digests.
- **Capability Escalation Review**: Changes requesting new `capabilities` or `networkAllow` origins trigger explicit security review (`capability-escalation`).
- **Least-Privilege Plugins**: Providers must route HTTP calls through `ScopedFetchFn` without accessing raw API keys, and ingestors must stay within declared Vault permissions.

## Non-Negotiables

- No API keys, publishing tokens (R2/npm), or personal filesystem paths in commits, manifests, tests, or logs (enforced by Gitleaks).
- Rotate exposed secrets immediately before rewriting or removing history.
