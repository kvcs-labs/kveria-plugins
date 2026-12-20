# Mixu Narrative Domain Profile (`official.mixu-narrative`)

Official Kveria plugin implementing a deterministic Mixu Narrative Knowledge Engineering (NKE) reading-horizon projector for structured narrative graphs. It is designed for mystery and multi-layered fiction where reveal order, epistemic status, scopes, and spoiler boundaries matter.

- **Plugin ID:** `official.mixu-narrative`
- **Version:** `0.1.0`
- **Kind:** `retriever`
- **Runtime:** `js-utility`
- **License:** Apache-2.0
- **Capabilities:** `vault:read`, `ui:panel`
- **Network:** none (`networkAllow: []`)

## Supported Kveria Surface

Kveria's plugin host supports manifest `contributes` arrays for `llmProviders`, `fileViewers`, `ingestors`, `tools`, and `canvasNodes`. This plugin implements its capability through those domain-agnostic contracts without adding narrative-specific code to Kveria core:

1. **Agent Chat tool `mixu_narrative_query`** (`contributes.tools`, `operationKind: "vault_read"`, required capability `vault:read`):
   - Available to the real Kveria Agent Chat tool loop after plugin activation and user consent.
   - Accepts a Mixu narrative graph (object or JSON string), a reader reveal `horizon`, and optional `charOffset`, `scopeId`, `query`, `kind`, and `limit`.
   - Returns a ranked, horizon-bounded projection containing visible entities, assertions, events, identity links, scopes, and reader overlays.
2. **Linked Canvas projection `narrative-graph`** (`contributes.fileViewers`, `panelKind: "canvas-projection"`, `readOnly: true`, `projection: { "method": "canvas.project", "timeoutMs": 10000, "maxPayloadBytes": 4194304 }`):
   - Opens `.narrative.json` and `.mixu.json` documents in the workbench as a spoiler-safe `.kvcanvas` schema v2 linked Canvas.
   - The source document is a JSON wrapper `{ "graph": { ... }, "horizon": 8, "charOffset": 200, "scopeId": "...", "query": "...", "kind": "all", "limit": 20, "title": "..." }`; a bare narrative graph object is also accepted when `horizon` is supplied through bounded projection `params`.
   - The worker implements the host `canvas.project` RPC with `{ viewerId, source, params }` returning only `{ document, warnings? }`; the host owns linked-view binding metadata (`kveria.linkedView` is never emitted by this plugin).
   - The legacy sanitized Markdown `viewer.render` worker handler remains available for backward-compatible direct RPC calls and tests, but the manifest advertises the Canvas projection viewer.
3. **Declarative Canvas node types `mixu.scope`, `mixu.entity`, `mixu.assertion`, `mixu.event`, `mixu.overlay`** (`contributes.canvasNodes`):
   - Declared with English and `zh-CN` labels, typed read-only config fields, safe default data, declarative `key-value` renderers, markdown/svg/png/json/html export capabilities, Agent metadata, style defaults, and deterministic layout hints.
   - No plugin `trusted` renderer, raw HTML/CSS/JS, network capability, or executable migration is declared.

## Narrative Canvas Projection

`canvas.project` parses the wrapper (or a bare graph with a `horizon` param), accepts bounded `params` overrides for `horizon` (`>= 0`), `charOffset` (`>= 0`), `scopeId`, `query` (`<= 512` chars), `kind`, and `limit` (`1..100`), and ignores unknown params with an advisory warning. Input source text is capped at 2,000,000 UTF-16 characters and 4 MiB decoded bytes. It runs the same `normalizeNarrativeGraph` and `projectNarrativeGraph` pipeline as the tool and legacy viewer, so horizon gating, right-endpoint gating, identity collapse, alias isolation, retroactive transitions, inference pruning, scope isolation, evidence policies, and overlay visibility are identical.

The emitted `.kvcanvas` document has deterministic `format: "kveria.canvas"`, `schemaVersion: 2`, id `mixu-narrative-canvas`, default layers (`layer-background`, `layer-default`, `layer-foreground`), empty `resources` and `strokes`, and safe `extensions["kveria.actorWorld"]`. Visible projection items map deterministically to nodes:

