# Third-Party Notices

This file documents external packages and CI/CD tools used by `kveria-plugins`. Update this table in the same change whenever adding or upgrading a dependency.

## Development Dependencies

| Package    | Version  | License      | Purpose                                                         | Source                                     |
| :--------- | :------- | :----------- | :-------------------------------------------------------------- | :----------------------------------------- |
| `carryctx` | `0.12.0` | `Apache-2.0` | Local-first task, decision, and checkpoint lifecycle management | <https://github.com/Xuepoo/carryctx>       |
| `lefthook` | `2.3.2`  | `MIT`        | Git `commit-msg` and `pre-commit` hook orchestration            | <https://github.com/evilmartians/lefthook> |

## CI/CD Actions and External CLI Tools

| Tool / Action                             | License                     | Purpose                                                        | Source                                          |
| :---------------------------------------- | :-------------------------- | :------------------------------------------------------------- | :---------------------------------------------- |
| `Bun` (`oven-sh/setup-bun`)               | `MIT`                       | Runtime, formatter, type checker, linter, and test runner      | <https://github.com/oven-sh/bun>                |
| `just`                                    | `CC0-1.0`                   | Single-entry quality gate runner (`just check`, `just codeql`) | <https://github.com/casey/just>                 |
| `actionlint`                              | `MIT`                       | GitHub Actions workflow static linter                          | <https://github.com/rhysd/actionlint>           |
| `CodeQL` (`github/codeql-action`)         | `MIT` / GitHub CodeQL Terms | Static security analysis (`javascript-typescript`, `actions`)  | <https://github.com/github/codeql-action>       |
| `wrangler` (`cloudflare/wrangler-action`) | `Apache-2.0` / `MIT`        | Cloudflare R2 catalog artifact publishing                      | <https://github.com/cloudflare/wrangler-action> |
