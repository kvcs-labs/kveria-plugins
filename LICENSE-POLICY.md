# License Policy

## Incubation Status

`kveria-plugins` is currently in private `v0.0.1` incubation under `https://github.com/kvcs-labs/kveria-plugins`. Public open-source distribution is planned for `v0.1.0` after internal verification completes.

## Registry Metadata, Schemas, and Tooling

All repository governance files, JSON schemas (`schemas/`), registry metadata (`registry/`), verification scripts (`scripts/`), tests (`tests/`), and the starter template (`templates/plugin-starter/`) are licensed under the **MIT License**.

```text
MIT License

Copyright (c) 2026 kvcs-labs

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Individual Plugin Licenses

Each plugin listed in `registry/catalog.v1.json` (and each plugin `manifest.json`) is distributed under its own declared **SPDX license identifier or expression** (for example, `MIT` or `Apache-2.0`).

- Registry inclusion requires an explicit, non-empty `license` field matching standard SPDX identifiers.
- Plugins retain their independent copyright notices and license terms; listing a plugin in `registry/catalog.v1.json` does not relicense that plugin under the registry metadata license.