- **Visible scope** -> `mixu.scope` card inside a built-in `group` frame (children use `parentId` and deterministic grid positions).
- **Visible entity** -> `mixu.entity` card with only visible display names in `names` and the visible resolved identity.
- **Visible assertion** -> `mixu.assertion` card with effective/initial status, visible attribution, visible qualifier summary, evidence summary, and visible transition list.
- **Visible event** -> `mixu.event` card with visible participants, story time, and visible evidence identifiers.
- **Visible reader overlay** -> `mixu.overlay` card with a sanitized payload summary.
- **Visible assertion evidence** -> built-in `evidence` card carrying only policy-permitted excerpt text and citation text; no fabricated Vault resource reference is created because publication locators are not Vault paths.
- **Edges** connect subject entity -> assertion, assertion -> object entity, evidence -> assertion, event -> visible participant entity, identity link between visible entity endpoints, and overlay -> visible target node. Edges never reference missing, hidden, or filtered-out nodes.

### Interactive Controls and Limitations

A built-in `control` node with `extensions["kveria.actor"]` schema v1 exposes up to 32 declarative controls targeting only emitted node/group ids: `group.toggle` and `camera.focus` per visible scope frame, plus `node.toggle` for projected evidence cards. Controls cannot edit the source graph, mutate narrative records, execute scripts, or request host actions beyond the closed Canvas actor action union.

- Changing `horizon`, `charOffset`, `scopeId`, `query`, `kind`, or `limit` requires the host to re-project the source document with new bounded `params`; controls only show/hide/focus already projected nodes.
- `canvas.project` returns at most `NARRATIVE_CANVAS_MAX_NODES = 200` nodes (groups, cards, evidence, controls) and `NARRATIVE_CANVAS_MAX_EDGES = 240` edges under Canvas limits, with deterministic advisory warnings on truncation. Projection item counts follow the wrapper/tool limit (default 20, max 100); set `limit: 100` in the document for a full visible slice.
- Identity links whose endpoints are outside the projected node slice, and overlays whose visible targets are absent from the slice, are skipped with a warning rather than inventing nodes.
- Output is deterministic: no wall-clock time, randomness, host paths, or hidden-record counts are serialized. Only schema v1 graph records, visible aliases, and policy-permitted excerpts can appear in node data, edge labels, controls, or warnings.

The host does not yet expose a dedicated retriever extension hook or Stage-1 QCCE candidate-seed contract. This plugin therefore does not pretend to add a vector store or bypass QCCE. It exposes a grounded, pure domain projection that Agent Chat can invoke and that users can inspect in a read-only panel. Host enforcement of the six-layer capability lattice, `SourceRef` confinement, and Vault permissions still applies around every invocation.

## Domain Contract

The plugin consumes the frozen Mixu narrative graph v1 concepts (snake_case record fields aligned with `mixu-contracts`):

- **Records:** `entities`, `entity_names`, `evidence_anchors`, `assertions`, `assertion_transitions`, `identity_links`, `events`, `scopes`, and optional `user_overlays`, plus optional `work_id` and `edition_id`.
- **Dual timeline:** `first_reveal`/`reveal_ordinal` disclosure order (`r`) plus partial `story_time` (`EXACT`, `INTERVAL`, `RELATIVE`, `UNKNOWN`, `DISPUTED`).
- **Epistemic statuses:** `OBSERVED`, `CLAIMED`, `INFERRED`, `CORROBORATED`, `CONTRADICTED`, `RETRACTED`, `UNRESOLVED`.
- **Scopes:** `main`, `inner`, `ref`, `loop`, `world`, `theory`, `strand`, `case` with optional parent scopes and cross-scope records. Records without `scope_id` default to `scope:main`.
- **Identity links:** `CANDIDATE`, `SUPPORTED`, `CONFIRMED`, optional `relation` (`SAME_AS`/`DISTINCT`), `epistemic_status`, and hypothesis frames (`frame_id`/`hypothesis_frame`).
- **Qualifiers:** `story_time`, `diegetic_layer`, `hypothesis_frame`, `loop_epoch`, `episode_id`, `generation_era`, `pov_entity_id`, `storyline`, `doc_id`.
- **Evidence grounding:** assertions require an `evidence_anchor_id`; anchors carry an edition-bound locator and an `excerpt_policy` (`LOCATOR_ONLY`, `BOUNDED_QUOTE`, `PUBLIC_DOMAIN_QUOTE`). Excerpts are never emitted for `LOCATOR_ONLY` anchors and are capped at 600 characters.

## Projection Semantics

All filtering and projection are pure, deterministic, and independent of wall-clock time:

