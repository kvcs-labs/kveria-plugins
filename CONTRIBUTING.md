# Contributing to Kveria Plugins

Thank you for contributing to `kvcs-labs/kveria-plugins`.

## Before You Start

1. Read [`AGENTS.md`](AGENTS.md) and the Plugin SDK specifications in [`kveria-docs`](https://github.com/kvcs-labs/kveria-docs).
2. Ensure every submitted plugin declares an explicit SPDX `license` identifier, valid reverse-DNS `id`, relative `entryPoint`, and minimal `capabilities`.
3. Update `THIRD-PARTY.md` whenever adding runtime dependencies.

## Language, Style, and Verification

- Write all manifests, code, comments, commit messages, and documentation in English.
- Use the pure Bun toolchain (`bun fmt`, `bun check`, `bun lint`, `bun test`) and run `just hooks-install` to enable local Git hooks.
- Run all quality and security gates before opening a PR:

```bash
bun install --frozen-lockfile
just check
just codeql
gitleaks git --verbose --redact --config .gitleaks.toml .
```

## Commit and Pull Request Process

- Follow the conventional commit format checked by `just commit-check`: `[KVP-N] type(scope): summary` (or `type(scope): summary`).
- Sign off commits (`git commit -s`) under the Developer Certificate of Origin.
- Reference the related issue with `Closes #<number>`, and clearly explain any `capabilities` or `networkAllow` additions.

## Security and Licensing

- Report security concerns privately via [`SECURITY.md`](SECURITY.md).
- Registry metadata, schemas, scripts, tests, and templates are licensed under [`LICENSE`](LICENSE) (`MIT`). Individual plugins remain licensed under their own declared SPDX identifiers.
