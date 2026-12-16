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

Kveria's plugin host currently supports manifest `contributes` arrays for `llmProviders`, `fileViewers`, `ingestors`, and `tools`. This plugin implements its capability through those existing, supported contracts:

1. **Agent Chat tool `mixu_narrative_query`** (`contributes.tools`, `operationKind: "vault_read"`, required capability `vault:read`):
   - Available to the real Kveria Agent Chat tool loop after plugin activation and user consent.
   - Accepts a Mixu narrative graph (object or JSON string), a reader reveal `horizon`, and optional `charOffset`, `scopeId`, `query`, `kind`, and `limit`.
   - Returns a ranked, horizon-bounded projection containing visible entities, assertions, events, identity links, scopes, and reader overlays.
2. **Custom panel `narrative-graph`** (`contributes.fileViewers`, `panelKind: "custom-panel"`, `readOnly: true`, method `viewer.render`):
   - Opens `.narrative.json` and `.mixu.json` documents in the workbench.
   - The document is a JSON wrapper `{ "graph": { ... }, "horizon": 8, "charOffset": 200, "query": "...", "kind": "all", "limit": 20, "title": "..." }`.
   - Renders a sanitized Markdown projection report at the requested horizon using the same pure core as the tool.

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
- `ui:panel`: allows the read-only `narrative-graph` custom panel contribution.
- No outbound network, subprocess, PTY, or LLM calls are used. Graph input is processed locally inside the isolated `js-utility` worker.
- Extraction-side `notes` and forbidden JSON payload keys are never projected. Viewer output escapes Markdown/HTML metacharacters to avoid DOM XSS.