- **Monotonic horizon (`P-SPOILER-01`):** records are visible only when their reveal ordinal is `<= horizon`.
- **Boundary right-endpoint gating (`INV-7`):** when `charOffset` is provided at the boundary ordinal, records with `reveal_char_end` stay hidden until `reveal_char_end <= charOffset`.
- **Omission (`P-SPOILER-02`):** hidden records, names, participants, transitions, evidence anchors, and overlays are omitted rather than masked; result counts refer only to visible matches.
- **Delayed identity (`P-SPOILER-03`, `INV-3`):** only revealed `CONFIRMED`/`OBSERVED`, unframed, non-`DISTINCT` links collapse identity clusters; the earliest visible entity is the cluster root. Claimed, inferred, framed, candidate, supported, and distinct links stay non-collapsing.
- **Retroactive protection (`P-SPOILER-04`):** transitions apply only when revealed at or before the horizon; earlier snapshots keep their earlier status.
- **Inference barrier (`P-SPOILER-05`):** assertions with `premise_refs` are pruned if a known premise record is hidden, or if a visible premise assertion is `CONTRADICTED` or `RETRACTED` at the horizon.
- **Alias isolation (`INV-6`):** each name has its own reveal bound; a late alias never backflows into an earlier projection. The visible display name prefers a visible canonical name and otherwise falls back to the earliest visible name.
- **Scope isolation:** records in unrevealed scopes, scopes with missing/unrevealed parents, and hidden scope-filter queries are omitted.
- **Grounded references:** assertions, names, events with evidence IDs, identity links with evidence IDs, and overlays referencing hidden objects are omitted if their grounding or referenced entities are not visible.
- **Reader overlays:** `FROM_CREATION` overlays appear from `created_at_reveal`; `ALWAYS` overlays appear at historical horizons only when their target object is already visible.

## Tool Usage

Example Agent Chat tool input:

```json
{
  "graph": {
    "graph_schema_version": 1,
    "work_id": "work_demo",
    "edition_id": "edition_demo_en_1",
    "scopes": [
      {
        "scope_id": "scope:main",
        "scope_kind": "main",
        "label": "Main Plot",
        "first_reveal": 0,
        "status": "active"
      }
    ],
    "entities": [
      {
        "entity_id": "e_maid",
        "entity_type": "PERSON",
        "first_reveal": 1,
        "canonical_name_id": "n_maid"
      }
    ],
    "entity_names": [
      {
        "name_id": "n_maid",
        "entity_id": "e_maid",
        "display_text": "Maid",
        "first_reveal": 1,
        "name_kind": "CANONICAL"
      }
    ],
    "evidence_anchors": [
      {
        "evidence_id": "ev_claim",
        "reveal_ordinal": 2,
        "locator": {
          "href": "text/ch02.xhtml",
          "type": "application/xhtml+xml",
          "title": "Chapter 2"
        },
        "excerpt_policy": "BOUNDED_QUOTE",
        "excerpt": "Maid said she was in the kitchen."
      }
    ],
    "assertions": [
      {
        "assertion_id": "a_claim",
        "subject_id": "e_maid",
        "predicate": "was_in",
        "object_ref": { "literal": "kitchen" },
        "attribution": { "kind": "WITNESS_CLAIM", "speaker_id": "e_maid" },
        "first_reveal": 2,
        "evidence_anchor_id": "ev_claim",
        "epistemic_status": "CLAIMED",
        "scope_id": "scope:main"
      }
    ],
    "assertion_transitions": [
      {
        "transition_id": "tr_retract",
        "assertion_id": "a_claim",
        "reveal_ordinal": 8,
        "status": "RETRACTED",
        "evidence_anchor_id": "ev_retract"
      }
    ]
  },
  "horizon": 5,
  "query": "Maid",
  "limit": 20
}
```

At `horizon: 5` the claim is returned as `CLAIMED` without the later retraction. At `horizon: 8` the same assertion is returned as `RETRACTED` with its visible transition history, while future records remain absent.

## Permissions and Privacy

- `vault:read`: allows read-only invocation through Kveria's capability lattice; the plugin never writes Vault files or requests `vault:write`.
- `ui:panel`: allows the read-only `narrative-graph` Canvas projection viewer and declared `mixu.*` Canvas nodes.
- No outbound network, subprocess, PTY, or LLM calls are used. Graph input is processed locally inside the isolated `js-utility` worker.
- Extraction-side `notes`, hidden/future records, unrevealed names/aliases, hidden evidence/excerpts, hidden overlays, and forbidden JSON payload keys are never projected into Canvas nodes, edges, controls, or warnings.
- Canvas output sanitizes control characters and HTML/URI markup (`<script>`, `javascript:`, `vbscript:`, `data:text/html`) in text fields, escapes angle brackets, truncates bounded fields, and never echoes host absolute source paths in errors or output; only a sanitized basename may seed a default title.
- Legacy viewer output escapes Markdown/HTML metacharacters to avoid DOM XSS. Canvas projection output is validated host-side against `.kvcanvas` schema v2 and linked-view payload limits.
