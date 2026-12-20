import { Buffer } from "node:buffer";
import { parentPort, type MessagePort } from "node:worker_threads";

/** Canonical contributed Agent Chat tool name for the Mixu narrative profile. */
export const MIXU_NARRATIVE_TOOL_NAME = "mixu_narrative_query";

/** Canonical contributed custom-panel viewer identifier for narrative graph documents. */
export const MIXU_NARRATIVE_VIEWER_ID = "narrative-graph";

/** Default number of projected narrative records returned by a tool query. */
export const NARRATIVE_DEFAULT_LIMIT = 20;

/** Hard ceiling on projected narrative records returned by a tool query. */
export const NARRATIVE_MAX_LIMIT = 100;

/** Default narrative scope identifier when a record omits `scope_id`. */
export const NARRATIVE_DEFAULT_SCOPE_ID = "scope:main";

/** Maximum query string length accepted by `mixu_narrative_query`. */
export const NARRATIVE_MAX_QUERY_CHARS = 512;

/** Maximum UTF-16 character length parsed from a viewer file preview. */
export const NARRATIVE_MAX_VIEWER_SOURCE_CHARS = 2_000_000;

/** Maximum excerpt characters exposed from a quote-permitting evidence anchor. */
export const NARRATIVE_MAX_EVIDENCE_EXCERPT_CHARS = 600;

/** Epistemic states recognized by Mixu narrative assertions and transitions. */
export type NarrativeEpistemicStatus =
  | "OBSERVED"
  | "CLAIMED"
  | "INFERRED"
  | "CORROBORATED"
  | "CONTRADICTED"
  | "RETRACTED"
  | "UNRESOLVED";

/** Entity types from the frozen Mixu narrative graph v1 contract and ADR-043 alignment. */
export type NarrativeEntityType =
  | "PERSON"
  | "PERSONA"
  | "LOCATION"
  | "ORGANIZATION"
  | "OBJECT"
  | "TEXT_WORK"
  | "MOTIF";

/** Surface name categories attached to a narrative entity with their own reveal bound. */
export type NarrativeNameKind =
  "CANONICAL" | "ALIAS" | "HONORIFIC" | "PSEUDONYM" | "DESCRIPTION" | "TITLE";

/** Attribution classes describing how an assertion entered the narrative record. */
export type NarrativeAttributionKind =
  | "OBSERVATION"
  | "NARRATOR"
  | "WITNESS_CLAIM"
  | "READER_INFERENCE"
  | "LATER_CONFIRMATION";

/** Canonical narrative scope categories from Mixu KVCS construction. */
export type NarrativeScopeKind =
  "main" | "inner" | "ref" | "loop" | "world" | "theory" | "strand" | "case";

/** Lifecycle status of a narrative scope. */
export type NarrativeScopeStatus =
  "active" | "popped" | "merged" | "refuted" | "open";

/** Confidence class carried by identity links. */
export type NarrativeIdentityLinkKind = "CANDIDATE" | "SUPPORTED" | "CONFIRMED";

/** Explicit relation carried by an identity edge when provided. */
export type NarrativeIdentityRelation = "SAME_AS" | "DISTINCT";

/** Diegetic layers aligned with Mixu Additive v1 ADR-043 qualifier semantics. */
export type NarrativeDiegeticLayer =
  | "OUTER_REALITY"
  | "INNER_WORK"
  | "META_FRAME"
  | "FOLKLORE_REFERENCE"
  | "REFERENCE_TEXT";

/** Evidence quotation policy attached to a grounded evidence anchor. */
export type NarrativeExcerptPolicy =
  "LOCATOR_ONLY" | "BOUNDED_QUOTE" | "PUBLIC_DOMAIN_QUOTE";

/** Partial story-world time model preserving uncertainty and relative statements. */
export interface NarrativeStoryTime {
  /** Temporal representation kind. */
  readonly kind: "EXACT" | "INTERVAL" | "RELATIVE" | "UNKNOWN" | "DISPUTED";
  /** Optional earliest bound expression. */
  readonly earliest?: string;
  /** Optional latest bound expression. */
  readonly latest?: string;
  /** Optional relative or descriptive expression. */
  readonly expression?: string;
  /** Optional certainty qualifier. */
  readonly certainty?: "CERTAIN" | "PROBABLE" | "UNCERTAIN";
}

/** Edition-bound locator used by Mixu evidence anchors. */
export interface NarrativeRevealLocator {
  /** Resource path inside the publication. */
  readonly href: string;
  /** Readium locator type or media type. */
  readonly type: string;
  /** Optional chapter or resource title. */
  readonly title?: string;
  /** Optional relative progression in `[0, 1]`. */
  readonly progression?: number;
  /** Optional relative publication progression in `[0, 1]`. */
  readonly total_progression?: number;
  /** Optional bounded preceding context. */
  readonly text_before?: string;
  /** Optional bounded following context. */
  readonly text_after?: string;
}

/** Grounded Mixu evidence anchor with source locator and quotation policy. */
export interface NarrativeEvidenceAnchor {
  /** Stable evidence identifier referenced by assertions, names, links, and events. */
  readonly evidence_id: string;
  /** Reveal ordinal at which this anchor becomes visible. */
  readonly reveal_ordinal: number;
  /** Optional character offset right-endpoint bound inside the reveal window. */
  readonly reveal_char_end?: number;
  /** Edition-bound locator for the supporting source segment. */
  readonly locator: NarrativeRevealLocator;
  /** Optional SHA-256 source hash. */
  readonly source_hash?: string;
  /** Rights-aware quotation policy. */
  readonly excerpt_policy: NarrativeExcerptPolicy;
  /** Optional bounded source excerpt when permitted by policy. */
  readonly excerpt?: string;
}

/** Narrative entity shell carrying immutable identity and reveal ordinal. */
export interface NarrativeEntity {
  /** Stable entity identifier. */
  readonly entity_id: string;
  /** Entity category. */
  readonly entity_type: NarrativeEntityType;
  /** Earliest reveal ordinal at which the entity may appear. */
  readonly first_reveal: number;
  /** Optional character offset right-endpoint bound inside the reveal window. */
  readonly reveal_char_end?: number;
  /** Optional canonical visible name identifier. */
  readonly canonical_name_id?: string;
  /** Optional narrative scope identifier (defaults to `scope:main`). */
  readonly scope_id?: string;
  /** Extraction-side notes that are never projected to readers. */
  readonly notes?: string;
}

/** Display name or alias with its own reveal boundary (INV-6). */
export interface NarrativeEntityName {
  /** Stable name identifier. */
  readonly name_id: string;
  /** Owning entity identifier. */
  readonly entity_id: string;
  /** Human-visible name text. */
  readonly display_text: string;
  /** Earliest reveal ordinal for this surface name. */
  readonly first_reveal: number;
  /** Optional character offset right-endpoint bound inside the reveal window. */
  readonly reveal_char_end?: number;
  /** Surface name category. */
  readonly name_kind: NarrativeNameKind;
  /** Optional grounding evidence anchor identifier. */
  readonly evidence_anchor_id?: string;
}

/** Object reference for a narrative assertion, either an entity or literal value. */
export interface NarrativeObjectRef {
  /** Referenced entity identifier (exclusive with `literal`). */
  readonly entity_id?: string;
  /** Literal object value (exclusive with `entity_id`). */
  readonly literal?: string;
  /** Optional literal unit (for example `minute` or `meter`). */
  readonly unit?: string;
}

/** Attribution record describing who or what asserted a proposition. */
export interface NarrativeAttribution {
  /** Attribution source class. */
  readonly kind: NarrativeAttributionKind;
  /** Optional visible speaker entity identifier. */
  readonly speaker_id?: string;
  /** Optional context anchor identifier. */
  readonly context_anchor_id?: string;
}

/** Canonical narrative qualifier fields preserved on projected assertions. */
export interface NarrativeQualifier {
  /** Optional story-world time expression. */
  readonly story_time?: string;
  /** Optional diegetic layer classification. */
  readonly diegetic_layer?: NarrativeDiegeticLayer;
  /** Optional hypothesis frame identifier. */
  readonly hypothesis_frame?: string;
  /** Optional non-negative loop epoch index. */
  readonly loop_epoch?: number;
  /** Optional episodic case identifier. */
  readonly episode_id?: string;
  /** Optional generation era label. */
  readonly generation_era?: string;
  /** Optional point-of-view entity identifier. */
  readonly pov_entity_id?: string;
  /** Optional parallel same-reality strand or POV label. */
  readonly storyline?: string;
  /** Optional document-frame identifier. */
  readonly doc_id?: string;
}

/** Assertion record with attribution, evidence grounding, and reveal bounds. */
export interface NarrativeAssertion {
  /** Stable assertion identifier. */
  readonly assertion_id: string;
  /** Subject entity identifier. */
  readonly subject_id: string;
  /** Predicate name. */
  readonly predicate: string;
  /** Entity or literal object reference. */
  readonly object_ref: NarrativeObjectRef;
  /** Optional structured qualifiers. */
  readonly qualifier?: NarrativeQualifier;
  /** Attribution metadata. */
  readonly attribution: NarrativeAttribution;
  /** Earliest reveal ordinal for this assertion. */
  readonly first_reveal: number;
  /** Optional character offset right-endpoint bound inside the reveal window. */
  readonly reveal_char_end?: number;
  /** Required grounded evidence anchor identifier. */
  readonly evidence_anchor_id: string;
  /** Initial epistemic status before later transitions. */
  readonly epistemic_status: NarrativeEpistemicStatus;
  /** Optional uncalibrated extraction confidence in `[0, 1]`. */
  readonly extraction_confidence?: number;
  /** Optional narrative scope identifier (defaults to `scope:main`). */
  readonly scope_id?: string;
  /** Optional premise record identifiers used by inferences. */
  readonly premise_refs?: readonly string[];
}

/** Append-only epistemic transition attached to a narrative assertion. */
export interface NarrativeAssertionTransition {
  /** Stable transition identifier. */
  readonly transition_id: string;
  /** Target assertion identifier. */
  readonly assertion_id: string;
  /** Reveal ordinal at which the status change becomes visible. */
  readonly reveal_ordinal: number;
  /** Optional character offset right-endpoint bound inside the reveal window. */
  readonly reveal_char_end?: number;
  /** New epistemic status. */
  readonly status: NarrativeEpistemicStatus;
  /** Optional grounding evidence anchor identifier. */
  readonly evidence_anchor_id?: string;
  /** Optional human-readable transition reason. */
  readonly reason?: string;
}

/** Reveal-scoped identity link between two visible narrative entities. */
export interface NarrativeIdentityLink {
  /** Stable link identifier. */
  readonly link_id: string;
  /** Pair of linked entity identifiers. */
  readonly entity_ids: readonly [string, string];
  /** Link confidence class. */
  readonly kind: NarrativeIdentityLinkKind;
  /** Earliest reveal ordinal for this identity link. */
  readonly first_reveal: number;
  /** Optional character offset right-endpoint bound inside the reveal window. */
  readonly reveal_char_end?: number;
  /** Optional grounding evidence anchor identifier. */
  readonly evidence_anchor_id?: string;
  /** Optional epistemic status; omitted legacy links default to `OBSERVED`. */
  readonly epistemic_status?: NarrativeEpistemicStatus;
  /** Optional explicit relation kind (`SAME_AS` or `DISTINCT`). */
  readonly relation?: NarrativeIdentityRelation;
  /** Optional hypothesis frame identifier preventing unconditional collapse. */
  readonly frame_id?: string;
  /** Optional hypothesis frame alias preventing unconditional collapse. */
  readonly hypothesis_frame?: string;
  /** Optional narrative scope identifier. */
  readonly scope_id?: string;
}

/** Narrative event carrying story-world time independent of reveal order. */
export interface NarrativeEvent {
  /** Stable event identifier. */
  readonly event_id: string;
  /** Event category. */
  readonly event_type:
    | "SCENE"
    | "DISCOVERY"
    | "TESTIMONY"
    | "DEATH"
    | "ARRIVAL"
    | "DEPARTURE"
    | "OTHER";
  /** Earliest reveal ordinal for this event. */
  readonly first_reveal: number;
  /** Optional character offset right-endpoint bound inside the reveal window. */
  readonly reveal_char_end?: number;
  /** Optional participant entity identifiers. */
  readonly participant_ids?: readonly string[];
  /** Optional partial story-world time. */
  readonly story_time?: NarrativeStoryTime;
  /** Optional grounding evidence anchor identifiers. */
  readonly evidence_anchor_ids?: readonly string[];
  /** Optional narrative scope identifier. */
  readonly scope_id?: string;
}

/** Isolated narrative scope namespace (for example main plot, inner work, loop, or theory). */
export interface NarrativeScope {
  /** Stable scope identifier (for example `scope:main`). */
  readonly scope_id: string;
  /** Scope category. */
  readonly scope_kind: NarrativeScopeKind;
  /** Human-readable scope label. */
  readonly label: string;
  /** Earliest reveal ordinal at which this scope becomes visible. */
  readonly first_reveal: number;
  /** Optional character offset right-endpoint bound inside the reveal window. */
  readonly reveal_char_end?: number;
  /** Optional parent scope identifier. */
  readonly parent_scope_id?: string;
  /** Scope lifecycle status. */
  readonly status: NarrativeScopeStatus;
}

/** Private reader annotation referencing stable visible graph identifiers. */
export interface NarrativeUserOverlay {
  /** Stable overlay identifier. */
  readonly overlay_id: string;
  /** Target object category. */
  readonly object_type: "ENTITY" | "ASSERTION" | "EVENT" | "EDGE";
  /** Target object identifier. */
  readonly object_id: string;
  /** Audit timestamp (never used for reveal ordering). */
  readonly created_at: string;
  /** Reveal ordinal at which the reader created this overlay. */
  readonly created_at_reveal: number;
  /** Overlay category. */
  readonly kind: "COLOR" | "ALIAS" | "NOTE" | "HYPOTHESIS_EDGE" | "CORRECTION";
  /** Free-form JSON overlay payload. */
  readonly payload: Record<string, unknown>;
  /** Visibility policy during historical replay. */
  readonly visibility: "ALWAYS" | "FROM_CREATION";
}

/** Normalized Mixu narrative graph input consumed by the projection engine. */
export interface NarrativeGraph {
  /** Validated graph schema version (always `1`). */
  readonly graph_schema_version: number;
  /** Optional stable work identifier. */
  readonly work_id?: string;
  /** Optional edition identifier. */
  readonly edition_id?: string;
  /** Narrative entities. */
  readonly entities: readonly NarrativeEntity[];
  /** Entity names and aliases. */
  readonly entity_names: readonly NarrativeEntityName[];
  /** Grounded evidence anchors. */
  readonly evidence_anchors: readonly NarrativeEvidenceAnchor[];
  /** Assertions. */
  readonly assertions: readonly NarrativeAssertion[];
  /** Append-only assertion status transitions. */
  readonly assertion_transitions: readonly NarrativeAssertionTransition[];
  /** Reveal-scoped identity links. */
  readonly identity_links: readonly NarrativeIdentityLink[];
  /** Narrative events. */
  readonly events: readonly NarrativeEvent[];
  /** Declared narrative scopes. */
  readonly scopes: readonly NarrativeScope[];
  /** Optional private reader overlays. */
  readonly user_overlays: readonly NarrativeUserOverlay[];
}

/** Filter values accepted by `projectNarrativeGraph`. */
export type NarrativeProjectionKindFilter = "all" | NarrativeProjectionItemKind;

/** Discriminator for projected narrative records. */
export type NarrativeProjectionItemKind =
  "entity" | "assertion" | "event" | "scope" | "identity_link" | "overlay";

/** Request input for deterministic horizon-bounded narrative projection. */
export interface NarrativeProjectionInput {
  /** Validated narrative graph. */
  readonly graph: NarrativeGraph;
  /** Reader reveal ordinal `r`. */
  readonly horizon: number;
  /** Optional character offset inside the boundary reveal window. */
  readonly charOffset?: number;
  /** Optional exact narrative scope filter. */
  readonly scopeId?: string;
  /** Optional lexical query. */
  readonly query?: string;
  /** Optional record category filter. */
  readonly kind?: NarrativeProjectionKindFilter;
  /** Optional result limit in `[1, 100]`. */
  readonly limit?: number;
}

/** Growable serializable projection shape used while assembling output. */
export interface ProjectedNarrativeName {
  /** Stable name identifier. */
  readonly name_id: string;
  /** Owning visible entity identifier. */
  readonly entity_id: string;
  /** Visible display text. */
  readonly display_text: string;
  /** Surface name category. */
  readonly name_kind: NarrativeNameKind;
  /** Earliest visible reveal ordinal for this name. */
  readonly first_reveal: number;
}

/** Projected entity shell preserving stable IDs and visible-only names. */
export interface NarrativeProjectedEntityItem {
  /** Record discriminator. */
  readonly itemKind: "entity";
  /** Stable entity identifier. */
  readonly entity_id: string;
  /** Entity category. */
  readonly entity_type: NarrativeEntityType;
  /** Visible display name or `null` when no name is revealed yet. */
  readonly display_name: string | null;
  /** Earliest visible entity in the collapsed identity component (INV-3). */
  readonly resolved_entity_id: string;
  /** Earliest reveal ordinal for the entity shell. */
  readonly first_reveal: number;
  /** Effective narrative scope identifier. */
  readonly scope_id: string;
  /** Names visible at the active horizon, ordered deterministically. */
  readonly visible_names: readonly ProjectedNarrativeName[];
}

/** Projected evidence anchor summary respecting quotation policy. */
export interface ProjectedNarrativeEvidence {
  /** Stable evidence identifier. */
  readonly evidence_id: string;
  /** Reveal ordinal for the anchor. */
  readonly reveal_ordinal: number;
  /** Edition-bound locator. */
  readonly locator: NarrativeRevealLocator;
  /** Rights-aware quotation policy. */
  readonly excerpt_policy: NarrativeExcerptPolicy;
  /** Optional excerpt included only when policy permits it. */
  readonly excerpt?: string;
}

/** Projected visible status transition for one assertion. */
export interface ProjectedNarrativeTransition {
  /** Stable transition identifier. */
  readonly transition_id: string;
  /** Reveal ordinal for this transition. */
  readonly reveal_ordinal: number;
  /** Status applied at this transition. */
  readonly status: NarrativeEpistemicStatus;
  /** Optional grounding evidence anchor identifier. */
  readonly evidence_anchor_id?: string;
  /** Optional human-readable transition reason. */
  readonly reason?: string;
}

/** Projected assertion with effective in-horizon epistemic status and evidence. */
export interface NarrativeProjectedAssertionItem {
  /** Record discriminator. */
  readonly itemKind: "assertion";
  /** Stable assertion identifier. */
  readonly assertion_id: string;
  /** Visible subject entity identifier. */
  readonly subject_id: string;
  /** Visible subject display name when available. */
  readonly subject_display_name: string | null;
  /** Predicate name. */
  readonly predicate: string;
  /** Entity or literal object reference. */
  readonly object_ref: NarrativeObjectRef;
  /** Visible object entity display name when applicable. */
  readonly object_display_name?: string;
  /** Attribution metadata. */
  readonly attribution: NarrativeAttribution;
  /** Initial stored epistemic status. */
  readonly initial_epistemic_status: NarrativeEpistemicStatus;
  /** Effective epistemic status after visible transitions. */
  readonly epistemic_status: NarrativeEpistemicStatus;
  /** Earliest reveal ordinal for the assertion. */
  readonly first_reveal: number;
  /** Effective narrative scope identifier. */
  readonly scope_id: string;
  /** Optional structured qualifiers. */
  readonly qualifier?: NarrativeQualifier;
  /** Grounded visible evidence summary. */
  readonly evidence: ProjectedNarrativeEvidence;
  /** Visible transitions ordered by reveal ordinal. */
  readonly transitions: readonly ProjectedNarrativeTransition[];
}

/** Projected narrative event with visible-only participant and evidence references. */
export interface NarrativeProjectedEventItem {
  /** Record discriminator. */
  readonly itemKind: "event";
  /** Stable event identifier. */
  readonly event_id: string;
  /** Event category. */
  readonly event_type: NarrativeEvent["event_type"];
  /** Earliest reveal ordinal for this event. */
  readonly first_reveal: number;
  /** Effective narrative scope identifier. */
  readonly scope_id: string;
  /** Visible participant entity identifiers. */
  readonly participant_ids: readonly string[];
  /** Optional partial story-world time. */
  readonly story_time?: NarrativeStoryTime;
  /** Visible grounding evidence anchor identifiers. */
  readonly evidence_anchor_ids: readonly string[];
}

/** Projected visible narrative scope. */
export interface NarrativeProjectedScopeItem {
  /** Record discriminator. */
  readonly itemKind: "scope";
  /** Stable scope identifier. */
  readonly scope_id: string;
  /** Scope category. */
  readonly scope_kind: NarrativeScopeKind;
  /** Human-readable scope label. */
  readonly label: string;
  /** Scope lifecycle status. */
  readonly status: NarrativeScopeStatus;
  /** Earliest reveal ordinal for the scope. */
  readonly first_reveal: number;
  /** Optional parent scope identifier. */
  readonly parent_scope_id?: string;
}

/** Projected visible reveal-scoped identity link. */
export interface NarrativeProjectedIdentityLinkItem {
  /** Record discriminator. */
  readonly itemKind: "identity_link";
  /** Stable link identifier. */
  readonly link_id: string;
  /** Visible linked entity identifiers. */
  readonly entity_ids: readonly [string, string];
  /** Confidence class. */
  readonly kind: NarrativeIdentityLinkKind;
  /** Effective epistemic status. */
  readonly epistemic_status: NarrativeEpistemicStatus;
  /** Effective relation kind. */
  readonly relation: NarrativeIdentityRelation;
  /** Whether this link collapses DSU identity clusters at the horizon. */
  readonly collapsed: boolean;
  /** Earliest reveal ordinal for the link. */
  readonly first_reveal: number;
}

/** Projected visible private reader overlay. */
export interface NarrativeProjectedOverlayItem {
  /** Record discriminator. */
  readonly itemKind: "overlay";
  /** Stable overlay identifier. */
  readonly overlay_id: string;
  /** Target visible object category. */
  readonly object_type: NarrativeUserOverlay["object_type"];
  /** Target visible object identifier. */
  readonly object_id: string;
  /** Overlay category. */
  readonly kind: NarrativeUserOverlay["kind"];
  /** Free-form overlay payload. */
  readonly payload: Record<string, unknown>;
  /** Reveal ordinal at overlay creation. */
  readonly created_at_reveal: number;
  /** Visibility policy. */
  readonly visibility: NarrativeUserOverlay["visibility"];
}

/** Union of all projected narrative record kinds. */
export type NarrativeProjectionItem =
  | NarrativeProjectedEntityItem
  | NarrativeProjectedAssertionItem
  | NarrativeProjectedEventItem
  | NarrativeProjectedScopeItem
  | NarrativeProjectedIdentityLinkItem
  | NarrativeProjectedOverlayItem;

/** Horizon descriptor echoed in projection results. */
export interface NarrativeHorizonInfo {
  /** Reader reveal ordinal `r`. */
  readonly ordinal: number;
  /** Optional boundary-window character offset. */
  readonly charOffset?: number;
}

/** Deterministic spoiler-safe narrative projection result. */
export interface NarrativeProjectionResult {
  /** Result discriminator. */
  readonly kind: "mixu-narrative-projection";
  /** Validated graph schema version. */
  readonly graphSchemaVersion: 1;
  /** Optional work identifier. */
  readonly workId: string | null;
  /** Optional edition identifier. */
  readonly editionId: string | null;
  /** Active horizon metadata. */
  readonly horizon: NarrativeHorizonInfo;
  /** Optional requested scope filter. */
  readonly scopeId: string | null;
  /** Trimmed query string used for matching. */
  readonly query: string;
  /** Active category filter. */
  readonly kindFilter: NarrativeProjectionKindFilter;
  /** Ranked visible projected records after limit slicing. */
  readonly items: readonly NarrativeProjectionItem[];
  /** Total visible records matching query and category filters. */
  readonly matchedCount: number;
  /** Number of records included in `items`. */
  readonly returnedCount: number;
  /** Whether `matchedCount` exceeded the applied limit. */
  readonly truncated: boolean;
  /** Applied result limit. */
  readonly limit: number;
}

/** Input parameters forwarded to the custom-panel `viewer.render` RPC method. */
export interface NarrativeViewerRenderParams {
  /** Optional contributed file-viewer identifier (`"narrative-graph"`). */
  readonly viewerId?: string;
  /** Vault-relative or canonical path of the viewed document. */
  readonly filePath: string;
  /** Dot-prefixed normalized extension (`.narrative.json` or `.mixu.json`). */
  readonly extension?: string;
  /** UTF-8 JSON document text when available. */
  readonly contentText?: string;
  /** Base64-encoded raw document bytes used when `contentText` is absent. */
  readonly contentBase64?: string;
  /** Optional detected MIME media type. */
  readonly mimeType?: string;
  /** Active Vault identifier. */
  readonly vaultId?: string;
  /** Vault `SourceRef` identifier owning the file. */
  readonly sourceRefId?: string;
}

/** Sanitized Markdown custom-panel viewer payload returned by `viewer.render`. */
export interface NarrativeViewerRenderResult {
  /** Payload discriminator always set to `"markdown"`. */
  readonly kind: "markdown";
  /** Safe document title. */
  readonly title: string;
  /** Sanitized Markdown narrative projection summary. */
  readonly markdown: string;
  /** Honest summary of returned and matched visible records. */
  readonly summary: string;
}

/** Canvas projection RPC method contributed by the `narrative-graph` viewer. */
export const MIXU_NARRATIVE_CANVAS_PROJECTION_METHOD = "canvas.project";

/** Deterministic document identifier for projected Narrative Canvas documents. */
export const MIXU_NARRATIVE_CANVAS_DOCUMENT_ID = "mixu-narrative-canvas";

/** Hard node cap for projected Narrative Canvas documents. */
export const NARRATIVE_CANVAS_MAX_NODES = 200;

/** Hard edge cap for projected Narrative Canvas documents. */
export const NARRATIVE_CANVAS_MAX_EDGES = 240;

/** Hard actor control cap per projected control node. */
export const NARRATIVE_CANVAS_MAX_CONTROLS = 32;

/** Bounded source descriptor passed to the `canvas.project` RPC method. */
export interface NarrativeCanvasProjectionSource {
  /** Optional Vault-relative or canonical source path. */
  readonly path?: string;
  /** Optional Vault-relative source path forwarded by the host. */
  readonly relativePath?: string;
  /** Optional normalized dot-prefixed file extension. */
  readonly extension?: string;
  /** Optional detected MIME media type. */
  readonly mimeType?: string;
  /** Optional UTF-8 source document text. */
  readonly contentText?: string;
  /** Optional Base64-encoded source document bytes. */
  readonly contentBase64?: string;
  /** Optional SHA-256 digest of the source bytes. */
  readonly sourceSha256?: string;
}

/** Request params accepted by the `canvas.project` RPC method. */
export interface NarrativeCanvasProjectionRequest {
  /** Optional contributed file-viewer identifier (`"narrative-graph"`). */
  readonly viewerId?: string;
  /** Bounded source document descriptor. */
  readonly source: NarrativeCanvasProjectionSource;
  /** Optional bounded projection override params. */
  readonly params?: Readonly<Record<string, unknown>>;
}

/** Safe Canvas layer descriptor returned by `canvas.project`. */
export interface NarrativeCanvasLayer {
  /** Stable layer identifier. */
  readonly id: string;
  /** Display name. */
  readonly name: string;
  /** Deterministic ordering index. */
  readonly order: number;
  /** Whether the layer is visible. */
  readonly visible: boolean;
  /** Whether the layer is locked. */
  readonly locked: boolean;
  /** Layer opacity in `[0, 1]`. */
  readonly opacity: number;
  /** Optional semantic layer kind. */
  readonly kind?: "background" | "default" | "foreground";
}

/** Safe Canvas node descriptor returned by `canvas.project`. */
export interface NarrativeCanvasNode {
  /** Stable safe node identifier. */
  readonly id: string;
  /** Node type token (built-in or `mixu.*`). */
  readonly type: string;
  /** Node type version. */
  readonly typeVersion: number;
  /** World position. */
  readonly position: { readonly x: number; readonly y: number };
  /** Node dimensions. */
  readonly size: { readonly width: number; readonly height: number };
  /** Optional z-order. */
  readonly zIndex?: number;
  /** Optional layer identifier. */
  readonly layerId?: string;
  /** Optional parent group node identifier. */
  readonly parentId?: string;
  /** Safe JSON node data. */
  readonly data: Readonly<Record<string, unknown>>;
  /** Optional safe style values. */
  readonly style?: Readonly<Record<string, unknown>>;
  /** Optional safe extension bag. */
  readonly extensions?: Readonly<Record<string, unknown>>;
}

/** Safe Canvas edge descriptor returned by `canvas.project`. */
export interface NarrativeCanvasEdge {
  /** Stable safe edge identifier. */
  readonly id: string;
  /** Edge type version. */
  readonly typeVersion: number;
  /** Source node identifier. */
  readonly source: string;
  /** Target node identifier. */
  readonly target: string;
  /** Edge route type. */
  readonly type: string;
  /** Optional safe edge label. */
  readonly label?: string;
  /** Optional safe semantic data type token. */
  readonly dataType?: string;
  /** Optional layer identifier. */
  readonly layerId?: string;
  /** Optional safe style values. */
  readonly style?: Readonly<Record<string, unknown>>;
}

/** Deterministic `.kvcanvas` schema v2 document returned by `canvas.project`. */
export interface NarrativeCanvasDocument {
  /** Canonical Canvas format identifier. */
  readonly format: "kveria.canvas";
  /** Canvas schema version. */
  readonly schemaVersion: 2;
  /** Stable document identifier. */
  readonly id: string;
  /** Safe document title. */
  readonly title: string;
  /** Deterministic layers. */
  readonly layers: readonly NarrativeCanvasLayer[];
  /** Projected nodes. */
  readonly nodes: readonly NarrativeCanvasNode[];
  /** Projected edges. */
  readonly edges: readonly NarrativeCanvasEdge[];
  /** Always empty resource list (no fabricated Vault refs). */
  readonly resources: readonly unknown[];
  /** Always empty ink stroke list. */
  readonly strokes: readonly unknown[];
  /** Safe document extensions. */
  readonly extensions: Readonly<Record<string, unknown>>;
}

/** Result returned by the `canvas.project` RPC method. */
export interface NarrativeCanvasProjectionResult {
  /** Validated deterministic `.kvcanvas` schema v2 document. */
  readonly document: NarrativeCanvasDocument;
  /** Bounded advisory warnings. */
  readonly warnings: readonly string[];
}

const EPISTEMIC_STATUSES: ReadonlySet<NarrativeEpistemicStatus> = new Set([
  "OBSERVED",
  "CLAIMED",
  "INFERRED",
  "CORROBORATED",
  "CONTRADICTED",
  "RETRACTED",
  "UNRESOLVED",
]);

const ENTITY_TYPES: ReadonlySet<NarrativeEntityType> = new Set([
  "PERSON",
  "PERSONA",
  "LOCATION",
  "ORGANIZATION",
  "OBJECT",
  "TEXT_WORK",
  "MOTIF",
]);

const NAME_KINDS: ReadonlySet<NarrativeNameKind> = new Set([
  "CANONICAL",
  "ALIAS",
  "HONORIFIC",
  "PSEUDONYM",
  "DESCRIPTION",
  "TITLE",
]);

const ATTRIBUTION_KINDS: ReadonlySet<NarrativeAttributionKind> = new Set([
  "OBSERVATION",
  "NARRATOR",
  "WITNESS_CLAIM",
  "READER_INFERENCE",
  "LATER_CONFIRMATION",
]);

const SCOPE_KINDS: ReadonlySet<NarrativeScopeKind> = new Set([
  "main",
  "inner",
  "ref",
  "loop",
  "world",
  "theory",
  "strand",
  "case",
]);

const SCOPE_STATUSES: ReadonlySet<NarrativeScopeStatus> = new Set([
  "active",
  "popped",
  "merged",
  "refuted",
  "open",
]);

const IDENTITY_LINK_KINDS: ReadonlySet<NarrativeIdentityLinkKind> = new Set([
  "CANDIDATE",
  "SUPPORTED",
  "CONFIRMED",
]);

const IDENTITY_RELATIONS: ReadonlySet<NarrativeIdentityRelation> = new Set([
  "SAME_AS",
  "DISTINCT",
]);

const DIEGETIC_LAYERS: ReadonlySet<NarrativeDiegeticLayer> = new Set([
  "OUTER_REALITY",
  "INNER_WORK",
  "META_FRAME",
  "FOLKLORE_REFERENCE",
  "REFERENCE_TEXT",
]);

const EXCERPT_POLICIES: ReadonlySet<NarrativeExcerptPolicy> = new Set([
  "LOCATOR_ONLY",
  "BOUNDED_QUOTE",
  "PUBLIC_DOMAIN_QUOTE",
]);

const EVENT_TYPES: ReadonlySet<NarrativeEvent["event_type"]> = new Set([
  "SCENE",
  "DISCOVERY",
  "TESTIMONY",
  "DEATH",
  "ARRIVAL",
  "DEPARTURE",
  "OTHER",
]);

const STORY_TIME_KINDS: ReadonlySet<NarrativeStoryTime["kind"]> = new Set([
  "EXACT",
  "INTERVAL",
  "RELATIVE",
  "UNKNOWN",
  "DISPUTED",
]);

const STORY_TIME_CERTAINTIES: ReadonlySet<
  NonNullable<NarrativeStoryTime["certainty"]>
> = new Set(["CERTAIN", "PROBABLE", "UNCERTAIN"]);

const OVERLAY_OBJECT_TYPES: ReadonlySet<NarrativeUserOverlay["object_type"]> =
  new Set(["ENTITY", "ASSERTION", "EVENT", "EDGE"]);

const OVERLAY_KINDS: ReadonlySet<NarrativeUserOverlay["kind"]> = new Set([
  "COLOR",
  "ALIAS",
  "NOTE",
  "HYPOTHESIS_EDGE",
  "CORRECTION",
]);

const OVERLAY_VISIBILITIES: ReadonlySet<NarrativeUserOverlay["visibility"]> =
  new Set(["ALWAYS", "FROM_CREATION"]);

const PROJECTION_KIND_FILTERS: ReadonlySet<NarrativeProjectionKindFilter> =
  new Set([
    "all",
    "entity",
    "assertion",
    "event",
    "scope",
    "identity_link",
    "overlay",
  ]);

const FORBIDDEN_JSON_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

const KIND_ORDER: Readonly<Record<NarrativeProjectionItemKind, number>> = {
  entity: 0,
  assertion: 1,
  event: 2,
  identity_link: 3,
  scope: 4,
  overlay: 5,
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expectPlainObject(
  value: unknown,
  context: string,
): Record<string, unknown> {
  if (!isPlainObject(value)) {
    throw new Error(`${context} must be a plain object.`);
  }
  return value;
}

function readRequiredString(
  record: Record<string, unknown>,
  field: string,
  context: string,
): string {
  const value = record[field];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${context}.${field} must be a non-empty string.`);
  }
  return value;
}

function readOptionalString(
  record: Record<string, unknown>,
  field: string,
  context: string,
): string | undefined {
  const value = record[field];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new Error(`${context}.${field} must be a string.`);
  }
  return value;
}

function readOptionalNonEmptyString(
  record: Record<string, unknown>,
  field: string,
  context: string,
): string | undefined {
  const value = record[field];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${context}.${field} must be a non-empty string.`);
  }
  return value;
}

function readRequiredNonNegativeInteger(
  record: Record<string, unknown>,
  field: string,
  context: string,
): number {
  const value = record[field];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${context}.${field} must be a non-negative integer.`);
  }
  return value;
}

function readOptionalNonNegativeInteger(
  record: Record<string, unknown>,
  field: string,
  context: string,
): number | undefined {
  const value = record[field];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${context}.${field} must be a non-negative integer.`);
  }
  return value;
}

function readOptionalUnitIntervalNumber(
  record: Record<string, unknown>,
  field: string,
  context: string,
): number | undefined {
  const value = record[field];
  if (value === undefined) {
    return undefined;
  }
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 1
  ) {
    throw new Error(`${context}.${field} must be a number between 0 and 1.`);
  }
  return value;
}

function readRequiredEnum<T extends string>(
  record: Record<string, unknown>,
  field: string,
  allowed: ReadonlySet<T>,
  context: string,
): T {
  const value = record[field];
  if (typeof value !== "string" || !allowed.has(value as T)) {
    throw new Error(
      `${context}.${field} has unsupported value "${typeof value === "string" ? value : typeof value}".`,
    );
  }
  return value as T;
}

function readOptionalEnum<T extends string>(
  record: Record<string, unknown>,
  field: string,
  allowed: ReadonlySet<T>,
  context: string,
): T | undefined {
  const value = record[field];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || !allowed.has(value as T)) {
    throw new Error(
      `${context}.${field} has unsupported value "${typeof value === "string" ? value : typeof value}".`,
    );
  }
  return value as T;
}

function readOptionalStringArray(
  record: Record<string, unknown>,
  field: string,
  context: string,
): readonly string[] | undefined {
  const value = record[field];
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new Error(`${context}.${field} must be an array of strings.`);
  }
  const out: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const item: unknown = value[index];
    if (typeof item !== "string" || item.trim().length === 0) {
      throw new Error(
        `${context}.${field}[${index}] must be a non-empty string.`,
      );
    }
    out.push(item);
  }
  return out;
}

function readGraphArray(
  record: Record<string, unknown>,
  field: string,
): readonly unknown[] {
  const value = record[field];
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`Narrative graph.${field} must be an array.`);
  }
  return value;
}

function assertUniqueValues(values: readonly string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      throw new Error(`Duplicate ${label}: ${value}`);
    }
    seen.add(value);
  }
}

function cloneSafeJsonValue(
  value: unknown,
  context: string,
  depth: number,
): unknown {
  if (depth > 8) {
    throw new Error(`${context} exceeds maximum nesting depth.`);
  }
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`${context} must contain finite JSON numbers.`);
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item, index) =>
      cloneSafeJsonValue(item, `${context}[${index}]`, depth + 1),
    );
  }
  const record = expectPlainObject(value, context);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      throw new Error(`${context} contains forbidden key "${key}".`);
    }
    out[key] = cloneSafeJsonValue(record[key], `${context}.${key}`, depth + 1);
  }
  return out;
}

function normalizeQualifier(
  raw: unknown,
  context: string,
): NarrativeQualifier | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const record = expectPlainObject(raw, `${context}.qualifier`);
  const storyTime = readOptionalString(
    record,
    "story_time",
    `${context}.qualifier`,
  );
  const diegeticLayer = readOptionalEnum(
    record,
    "diegetic_layer",
    DIEGETIC_LAYERS,
    `${context}.qualifier`,
  );
  const hypothesisFrame = readOptionalString(
    record,
    "hypothesis_frame",
    `${context}.qualifier`,
  );
  const loopEpoch = readOptionalNonNegativeInteger(
    record,
    "loop_epoch",
    `${context}.qualifier`,
  );
  const episodeId = readOptionalString(
    record,
    "episode_id",
    `${context}.qualifier`,
  );
  const generationEra = readOptionalString(
    record,
    "generation_era",
    `${context}.qualifier`,
  );
  const povEntityId = readOptionalString(
    record,
    "pov_entity_id",
    `${context}.qualifier`,
  );
  const storyline = readOptionalString(
    record,
    "storyline",
    `${context}.qualifier`,
  );
  const docId = readOptionalString(record, "doc_id", `${context}.qualifier`);
  return {
    ...(storyTime !== undefined ? { story_time: storyTime } : {}),
    ...(diegeticLayer !== undefined ? { diegetic_layer: diegeticLayer } : {}),
    ...(hypothesisFrame !== undefined
      ? { hypothesis_frame: hypothesisFrame }
      : {}),
    ...(loopEpoch !== undefined ? { loop_epoch: loopEpoch } : {}),
    ...(episodeId !== undefined ? { episode_id: episodeId } : {}),
    ...(generationEra !== undefined ? { generation_era: generationEra } : {}),
    ...(povEntityId !== undefined ? { pov_entity_id: povEntityId } : {}),
    ...(storyline !== undefined ? { storyline } : {}),
    ...(docId !== undefined ? { doc_id: docId } : {}),
  };
}

function normalizeObjectRef(raw: unknown, context: string): NarrativeObjectRef {
  const record = expectPlainObject(raw, `${context}.object_ref`);
  const entityId = readOptionalNonEmptyString(
    record,
    "entity_id",
    `${context}.object_ref`,
  );
  const literal = readOptionalString(
    record,
    "literal",
    `${context}.object_ref`,
  );
  const unit = readOptionalString(record, "unit", `${context}.object_ref`);
  if (entityId !== undefined && literal !== undefined) {
    throw new Error(
      `${context}.object_ref must contain exactly one of entity_id or literal.`,
    );
  }
  if (entityId === undefined && literal === undefined) {
    throw new Error(
      `${context}.object_ref must contain exactly one of entity_id or literal.`,
    );
  }
  return {
    ...(entityId !== undefined ? { entity_id: entityId } : {}),
    ...(literal !== undefined ? { literal } : {}),
    ...(unit !== undefined ? { unit } : {}),
  };
}

function normalizeAttribution(
  raw: unknown,
  context: string,
): NarrativeAttribution {
  const record = expectPlainObject(raw, `${context}.attribution`);
  const kind = readRequiredEnum(
    record,
    "kind",
    ATTRIBUTION_KINDS,
    `${context}.attribution`,
  );
  const speakerId = readOptionalNonEmptyString(
    record,
    "speaker_id",
    `${context}.attribution`,
  );
  const contextAnchorId = readOptionalNonEmptyString(
    record,
    "context_anchor_id",
    `${context}.attribution`,
  );
  return {
    kind,
    ...(speakerId !== undefined ? { speaker_id: speakerId } : {}),
    ...(contextAnchorId !== undefined
      ? { context_anchor_id: contextAnchorId }
      : {}),
  };
}

function normalizeStoryTime(raw: unknown, context: string): NarrativeStoryTime {
  const record = expectPlainObject(raw, `${context}.story_time`);
  const kind = readRequiredEnum(
    record,
    "kind",
    STORY_TIME_KINDS,
    `${context}.story_time`,
  );
  const earliest = readOptionalString(
    record,
    "earliest",
    `${context}.story_time`,
  );
  const latest = readOptionalString(record, "latest", `${context}.story_time`);
  const expression = readOptionalString(
    record,
    "expression",
    `${context}.story_time`,
  );
  const certainty = readOptionalEnum(
    record,
    "certainty",
    STORY_TIME_CERTAINTIES,
    `${context}.story_time`,
  );
  return {
    kind,
    ...(earliest !== undefined ? { earliest } : {}),
    ...(latest !== undefined ? { latest } : {}),
    ...(expression !== undefined ? { expression } : {}),
    ...(certainty !== undefined ? { certainty } : {}),
  };
}

function normalizeLocator(
  raw: unknown,
  context: string,
): NarrativeRevealLocator {
  const record = expectPlainObject(raw, `${context}.locator`);
  const href = readRequiredString(record, "href", `${context}.locator`);
  const type = readRequiredString(record, "type", `${context}.locator`);
  const title = readOptionalString(record, "title", `${context}.locator`);
  const progression = readOptionalUnitIntervalNumber(
    record,
    "progression",
    `${context}.locator`,
  );
  const totalProgression = readOptionalUnitIntervalNumber(
    record,
    "total_progression",
    `${context}.locator`,
  );
  const textBefore = readOptionalString(
    record,
    "text_before",
    `${context}.locator`,
  );
  const textAfter = readOptionalString(
    record,
    "text_after",
    `${context}.locator`,
  );
  return {
    href,
    type,
    ...(title !== undefined ? { title } : {}),
    ...(progression !== undefined ? { progression } : {}),
    ...(totalProgression !== undefined
      ? { total_progression: totalProgression }
      : {}),
    ...(textBefore !== undefined ? { text_before: textBefore } : {}),
    ...(textAfter !== undefined ? { text_after: textAfter } : {}),
  };
}

function normalizeEntity(raw: unknown, context: string): NarrativeEntity {
  const record = expectPlainObject(raw, context);
  const entityId = readRequiredString(record, "entity_id", context);
  const entityType = readRequiredEnum(
    record,
    "entity_type",
    ENTITY_TYPES,
    context,
  );
  const firstReveal = readRequiredNonNegativeInteger(
    record,
    "first_reveal",
    context,
  );
  const revealCharEnd = readOptionalNonNegativeInteger(
    record,
    "reveal_char_end",
    context,
  );
  const canonicalNameId = readOptionalNonEmptyString(
    record,
    "canonical_name_id",
    context,
  );
  const scopeId = readOptionalNonEmptyString(record, "scope_id", context);
  const notes = readOptionalString(record, "notes", context);
  return {
    entity_id: entityId,
    entity_type: entityType,
    first_reveal: firstReveal,
    ...(revealCharEnd !== undefined ? { reveal_char_end: revealCharEnd } : {}),
    ...(canonicalNameId !== undefined
      ? { canonical_name_id: canonicalNameId }
      : {}),
    ...(scopeId !== undefined ? { scope_id: scopeId } : {}),
    ...(notes !== undefined ? { notes } : {}),
  };
}

function normalizeEntityName(
  raw: unknown,
  context: string,
): NarrativeEntityName {
  const record = expectPlainObject(raw, context);
  const revealCharEnd = readOptionalNonNegativeInteger(
    record,
    "reveal_char_end",
    context,
  );
  const evidenceAnchorId = readOptionalNonEmptyString(
    record,
    "evidence_anchor_id",
    context,
  );
  return {
    name_id: readRequiredString(record, "name_id", context),
    entity_id: readRequiredString(record, "entity_id", context),
    display_text: readRequiredString(record, "display_text", context),
    first_reveal: readRequiredNonNegativeInteger(
      record,
      "first_reveal",
      context,
    ),
    ...(revealCharEnd !== undefined ? { reveal_char_end: revealCharEnd } : {}),
    name_kind: readRequiredEnum(record, "name_kind", NAME_KINDS, context),
    ...(evidenceAnchorId !== undefined
      ? { evidence_anchor_id: evidenceAnchorId }
      : {}),
  };
}

function normalizeEvidenceAnchor(
  raw: unknown,
  context: string,
): NarrativeEvidenceAnchor {
  const record = expectPlainObject(raw, context);
  const evidenceId = readRequiredString(record, "evidence_id", context);
  const revealOrdinal = readRequiredNonNegativeInteger(
    record,
    "reveal_ordinal",
    context,
  );
  const revealCharEnd = readOptionalNonNegativeInteger(
    record,
    "reveal_char_end",
    context,
  );
  const locator = normalizeLocator(record.locator, context);
  const sourceHash = readOptionalString(record, "source_hash", context);
  const excerptPolicy = readRequiredEnum(
    record,
    "excerpt_policy",
    EXCERPT_POLICIES,
    context,
  );
  const excerpt = readOptionalString(record, "excerpt", context);
  return {
    evidence_id: evidenceId,
    reveal_ordinal: revealOrdinal,
    ...(revealCharEnd !== undefined ? { reveal_char_end: revealCharEnd } : {}),
    locator,
    ...(sourceHash !== undefined ? { source_hash: sourceHash } : {}),
    excerpt_policy: excerptPolicy,
    ...(excerpt !== undefined ? { excerpt } : {}),
  };
}

function normalizeAssertion(raw: unknown, context: string): NarrativeAssertion {
  const record = expectPlainObject(raw, context);
  const assertionId = readRequiredString(record, "assertion_id", context);
  const subjectId = readRequiredString(record, "subject_id", context);
  const predicate = readRequiredString(record, "predicate", context);
  const objectRef = normalizeObjectRef(record.object_ref, context);
  const qualifier = normalizeQualifier(record.qualifier, context);
  const attribution = normalizeAttribution(record.attribution, context);
  const firstReveal = readRequiredNonNegativeInteger(
    record,
    "first_reveal",
    context,
  );
  const revealCharEnd = readOptionalNonNegativeInteger(
    record,
    "reveal_char_end",
    context,
  );
  const evidenceAnchorId = readRequiredString(
    record,
    "evidence_anchor_id",
    context,
  );
  const epistemicStatus = readRequiredEnum(
    record,
    "epistemic_status",
    EPISTEMIC_STATUSES,
    context,
  );
  const extractionConfidence = record.extraction_confidence;
  if (
    extractionConfidence !== undefined &&
    (typeof extractionConfidence !== "number" ||
      !Number.isFinite(extractionConfidence) ||
      extractionConfidence < 0 ||
      extractionConfidence > 1)
  ) {
    throw new Error(
      `${context}.extraction_confidence must be a number between 0 and 1.`,
    );
  }
  const scopeId = readOptionalNonEmptyString(record, "scope_id", context);
  const premiseRefs = readOptionalStringArray(record, "premise_refs", context);
  return {
    assertion_id: assertionId,
    subject_id: subjectId,
    predicate,
    object_ref: objectRef,
    ...(qualifier !== undefined ? { qualifier } : {}),
    attribution,
    first_reveal: firstReveal,
    ...(revealCharEnd !== undefined ? { reveal_char_end: revealCharEnd } : {}),
    evidence_anchor_id: evidenceAnchorId,
    epistemic_status: epistemicStatus,
    ...(extractionConfidence !== undefined
      ? { extraction_confidence: extractionConfidence }
      : {}),
    ...(scopeId !== undefined ? { scope_id: scopeId } : {}),
    ...(premiseRefs !== undefined ? { premise_refs: premiseRefs } : {}),
  };
}

function normalizeTransition(
  raw: unknown,
  context: string,
): NarrativeAssertionTransition {
  const record = expectPlainObject(raw, context);
  const transitionId = readRequiredString(record, "transition_id", context);
  const assertionId = readRequiredString(record, "assertion_id", context);
  const revealOrdinal = readRequiredNonNegativeInteger(
    record,
    "reveal_ordinal",
    context,
  );
  const revealCharEnd = readOptionalNonNegativeInteger(
    record,
    "reveal_char_end",
    context,
  );
  const status = readRequiredEnum(
    record,
    "status",
    EPISTEMIC_STATUSES,
    context,
  );
  const evidenceAnchorId = readOptionalNonEmptyString(
    record,
    "evidence_anchor_id",
    context,
  );
  const reason = readOptionalString(record, "reason", context);
  return {
    transition_id: transitionId,
    assertion_id: assertionId,
    reveal_ordinal: revealOrdinal,
    ...(revealCharEnd !== undefined ? { reveal_char_end: revealCharEnd } : {}),
    status,
    ...(evidenceAnchorId !== undefined
      ? { evidence_anchor_id: evidenceAnchorId }
      : {}),
    ...(reason !== undefined ? { reason } : {}),
  };
}

function normalizeIdentityLink(
  raw: unknown,
  context: string,
): NarrativeIdentityLink {
  const record = expectPlainObject(raw, context);
  const linkId = readRequiredString(record, "link_id", context);
  const entityIdsRaw = record.entity_ids;
  if (
    !Array.isArray(entityIdsRaw) ||
    entityIdsRaw.length !== 2 ||
    typeof entityIdsRaw[0] !== "string" ||
    typeof entityIdsRaw[1] !== "string" ||
    entityIdsRaw[0].trim().length === 0 ||
    entityIdsRaw[1].trim().length === 0 ||
    entityIdsRaw[0] === entityIdsRaw[1]
  ) {
    throw new Error(
      `${context}.entity_ids must contain exactly two distinct non-empty entity identifiers.`,
    );
  }
  const entityIds: [string, string] = [entityIdsRaw[0], entityIdsRaw[1]];
  const kind = readRequiredEnum(record, "kind", IDENTITY_LINK_KINDS, context);
  const firstReveal = readRequiredNonNegativeInteger(
    record,
    "first_reveal",
    context,
  );
  const revealCharEnd = readOptionalNonNegativeInteger(
    record,
    "reveal_char_end",
    context,
  );
  const evidenceAnchorId = readOptionalNonEmptyString(
    record,
    "evidence_anchor_id",
    context,
  );
  const epistemicStatus = readOptionalEnum(
    record,
    "epistemic_status",
    EPISTEMIC_STATUSES,
    context,
  );
  const relation = readOptionalEnum(
    record,
    "relation",
    IDENTITY_RELATIONS,
    context,
  );
  const frameId = readOptionalNonEmptyString(record, "frame_id", context);
  const hypothesisFrame = readOptionalNonEmptyString(
    record,
    "hypothesis_frame",
    context,
  );
  const scopeId = readOptionalNonEmptyString(record, "scope_id", context);
  return {
    link_id: linkId,
    entity_ids: entityIds,
    kind,
    first_reveal: firstReveal,
    ...(revealCharEnd !== undefined ? { reveal_char_end: revealCharEnd } : {}),
    ...(evidenceAnchorId !== undefined
      ? { evidence_anchor_id: evidenceAnchorId }
      : {}),
    ...(epistemicStatus !== undefined
      ? { epistemic_status: epistemicStatus }
      : {}),
    ...(relation !== undefined ? { relation } : {}),
    ...(frameId !== undefined ? { frame_id: frameId } : {}),
    ...(hypothesisFrame !== undefined
      ? { hypothesis_frame: hypothesisFrame }
      : {}),
    ...(scopeId !== undefined ? { scope_id: scopeId } : {}),
  };
}

function normalizeEvent(raw: unknown, context: string): NarrativeEvent {
  const record = expectPlainObject(raw, context);
  const eventId = readRequiredString(record, "event_id", context);
  const eventType = readRequiredEnum(
    record,
    "event_type",
    EVENT_TYPES,
    context,
  );
  const firstReveal = readRequiredNonNegativeInteger(
    record,
    "first_reveal",
    context,
  );
  const revealCharEnd = readOptionalNonNegativeInteger(
    record,
    "reveal_char_end",
    context,
  );
  const participantIds = readOptionalStringArray(
    record,
    "participant_ids",
    context,
  );
  const storyTime =
    record.story_time === undefined
      ? undefined
      : normalizeStoryTime(record.story_time, context);
  const evidenceAnchorIds = readOptionalStringArray(
    record,
    "evidence_anchor_ids",
    context,
  );
  const scopeId = readOptionalNonEmptyString(record, "scope_id", context);
  return {
    event_id: eventId,
    event_type: eventType,
    first_reveal: firstReveal,
    ...(revealCharEnd !== undefined ? { reveal_char_end: revealCharEnd } : {}),
    ...(participantIds !== undefined
      ? { participant_ids: participantIds }
      : {}),
    ...(storyTime !== undefined ? { story_time: storyTime } : {}),
    ...(evidenceAnchorIds !== undefined
      ? { evidence_anchor_ids: evidenceAnchorIds }
      : {}),
    ...(scopeId !== undefined ? { scope_id: scopeId } : {}),
  };
}

function normalizeScope(raw: unknown, context: string): NarrativeScope {
  const record = expectPlainObject(raw, context);
  const scopeId = readRequiredString(record, "scope_id", context);
  const scopeKind = readRequiredEnum(
    record,
    "scope_kind",
    SCOPE_KINDS,
    context,
  );
  const label = readRequiredString(record, "label", context);
  const firstReveal = readRequiredNonNegativeInteger(
    record,
    "first_reveal",
    context,
  );
  const revealCharEnd = readOptionalNonNegativeInteger(
    record,
    "reveal_char_end",
    context,
  );
  const parentScopeId = readOptionalNonEmptyString(
    record,
    "parent_scope_id",
    context,
  );
  const status =
    record.status === undefined
      ? "open"
      : readRequiredEnum(record, "status", SCOPE_STATUSES, context);
  return {
    scope_id: scopeId,
    scope_kind: scopeKind,
    label,
    first_reveal: firstReveal,
    ...(revealCharEnd !== undefined ? { reveal_char_end: revealCharEnd } : {}),
    ...(parentScopeId !== undefined ? { parent_scope_id: parentScopeId } : {}),
    status,
  };
}

function normalizeOverlay(raw: unknown, context: string): NarrativeUserOverlay {
  const record = expectPlainObject(raw, context);
  const overlayId = readRequiredString(record, "overlay_id", context);
  const objectType = readRequiredEnum(
    record,
    "object_type",
    OVERLAY_OBJECT_TYPES,
    context,
  );
  const objectId = readRequiredString(record, "object_id", context);
  const createdAt = readRequiredString(record, "created_at", context);
  const createdAtReveal = readRequiredNonNegativeInteger(
    record,
    "created_at_reveal",
    context,
  );
  const kind = readRequiredEnum(record, "kind", OVERLAY_KINDS, context);
  const payloadRaw = cloneSafeJsonValue(
    record.payload,
    `${context}.payload`,
    0,
  );
  const payload = expectPlainObject(payloadRaw, `${context}.payload`);
  const visibility =
    record.visibility === undefined
      ? "FROM_CREATION"
      : readRequiredEnum(record, "visibility", OVERLAY_VISIBILITIES, context);
  return {
    overlay_id: overlayId,
    object_type: objectType,
    object_id: objectId,
    created_at: createdAt,
    created_at_reveal: createdAtReveal,
    kind,
    payload,
    visibility,
  };
}

/**
 * Validates and normalizes a raw Mixu narrative graph v1 object, enforcing
 * grounded reference shapes, enum domains, non-negative reveal ordinals, and
 * safe JSON overlay payloads.
 *
 * Time Complexity: O(R), linear in total graph record count R.
 * Space Complexity: O(R), proportional to cloned graph records.
 *
 * @param raw Raw JSON value representing a Mixu narrative graph.
 * @returns Normalized `NarrativeGraph` with deterministic defaults applied.
 * @throws {Error} If any graph collection, identifier, or field violates the contract.
 */
export function normalizeNarrativeGraph(raw: unknown): NarrativeGraph {
  const record = expectPlainObject(raw, "Narrative graph");
  if (
    record.graph_schema_version !== undefined &&
    record.graph_schema_version !== 1
  ) {
    const versionLabel =
      typeof record.graph_schema_version === "number" ||
      typeof record.graph_schema_version === "string"
        ? String(record.graph_schema_version)
        : typeof record.graph_schema_version;
    throw new Error(
      `Unsupported graph_schema_version: ${versionLabel} (expected 1).`,
    );
  }
  const workId = readOptionalNonEmptyString(
    record,
    "work_id",
    "Narrative graph",
  );
  const editionId = readOptionalNonEmptyString(
    record,
    "edition_id",
    "Narrative graph",
  );

  const entities = readGraphArray(record, "entities").map((item, index) =>
    normalizeEntity(item, `Narrative graph.entities[${index}]`),
  );
  const entityNames = readGraphArray(record, "entity_names").map(
    (item, index) =>
      normalizeEntityName(item, `Narrative graph.entity_names[${index}]`),
  );
  const evidenceAnchors = readGraphArray(record, "evidence_anchors").map(
    (item, index) =>
      normalizeEvidenceAnchor(
        item,
        `Narrative graph.evidence_anchors[${index}]`,
      ),
  );
  const assertions = readGraphArray(record, "assertions").map((item, index) =>
    normalizeAssertion(item, `Narrative graph.assertions[${index}]`),
  );
  const assertionTransitions = readGraphArray(
    record,
    "assertion_transitions",
  ).map((item, index) =>
    normalizeTransition(
      item,
      `Narrative graph.assertion_transitions[${index}]`,
    ),
  );
  const identityLinks = readGraphArray(record, "identity_links").map(
    (item, index) =>
      normalizeIdentityLink(item, `Narrative graph.identity_links[${index}]`),
  );
  const events = readGraphArray(record, "events").map((item, index) =>
    normalizeEvent(item, `Narrative graph.events[${index}]`),
  );
  const scopes = readGraphArray(record, "scopes").map((item, index) =>
    normalizeScope(item, `Narrative graph.scopes[${index}]`),
  );
  const userOverlays = readGraphArray(record, "user_overlays").map(
    (item, index) =>
      normalizeOverlay(item, `Narrative graph.user_overlays[${index}]`),
  );

  assertUniqueValues(
    entities.map((item) => item.entity_id),
    "entity_id",
  );
  assertUniqueValues(
    entityNames.map((item) => item.name_id),
    "name_id",
  );
  assertUniqueValues(
    evidenceAnchors.map((item) => item.evidence_id),
    "evidence_id",
  );
  assertUniqueValues(
    assertions.map((item) => item.assertion_id),
    "assertion_id",
  );
  assertUniqueValues(
    assertionTransitions.map((item) => item.transition_id),
    "transition_id",
  );
  assertUniqueValues(
    identityLinks.map((item) => item.link_id),
    "link_id",
  );
  assertUniqueValues(
    events.map((item) => item.event_id),
    "event_id",
  );
  assertUniqueValues(
    scopes.map((item) => item.scope_id),
    "scope_id",
  );
  assertUniqueValues(
    userOverlays.map((item) => item.overlay_id),
    "overlay_id",
  );

  return {
    graph_schema_version: 1,
    ...(workId !== undefined ? { work_id: workId } : {}),
    ...(editionId !== undefined ? { edition_id: editionId } : {}),
    entities,
    entity_names: entityNames,
    evidence_anchors: evidenceAnchors,
    assertions,
    assertion_transitions: assertionTransitions,
    identity_links: identityLinks,
    events,
    scopes,
    user_overlays: userOverlays,
  };
}

function isRevealedAt(
  ordinal: number,
  revealCharEnd: number | undefined,
  horizon: number,
  charOffset: number | undefined,
): boolean {
  if (ordinal > horizon) {
    return false;
  }
  if (ordinal < horizon) {
    return true;
  }
  if (charOffset === undefined || revealCharEnd === undefined) {
    return true;
  }
  return revealCharEnd <= charOffset;
}

function compareLexical(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function compareNames(
  left: NarrativeEntityName,
  right: NarrativeEntityName,
): number {
  const revealDiff = left.first_reveal - right.first_reveal;
  if (revealDiff !== 0) {
    return revealDiff;
  }
  return compareLexical(left.name_id, right.name_id);
}

function compareTransitions(
  left: NarrativeAssertionTransition,
  right: NarrativeAssertionTransition,
): number {
  const revealDiff = left.reveal_ordinal - right.reveal_ordinal;
  if (revealDiff !== 0) {
    return revealDiff;
  }
  const charDiff = (left.reveal_char_end ?? -1) - (right.reveal_char_end ?? -1);
  if (charDiff !== 0) {
    return charDiff;
  }
  return compareLexical(left.transition_id, right.transition_id);
}

function compareEntityReveal(
  left: NarrativeEntity,
  right: NarrativeEntity,
): number {
  const revealDiff = left.first_reveal - right.first_reveal;
  if (revealDiff !== 0) {
    return revealDiff;
  }
  return compareLexical(left.entity_id, right.entity_id);
}

function projectEvidenceAnchor(
  anchor: NarrativeEvidenceAnchor,
): ProjectedNarrativeEvidence {
  const excerpt =
    anchor.excerpt_policy !== "LOCATOR_ONLY" &&
    anchor.excerpt !== undefined &&
    anchor.excerpt.length > 0
      ? anchor.excerpt.slice(0, NARRATIVE_MAX_EVIDENCE_EXCERPT_CHARS)
      : undefined;
  return {
    evidence_id: anchor.evidence_id,
    reveal_ordinal: anchor.reveal_ordinal,
    locator: anchor.locator,
    excerpt_policy: anchor.excerpt_policy,
    ...(excerpt !== undefined ? { excerpt } : {}),
  };
}

function projectVisibleAttribution(
  attribution: NarrativeAttribution,
  visibleAnchors: ReadonlyMap<string, NarrativeEvidenceAnchor>,
): NarrativeAttribution {
  const contextAnchorId = attribution.context_anchor_id;
  const keepContextAnchor =
    contextAnchorId !== undefined && visibleAnchors.has(contextAnchorId);
  return {
    kind: attribution.kind,
    ...(attribution.speaker_id !== undefined
      ? { speaker_id: attribution.speaker_id }
      : {}),
    ...(keepContextAnchor ? { context_anchor_id: contextAnchorId } : {}),
  };
}

function projectVisibleQualifier(
  qualifier: NarrativeQualifier | undefined,
  visibleEntities: ReadonlyMap<string, NarrativeEntity>,
): NarrativeQualifier | undefined {
  if (qualifier === undefined) {
    return undefined;
  }
  const povEntityId = qualifier.pov_entity_id;
  const keepPovEntity =
    povEntityId !== undefined && visibleEntities.has(povEntityId);
  const projected: NarrativeQualifier = {
    ...(qualifier.story_time !== undefined
      ? { story_time: qualifier.story_time }
      : {}),
    ...(qualifier.diegetic_layer !== undefined
      ? { diegetic_layer: qualifier.diegetic_layer }
      : {}),
    ...(qualifier.hypothesis_frame !== undefined
      ? { hypothesis_frame: qualifier.hypothesis_frame }
      : {}),
    ...(qualifier.loop_epoch !== undefined
      ? { loop_epoch: qualifier.loop_epoch }
      : {}),
    ...(qualifier.episode_id !== undefined
      ? { episode_id: qualifier.episode_id }
      : {}),
    ...(qualifier.generation_era !== undefined
      ? { generation_era: qualifier.generation_era }
      : {}),
    ...(keepPovEntity ? { pov_entity_id: povEntityId } : {}),
    ...(qualifier.storyline !== undefined
      ? { storyline: qualifier.storyline }
      : {}),
    ...(qualifier.doc_id !== undefined ? { doc_id: qualifier.doc_id } : {}),
  };
  return Object.keys(projected).length > 0 ? projected : undefined;
}

function getProjectionItemId(item: NarrativeProjectionItem): string {
  switch (item.itemKind) {
    case "entity":
      return item.entity_id;
    case "assertion":
      return item.assertion_id;
    case "event":
      return item.event_id;
    case "scope":
      return item.scope_id;
    case "identity_link":
      return item.link_id;
    case "overlay":
      return item.overlay_id;
  }
}

function scoreTexts(
  texts: readonly string[],
  normalizedQuery: string,
  tokens: readonly string[],
): number {
  if (normalizedQuery.length === 0) {
    return 1;
  }
  let best = 0;
  for (const rawText of texts) {
    const text = rawText.toLowerCase().replace(/\s+/g, " ").trim();
    if (text.length === 0) {
      continue;
    }
    let score = 0;
    if (text === normalizedQuery) {
      score = 1000;
    } else if (text.startsWith(normalizedQuery)) {
      score = 450;
    } else if (text.includes(normalizedQuery)) {
      score = 300;
    } else {
      let matchedTokens = 0;
      for (const token of tokens) {
        if (token.length > 0 && text.includes(token)) {
          matchedTokens += 1;
        }
      }
      if (matchedTokens === tokens.length && tokens.length > 0) {
        score = 40 + matchedTokens * 10;
      } else if (matchedTokens > 0) {
        score = matchedTokens * 10;
      }
    }
    if (score > best) {
      best = score;
    }
  }
  return best;
}

/**
 * Computes a deterministic spoiler-safe Reader Knowledge View over a narrative
 * graph at reveal horizon `horizon` (and optional boundary `charOffset`),
 * applying P-SPOILER-01/02/03/04/05/09, INV-3 identity collapse, INV-6 alias
 * isolation, INV-7 right-endpoint gating, scope isolation, and K-5 evidence
 * visibility before any lexical ranking occurs.
 *
 * Time Complexity: O((N + L) * I + N log N), where N is graph record count,
 * L is identity link count, and I is bounded premise pruning iterations.
 * Space Complexity: O(N + V), proportional to graph records and visible items.
 *
 * @param input Graph, reader horizon, filters, and optional query/limit.
 * @returns Deterministic spoiler-safe projection result and honest match counts.
 * @throws {Error} If horizon, char offset, query, limit, or kind filter is invalid.
 */
export function projectNarrativeGraph(
  input: NarrativeProjectionInput,
): NarrativeProjectionResult {
  const graph = input.graph;
  const horizon = input.horizon;
  if (
    typeof horizon !== "number" ||
    !Number.isInteger(horizon) ||
    horizon < 0
  ) {
    throw new Error("horizon must be a non-negative integer.");
  }
  const charOffset = input.charOffset;
  if (
    charOffset !== undefined &&
    (typeof charOffset !== "number" ||
      !Number.isInteger(charOffset) ||
      charOffset < 0)
  ) {
    throw new Error("charOffset must be a non-negative integer when provided.");
  }
  const scopeFilter = input.scopeId;
  if (
    scopeFilter !== undefined &&
    (typeof scopeFilter !== "string" || scopeFilter.trim().length === 0)
  ) {
    throw new Error("scopeId must be a non-empty string when provided.");
  }
  const rawQuery = input.query ?? "";
  if (typeof rawQuery !== "string") {
    throw new Error("query must be a string.");
  }
  if (rawQuery.length > NARRATIVE_MAX_QUERY_CHARS) {
    throw new Error(
      `query must be at most ${NARRATIVE_MAX_QUERY_CHARS} characters.`,
    );
  }
  const kindFilter = input.kind ?? "all";
  if (!PROJECTION_KIND_FILTERS.has(kindFilter)) {
    throw new Error(
      `Unsupported projection kind filter: ${String(kindFilter)}`,
    );
  }
  const limit = input.limit ?? NARRATIVE_DEFAULT_LIMIT;
  if (
    typeof limit !== "number" ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > NARRATIVE_MAX_LIMIT
  ) {
    throw new Error(
      `limit must be an integer between 1 and ${NARRATIVE_MAX_LIMIT}.`,
    );
  }

  const visibleAnchors = new Map<string, NarrativeEvidenceAnchor>();
  for (const anchor of graph.evidence_anchors) {
    if (
      isRevealedAt(
        anchor.reveal_ordinal,
        anchor.reveal_char_end,
        horizon,
        charOffset,
      )
    ) {
      visibleAnchors.set(anchor.evidence_id, anchor);
    }
  }

  const hasScopes = graph.scopes.length > 0;
  const revealedScopes = graph.scopes.filter((scope) =>
    isRevealedAt(
      scope.first_reveal,
      scope.reveal_char_end,
      horizon,
      charOffset,
    ),
  );
  const revealedScopeMap = new Map(
    revealedScopes.map((scope) => [scope.scope_id, scope]),
  );
  const ancestorVisible = (scope: NarrativeScope): boolean => {
    const visited = new Set<string>([scope.scope_id]);
    let parentId = scope.parent_scope_id;
    while (parentId !== undefined) {
      if (visited.has(parentId)) {
        return false;
      }
      visited.add(parentId);
      const parent = revealedScopeMap.get(parentId);
      if (parent === undefined) {
        return false;
      }
      parentId = parent.parent_scope_id;
    }
    return true;
  };
  const visibleScopes = revealedScopes.filter(ancestorVisible);
  const visibleScopeMap = new Map(
    visibleScopes.map((scope) => [scope.scope_id, scope]),
  );
  const isScopeAllowed = (scopeId: string | undefined): boolean => {
    const effectiveScopeId = scopeId ?? NARRATIVE_DEFAULT_SCOPE_ID;
    if (scopeFilter !== undefined && effectiveScopeId !== scopeFilter) {
      return false;
    }
    if (hasScopes && !visibleScopeMap.has(effectiveScopeId)) {
      return false;
    }
    return true;
  };

  const visibleEntities = new Map<string, NarrativeEntity>();
  for (const entity of graph.entities) {
    if (
      isRevealedAt(
        entity.first_reveal,
        entity.reveal_char_end,
        horizon,
        charOffset,
      ) &&
      isScopeAllowed(entity.scope_id)
    ) {
      visibleEntities.set(entity.entity_id, entity);
    }
  }

  const visibleNamesByEntity = new Map<string, NarrativeEntityName[]>();
  const visibleNameIds = new Set<string>();
  for (const name of graph.entity_names) {
    if (!visibleEntities.has(name.entity_id)) {
      continue;
    }
    if (
      !isRevealedAt(
        name.first_reveal,
        name.reveal_char_end,
        horizon,
        charOffset,
      )
    ) {
      continue;
    }
    if (
      name.evidence_anchor_id !== undefined &&
      !visibleAnchors.has(name.evidence_anchor_id)
    ) {
      continue;
    }
    const list = visibleNamesByEntity.get(name.entity_id) ?? [];
    list.push(name);
    visibleNamesByEntity.set(name.entity_id, list);
    visibleNameIds.add(name.name_id);
  }
  for (const list of visibleNamesByEntity.values()) {
    list.sort(compareNames);
  }

  const entityDisplayNames = new Map<string, string | null>();
  for (const entity of visibleEntities.values()) {
    const names = visibleNamesByEntity.get(entity.entity_id) ?? [];
    const canonical =
      entity.canonical_name_id !== undefined
        ? names.find((name) => name.name_id === entity.canonical_name_id)
        : undefined;
    const chosen = canonical ?? names[0];
    entityDisplayNames.set(entity.entity_id, chosen?.display_text ?? null);
  }

  const visibleLinks: NarrativeIdentityLink[] = [];
  for (const link of graph.identity_links) {
    if (
      !isRevealedAt(
        link.first_reveal,
        link.reveal_char_end,
        horizon,
        charOffset,
      )
    ) {
      continue;
    }
    if (!isScopeAllowed(link.scope_id)) {
      continue;
    }
    if (
      !visibleEntities.has(link.entity_ids[0]) ||
      !visibleEntities.has(link.entity_ids[1])
    ) {
      continue;
    }
    if (
      link.evidence_anchor_id !== undefined &&
      !visibleAnchors.has(link.evidence_anchor_id)
    ) {
      continue;
    }
    visibleLinks.push(link);
  }
  visibleLinks.sort((left, right) =>
    compareLexical(left.link_id, right.link_id),
  );

  const dsuParent = new Map<string, string>();
  for (const entityId of visibleEntities.keys()) {
    dsuParent.set(entityId, entityId);
  }
  const findRoot = (entityId: string): string => {
    let root = entityId;
    let guard = 0;
    while (guard < dsuParent.size + 1) {
      const parent = dsuParent.get(root);
      if (parent === undefined || parent === root) {
        break;
      }
      root = parent;
      guard += 1;
    }
    let current = entityId;
    guard = 0;
    while (current !== root && guard < dsuParent.size + 1) {
      const next = dsuParent.get(current) ?? root;
      dsuParent.set(current, root);
      current = next;
      guard += 1;
    }
    return root;
  };
  const unionEntities = (leftId: string, rightId: string): void => {
    const leftRoot = findRoot(leftId);
    const rightRoot = findRoot(rightId);
    if (leftRoot === rightRoot) {
      return;
    }
    const leftEntity = visibleEntities.get(leftRoot);
    const rightEntity = visibleEntities.get(rightRoot);
    if (leftEntity === undefined || rightEntity === undefined) {
      return;
    }
    if (compareEntityReveal(leftEntity, rightEntity) <= 0) {
      dsuParent.set(rightRoot, leftRoot);
    } else {
      dsuParent.set(leftRoot, rightRoot);
    }
  };
  const isCollapsingLink = (link: NarrativeIdentityLink): boolean => {
    const epistemicStatus = link.epistemic_status ?? "OBSERVED";
    return (
      link.kind === "CONFIRMED" &&
      epistemicStatus === "OBSERVED" &&
      link.relation !== "DISTINCT" &&
      link.frame_id === undefined &&
      link.hypothesis_frame === undefined
    );
  };
  const linkCollapsed = new Map<string, boolean>();
  for (const link of visibleLinks) {
    const collapsed = isCollapsingLink(link);
    linkCollapsed.set(link.link_id, collapsed);
    if (collapsed) {
      unionEntities(link.entity_ids[0], link.entity_ids[1]);
    }
  }
  const resolvedEntityIds = new Map<string, string>();
  for (const entityId of visibleEntities.keys()) {
    resolvedEntityIds.set(entityId, findRoot(entityId));
  }

  const visibleEvents = new Map<string, NarrativeProjectedEventItem>();
  for (const event of graph.events) {
    if (
      !isRevealedAt(
        event.first_reveal,
        event.reveal_char_end,
        horizon,
        charOffset,
      )
    ) {
      continue;
    }
    if (!isScopeAllowed(event.scope_id)) {
      continue;
    }
    const evidenceIds = event.evidence_anchor_ids ?? [];
    if (evidenceIds.some((evidenceId) => !visibleAnchors.has(evidenceId))) {
      continue;
    }
    const participantIds = (event.participant_ids ?? []).filter((entityId) =>
      visibleEntities.has(entityId),
    );
    visibleEvents.set(event.event_id, {
      itemKind: "event",
      event_id: event.event_id,
      event_type: event.event_type,
      first_reveal: event.first_reveal,
      scope_id: event.scope_id ?? NARRATIVE_DEFAULT_SCOPE_ID,
      participant_ids: participantIds,
      ...(event.story_time !== undefined
        ? { story_time: event.story_time }
        : {}),
      evidence_anchor_ids: evidenceIds,
    });
  }

  const knownVisibility = new Map<string, boolean>();
  const recordKnown = (id: string, visible: boolean): void => {
    knownVisibility.set(id, visible);
  };
  for (const scope of graph.scopes) {
    recordKnown(scope.scope_id, visibleScopeMap.has(scope.scope_id));
  }
  for (const entity of graph.entities) {
    recordKnown(entity.entity_id, visibleEntities.has(entity.entity_id));
  }
  for (const name of graph.entity_names) {
    recordKnown(name.name_id, visibleNameIds.has(name.name_id));
  }
  for (const anchor of graph.evidence_anchors) {
    recordKnown(anchor.evidence_id, visibleAnchors.has(anchor.evidence_id));
  }
  for (const link of graph.identity_links) {
    recordKnown(
      link.link_id,
      visibleLinks.some((item) => item.link_id === link.link_id),
    );
  }
  for (const event of graph.events) {
    recordKnown(event.event_id, visibleEvents.has(event.event_id));
  }

  const allAssertionIds = new Set(
    graph.assertions.map((assertion) => assertion.assertion_id),
  );
  const candidateAssertions = new Map<string, NarrativeAssertion>();
  for (const assertion of graph.assertions) {
    if (
      !isRevealedAt(
        assertion.first_reveal,
        assertion.reveal_char_end,
        horizon,
        charOffset,
      )
    ) {
      continue;
    }
    if (!isScopeAllowed(assertion.scope_id)) {
      continue;
    }
    if (!visibleAnchors.has(assertion.evidence_anchor_id)) {
      continue;
    }
    if (!visibleEntities.has(assertion.subject_id)) {
      continue;
    }
    if (
      assertion.object_ref.entity_id !== undefined &&
      !visibleEntities.has(assertion.object_ref.entity_id)
    ) {
      continue;
    }
    if (
      assertion.attribution.speaker_id !== undefined &&
      !visibleEntities.has(assertion.attribution.speaker_id)
    ) {
      continue;
    }
    candidateAssertions.set(assertion.assertion_id, assertion);
  }

  const transitionStateByAssertion = new Map<
    string,
    {
      readonly status: NarrativeEpistemicStatus;
      readonly transitions: readonly ProjectedNarrativeTransition[];
    }
  >();
  const computeTransitionState = (
    assertion: NarrativeAssertion,
  ): {
    readonly status: NarrativeEpistemicStatus;
    readonly transitions: readonly ProjectedNarrativeTransition[];
  } => {
    const visibleTransitions = graph.assertion_transitions
      .filter((transition) => {
        if (transition.assertion_id !== assertion.assertion_id) {
          return false;
        }
        if (
          !isRevealedAt(
            transition.reveal_ordinal,
            transition.reveal_char_end,
            horizon,
            charOffset,
          )
        ) {
          return false;
        }
        if (
          transition.evidence_anchor_id !== undefined &&
          !visibleAnchors.has(transition.evidence_anchor_id)
        ) {
          return false;
        }
        return true;
      })
      .sort(compareTransitions);
    let status = assertion.epistemic_status;
    const projected: ProjectedNarrativeTransition[] = [];
    for (const transition of visibleTransitions) {
      status = transition.status;
      projected.push({
        transition_id: transition.transition_id,
        reveal_ordinal: transition.reveal_ordinal,
        status: transition.status,
        ...(transition.evidence_anchor_id !== undefined
          ? { evidence_anchor_id: transition.evidence_anchor_id }
          : {}),
        ...(transition.reason !== undefined
          ? { reason: transition.reason }
          : {}),
      });
    }
    return { status, transitions: projected };
  };

  let changed = true;
  while (changed) {
    changed = false;
    for (const assertion of candidateAssertions.values()) {
      transitionStateByAssertion.set(
        assertion.assertion_id,
        computeTransitionState(assertion),
      );
    }
    const toRemove: string[] = [];
    for (const assertion of candidateAssertions.values()) {
      const premises = assertion.premise_refs ?? [];
      let invalid = false;
      for (const premiseRef of premises) {
        if (knownVisibility.get(premiseRef) === false) {
          invalid = true;
          break;
        }
        if (allAssertionIds.has(premiseRef)) {
          if (!candidateAssertions.has(premiseRef)) {
            invalid = true;
            break;
          }
          const premiseStatus =
            transitionStateByAssertion.get(premiseRef)?.status;
          if (
            premiseStatus === "CONTRADICTED" ||
            premiseStatus === "RETRACTED"
          ) {
            invalid = true;
            break;
          }
        }
      }
      if (invalid) {
        toRemove.push(assertion.assertion_id);
      }
    }
    for (const assertionId of toRemove) {
      candidateAssertions.delete(assertionId);
      transitionStateByAssertion.delete(assertionId);
      changed = true;
    }
  }

  const visibleAssertions = new Map<string, NarrativeProjectedAssertionItem>();
  for (const assertion of candidateAssertions.values()) {
    const state =
      transitionStateByAssertion.get(assertion.assertion_id) ??
      computeTransitionState(assertion);
    const anchor = visibleAnchors.get(assertion.evidence_anchor_id);
    if (anchor === undefined) {
      continue;
    }
    const objectEntityId = assertion.object_ref.entity_id;
    const objectDisplayName =
      objectEntityId !== undefined
        ? (entityDisplayNames.get(objectEntityId) ?? undefined)
        : undefined;
    const projectedAttribution = projectVisibleAttribution(
      assertion.attribution,
      visibleAnchors,
    );
    const projectedQualifier = projectVisibleQualifier(
      assertion.qualifier,
      visibleEntities,
    );
    visibleAssertions.set(assertion.assertion_id, {
      itemKind: "assertion",
      assertion_id: assertion.assertion_id,
      subject_id: assertion.subject_id,
      subject_display_name:
        entityDisplayNames.get(assertion.subject_id) ?? null,
      predicate: assertion.predicate,
      object_ref: assertion.object_ref,
      ...(objectDisplayName !== undefined
        ? { object_display_name: objectDisplayName }
        : {}),
      attribution: projectedAttribution,
      initial_epistemic_status: assertion.epistemic_status,
      epistemic_status: state.status,
      first_reveal: assertion.first_reveal,
      scope_id: assertion.scope_id ?? NARRATIVE_DEFAULT_SCOPE_ID,
      ...(projectedQualifier !== undefined
        ? { qualifier: projectedQualifier }
        : {}),
      evidence: projectEvidenceAnchor(anchor),
      transitions: state.transitions,
    });
  }

  const visibleOverlays: NarrativeProjectedOverlayItem[] = [];
  for (const overlay of graph.user_overlays) {
    const visibleByPolicy =
      overlay.visibility === "ALWAYS" || overlay.created_at_reveal <= horizon;
    if (!visibleByPolicy) {
      continue;
    }
    let targetVisible = false;
    switch (overlay.object_type) {
      case "ENTITY":
        targetVisible = visibleEntities.has(overlay.object_id);
        break;
      case "ASSERTION":
        targetVisible = visibleAssertions.has(overlay.object_id);
        break;
      case "EVENT":
        targetVisible = visibleEvents.has(overlay.object_id);
        break;
      case "EDGE":
        targetVisible = visibleLinks.some(
          (link) => link.link_id === overlay.object_id,
        );
        break;
    }
    if (!targetVisible) {
      continue;
    }
    visibleOverlays.push({
      itemKind: "overlay",
      overlay_id: overlay.overlay_id,
      object_type: overlay.object_type,
      object_id: overlay.object_id,
      kind: overlay.kind,
      payload: overlay.payload,
      created_at_reveal: overlay.created_at_reveal,
      visibility: overlay.visibility,
    });
  }

  const normalizedQuery = rawQuery.trim().toLowerCase().replace(/\s+/g, " ");
  const tokens = normalizedQuery.split(" ").filter((token) => token.length > 0);

  interface ScoredItem {
    readonly item: NarrativeProjectionItem;
    readonly score: number;
  }
  const candidates: ScoredItem[] = [];

  for (const entity of visibleEntities.values()) {
    const names = (visibleNamesByEntity.get(entity.entity_id) ?? []).map(
      (name): ProjectedNarrativeName => ({
        name_id: name.name_id,
        entity_id: name.entity_id,
        display_text: name.display_text,
        name_kind: name.name_kind,
        first_reveal: name.first_reveal,
      }),
    );
    const displayName = entityDisplayNames.get(entity.entity_id) ?? null;
    const item: NarrativeProjectedEntityItem = {
      itemKind: "entity",
      entity_id: entity.entity_id,
      entity_type: entity.entity_type,
      display_name: displayName,
      resolved_entity_id:
        resolvedEntityIds.get(entity.entity_id) ?? entity.entity_id,
      first_reveal: entity.first_reveal,
      scope_id: entity.scope_id ?? NARRATIVE_DEFAULT_SCOPE_ID,
      visible_names: names,
    };
    const texts = [
      entity.entity_id,
      entity.entity_type,
      ...(displayName !== null ? [displayName] : []),
      ...names.map((name) => name.display_text),
    ];
    candidates.push({
      item,
      score: scoreTexts(texts, normalizedQuery, tokens),
    });
  }

  for (const assertion of visibleAssertions.values()) {
    const objectEntityId = assertion.object_ref.entity_id;
    const objectText =
      objectEntityId !== undefined
        ? (assertion.object_display_name ?? objectEntityId)
        : (assertion.object_ref.literal ?? "");
    const speakerId = assertion.attribution.speaker_id;
    const speakerName =
      speakerId !== undefined
        ? (entityDisplayNames.get(speakerId) ?? speakerId)
        : "";
    const texts = [
      assertion.assertion_id,
      assertion.subject_id,
      assertion.subject_display_name ?? "",
      assertion.predicate,
      objectText,
      assertion.object_ref.unit ?? "",
      assertion.attribution.kind,
      speakerId ?? "",
      speakerName,
      assertion.initial_epistemic_status,
      assertion.epistemic_status,
      assertion.qualifier?.story_time ?? "",
      assertion.qualifier?.diegetic_layer ?? "",
      assertion.qualifier?.hypothesis_frame ?? "",
      assertion.qualifier?.episode_id ?? "",
      assertion.qualifier?.generation_era ?? "",
      assertion.qualifier?.storyline ?? "",
      assertion.qualifier?.doc_id ?? "",
    ];
    candidates.push({
      item: assertion,
      score: scoreTexts(texts, normalizedQuery, tokens),
    });
  }

  for (const event of visibleEvents.values()) {
    const participantNames = event.participant_ids.flatMap((entityId) => {
      const display = entityDisplayNames.get(entityId);
      return display !== undefined && display !== null
        ? [entityId, display]
        : [entityId];
    });
    const texts = [
      event.event_id,
      event.event_type,
      event.story_time?.expression ?? "",
      event.story_time?.kind ?? "",
      ...participantNames,
    ];
    candidates.push({
      item: event,
      score: scoreTexts(texts, normalizedQuery, tokens),
    });
  }

  for (const link of visibleLinks) {
    const collapsed = linkCollapsed.get(link.link_id) ?? false;
    const epistemicStatus = link.epistemic_status ?? "OBSERVED";
    const relation: NarrativeIdentityRelation = link.relation ?? "SAME_AS";
    const item: NarrativeProjectedIdentityLinkItem = {
      itemKind: "identity_link",
      link_id: link.link_id,
      entity_ids: link.entity_ids,
      kind: link.kind,
      epistemic_status: epistemicStatus,
      relation,
      collapsed,
      first_reveal: link.first_reveal,
    };
    const names = link.entity_ids.flatMap((entityId) => {
      const display = entityDisplayNames.get(entityId);
      return display !== undefined && display !== null
        ? [entityId, display]
        : [entityId];
    });
    const texts = [
      link.link_id,
      link.kind,
      epistemicStatus,
      relation,
      ...names,
    ];
    candidates.push({
      item,
      score: scoreTexts(texts, normalizedQuery, tokens),
    });
  }

  const scopeItems = visibleScopes.filter(
    (scope) => scopeFilter === undefined || scope.scope_id === scopeFilter,
  );
  for (const scope of scopeItems) {
    const item: NarrativeProjectedScopeItem = {
      itemKind: "scope",
      scope_id: scope.scope_id,
      scope_kind: scope.scope_kind,
      label: scope.label,
      status: scope.status,
      first_reveal: scope.first_reveal,
      ...(scope.parent_scope_id !== undefined
        ? { parent_scope_id: scope.parent_scope_id }
        : {}),
    };
    const texts = [
      scope.scope_id,
      scope.scope_kind,
      scope.label,
      scope.status,
      scope.parent_scope_id ?? "",
    ];
    candidates.push({
      item,
      score: scoreTexts(texts, normalizedQuery, tokens),
    });
  }

  for (const overlay of visibleOverlays) {
    const payloadTexts: string[] = [];
    for (const [key, value] of Object.entries(overlay.payload)) {
      if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      ) {
        payloadTexts.push(`${key} ${String(value)}`);
      }
    }
    const texts = [
      overlay.overlay_id,
      overlay.kind,
      overlay.object_type,
      overlay.object_id,
      ...payloadTexts,
    ];
    candidates.push({
      item: overlay,
      score: scoreTexts(texts, normalizedQuery, tokens),
    });
  }

  const matched = candidates
    .filter((candidate) => {
      if (kindFilter !== "all" && candidate.item.itemKind !== kindFilter) {
        return false;
      }
      if (normalizedQuery.length > 0 && candidate.score <= 0) {
        return false;
      }
      return true;
    })
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }
      const kindDiff =
        KIND_ORDER[left.item.itemKind] - KIND_ORDER[right.item.itemKind];
      if (kindDiff !== 0) {
        return kindDiff;
      }
      return compareLexical(
        getProjectionItemId(left.item),
        getProjectionItemId(right.item),
      );
    });

  const items = matched.slice(0, limit).map((candidate) => candidate.item);
  return {
    kind: "mixu-narrative-projection",
    graphSchemaVersion: 1,
    workId: graph.work_id ?? null,
    editionId: graph.edition_id ?? null,
    horizon: {
      ordinal: horizon,
      ...(charOffset !== undefined ? { charOffset } : {}),
    },
    scopeId: scopeFilter ?? null,
    query: rawQuery.trim(),
    kindFilter,
    items,
    matchedCount: matched.length,
    returnedCount: items.length,
    truncated: matched.length > items.length,
    limit,
  };
}

function sanitizeTitle(rawTitle: string | undefined, filePath: string): string {
  const candidate =
    rawTitle !== undefined && rawTitle.trim().length > 0
      ? rawTitle.trim()
      : (() => {
          const normalized = filePath.replaceAll("\\", "/");
          const segment = normalized.split("/").pop() ?? "";
          return segment.trim().length > 0 ? segment.trim() : "Narrative Graph";
        })();
  let output = "";
  for (let index = 0; index < candidate.length; index += 1) {
    const code = candidate.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      output += " ";
    } else {
      output += candidate[index] ?? "";
    }
  }
  const trimmed = output.trim();
  if (trimmed.length === 0) {
    return "Narrative Graph";
  }
  return trimmed.slice(0, 200);
}

function normalizeWhitespace(value: string): string {
  let output = "";
  for (let index = 0; index < value.length; index += 1) {
    const ch = value[index] ?? "";
    const code = value.charCodeAt(index);
    if (ch === "\r") {
      if (value[index + 1] === "\n") {
        index += 1;
      }
      output += " ";
      continue;
    }
    if (ch === "\n" || ch === "\t") {
      output += " ";
      continue;
    }
    if (code <= 0x08 || code === 0x0b || code === 0x0c) {
      continue;
    }
    if ((code >= 0x0e && code <= 0x1f) || code === 0x7f) {
      continue;
    }
    output += ch;
  }
  return output.replace(/\s+/g, " ").trim();
}

function truncatePlainText(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }
  return `${value.slice(0, Math.max(0, maxChars - 1))}…`;
}

function escapeMarkdownText(value: string): string {
  const singleLine = normalizeWhitespace(value);
  return singleLine
    .replaceAll("\\", "\\\\")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("|", "\\|")
    .replaceAll("`", "\\`")
    .replaceAll("*", "\\*")
    .replaceAll("_", "\\_")
    .replaceAll("[", "\\[")
    .replaceAll("]", "\\]")
    .replaceAll("#", "\\#");
}

function formatObjectRefForMarkdown(
  item: NarrativeProjectedAssertionItem,
): string {
  const ref = item.object_ref;
  if (ref.entity_id !== undefined) {
    const display = item.object_display_name;
    const label =
      display !== undefined && display.length > 0
        ? `${display} (${ref.entity_id})`
        : ref.entity_id;
    return `entity ${label}`;
  }
  const literal = ref.literal ?? "";
  const unit = ref.unit !== undefined ? ` ${ref.unit}` : "";
  return `literal "${literal}"${unit}`;
}

function formatEvidenceForMarkdown(
  evidence: ProjectedNarrativeEvidence,
): string {
  const locator = evidence.locator;
  const labelParts = [
    locator.title !== undefined && locator.title.length > 0
      ? locator.title
      : locator.href,
    `${locator.href}`,
  ];
  const label = Array.from(new Set(labelParts)).join(" @ ");
  const excerpt =
    evidence.excerpt !== undefined
      ? ` — "${truncatePlainText(evidence.excerpt, 200)}"`
      : "";
  return `${label} [${evidence.excerpt_policy}]${excerpt}`;
}

function renderProjectionMarkdown(
  result: NarrativeProjectionResult,
  title: string,
): NarrativeViewerRenderResult {
  const lines: string[] = [`# ${escapeMarkdownText(title)}`, ""];
  lines.push(`- **Work:** ${escapeMarkdownText(result.workId ?? "unknown")}`);
  lines.push(
    `- **Edition:** ${escapeMarkdownText(result.editionId ?? "unknown")}`,
  );
  const horizonLine =
    result.horizon.charOffset !== undefined
      ? `ordinal ${result.horizon.ordinal}, char offset ${result.horizon.charOffset}`
      : `ordinal ${result.horizon.ordinal}`;
  lines.push(`- **Reader horizon:** ${horizonLine}`);
  lines.push(
    `- **Scope filter:** ${escapeMarkdownText(result.scopeId ?? "all visible scopes")}`,
  );
  lines.push(
    `- **Query:** ${result.query.length > 0 ? escapeMarkdownText(result.query) : "(all visible records)"}`,
  );
  lines.push(
    `- **Visible matches:** showing ${result.returnedCount} of ${result.matchedCount}${result.truncated ? " (truncated)" : ""}`,
  );
  lines.push("");

  const sectionDefinitions: readonly {
    readonly kind: NarrativeProjectionItemKind;
    readonly title: string;
  }[] = [
    { kind: "entity", title: "Entities" },
    { kind: "assertion", title: "Assertions" },
    { kind: "event", title: "Events" },
    { kind: "identity_link", title: "Identity Links" },
    { kind: "scope", title: "Scopes" },
    { kind: "overlay", title: "Reader Overlays" },
  ];

  for (const section of sectionDefinitions) {
    const items = result.items.filter((item) => item.itemKind === section.kind);
    if (items.length === 0) {
      continue;
    }
    lines.push(`## ${section.title} (${items.length})`);
    for (const item of items) {
      switch (item.itemKind) {
        case "entity": {
          const display =
            item.display_name !== null
              ? item.display_name
              : "(unnamed visible entity)";
          const namesText =
            item.visible_names.length > 1
              ? `; visible names: ${item.visible_names
                  .map((name) => escapeMarkdownText(name.display_text))
                  .join(", ")}`
              : "";
          const resolvedText =
            item.resolved_entity_id !== item.entity_id
              ? `; resolved identity ${escapeMarkdownText(item.resolved_entity_id)}`
              : "";
          lines.push(
            `- **${escapeMarkdownText(display)}** — id ${escapeMarkdownText(item.entity_id)}; ${escapeMarkdownText(item.entity_type)}; first reveal ${item.first_reveal}; scope ${escapeMarkdownText(item.scope_id)}${resolvedText}${namesText}`,
          );
          break;
        }
        case "assertion": {
          const subject = item.subject_display_name ?? item.subject_id;
          const initial =
            item.initial_epistemic_status !== item.epistemic_status
              ? ` (initial ${escapeMarkdownText(item.initial_epistemic_status)})`
              : "";
          const speakerText =
            item.attribution.speaker_id !== undefined
              ? ` by ${escapeMarkdownText(item.attribution.speaker_id)}`
              : "";
          const transitionsText =
            item.transitions.length > 0
              ? `; transitions: ${item.transitions
                  .map(
                    (transition) =>
                      `${escapeMarkdownText(transition.status)} at r=${transition.reveal_ordinal}`,
                  )
                  .join(", ")}`
              : "";
          lines.push(
            `- **${escapeMarkdownText(subject)}** ${escapeMarkdownText(item.predicate)} ${escapeMarkdownText(formatObjectRefForMarkdown(item))} (id ${escapeMarkdownText(item.assertion_id)}) — status **${escapeMarkdownText(item.epistemic_status)}**${initial}; attribution ${escapeMarkdownText(item.attribution.kind)}${speakerText}; first reveal ${item.first_reveal}; evidence ${escapeMarkdownText(formatEvidenceForMarkdown(item.evidence))}${transitionsText}`,
          );
          break;
        }
        case "event": {
          const participants =
            item.participant_ids.length > 0
              ? `; participants: ${item.participant_ids
                  .map((id) => escapeMarkdownText(id))
                  .join(", ")}`
              : "";
          const storyTime =
            item.story_time !== undefined
              ? `; story time: ${escapeMarkdownText(
                  item.story_time.expression ?? item.story_time.kind,
                )}`
              : "";
          const evidence =
            item.evidence_anchor_ids.length > 0
              ? `; evidence: ${item.evidence_anchor_ids
                  .map((id) => escapeMarkdownText(id))
                  .join(", ")}`
              : "";
          lines.push(
            `- **${escapeMarkdownText(item.event_id)}** — ${escapeMarkdownText(item.event_type)}; first reveal ${item.first_reveal}; scope ${escapeMarkdownText(item.scope_id)}${storyTime}${participants}${evidence}`,
          );
          break;
        }
        case "identity_link": {
          lines.push(
            `- **${escapeMarkdownText(item.link_id)}** — ${escapeMarkdownText(item.kind)} (${escapeMarkdownText(item.relation)}, ${escapeMarkdownText(item.epistemic_status)}), collapsed: ${item.collapsed ? "yes" : "no"}; ${escapeMarkdownText(item.entity_ids[0])} ↔ ${escapeMarkdownText(item.entity_ids[1])}; first reveal ${item.first_reveal}`,
          );
          break;
        }
        case "scope": {
          const parentText =
            item.parent_scope_id !== undefined
              ? `; parent ${escapeMarkdownText(item.parent_scope_id)}`
              : "";
          lines.push(
            `- **${escapeMarkdownText(item.label)}** — ${escapeMarkdownText(item.scope_id)}; kind ${escapeMarkdownText(item.scope_kind)}; status ${escapeMarkdownText(item.status)}; first reveal ${item.first_reveal}${parentText}`,
          );
          break;
        }
        case "overlay": {
          lines.push(
            `- **${escapeMarkdownText(item.overlay_id)}** — ${escapeMarkdownText(item.kind)} on ${escapeMarkdownText(item.object_type)} ${escapeMarkdownText(item.object_id)}; visibility ${escapeMarkdownText(item.visibility)}; created at reveal ${item.created_at_reveal}`,
          );
          break;
        }
      }
    }
    lines.push("");
  }

  const summary = `Showing ${result.returnedCount} of ${result.matchedCount} visible match${result.matchedCount === 1 ? "" : "es"} at reader horizon ${result.horizon.ordinal}${result.truncated ? " (truncated)" : ""}.`;
  const markdown = `${lines.join("\n").trimEnd()}\n`;
  return {
    kind: "markdown",
    title,
    markdown,
    summary,
  };
}

function buildViewerErrorResult(
  filePath: string,
  titleOverride: string | undefined,
  message: string,
): NarrativeViewerRenderResult {
  const title = sanitizeTitle(titleOverride, filePath);
  const safeMessage = escapeMarkdownText(truncatePlainText(message, 300));
  return {
    kind: "markdown",
    title,
    markdown: `# ${escapeMarkdownText(title)}\n\nUnable to render narrative graph: ${safeMessage}\n`,
    summary: "Narrative graph could not be rendered.",
  };
}

function resolveViewerContent(params: NarrativeViewerRenderParams): string {
  if (typeof params.contentText === "string" && params.contentText.length > 0) {
    return params.contentText;
  }
  if (
    typeof params.contentBase64 === "string" &&
    params.contentBase64.trim().length > 0
  ) {
    try {
      return Buffer.from(params.contentBase64, "base64").toString("utf8");
    } catch {
      return "";
    }
  }
  return typeof params.contentText === "string" ? params.contentText : "";
}

/**
 * Renders a narrative projection document (JSON containing `graph`, `horizon`,
 * and optional filters) as a sanitized Markdown custom panel at the requested
 * reader horizon, hiding all future records before rendering.
 *
 * Time Complexity: O(N log N) dominated by graph normalization and projection.
 * Space Complexity: O(N) proportional to normalized graph records.
 *
 * @param params Viewer render parameters carrying file content and metadata.
 * @returns Sanitized Markdown viewer payload (including safe error markdown).
 */
export function renderMixuNarrativeViewer(
  params: NarrativeViewerRenderParams,
): NarrativeViewerRenderResult {
  const filePath =
    typeof params.filePath === "string" && params.filePath.length > 0
      ? params.filePath
      : "narrative.json";
  const rawContent = resolveViewerContent(params);
  if (rawContent.length === 0) {
    return buildViewerErrorResult(
      filePath,
      undefined,
      "Document content is empty.",
    );
  }
  if (rawContent.length > NARRATIVE_MAX_VIEWER_SOURCE_CHARS) {
    return buildViewerErrorResult(
      filePath,
      undefined,
      `Document exceeds ${NARRATIVE_MAX_VIEWER_SOURCE_CHARS} characters.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawContent);
  } catch {
    return buildViewerErrorResult(
      filePath,
      undefined,
      "Document is not valid JSON.",
    );
  }
  if (!isPlainObject(parsed)) {
    return buildViewerErrorResult(
      filePath,
      undefined,
      "Document root must be a JSON object.",
    );
  }
  const titleOverride =
    typeof parsed.title === "string" ? parsed.title : undefined;
  try {
    const projectionInput = parseProjectionArguments(
      parsed,
      "Narrative viewer document",
    );
    const projection = projectNarrativeGraph(projectionInput);
    const title = sanitizeTitle(titleOverride, filePath);
    return renderProjectionMarkdown(projection, title);
  } catch (error) {
    return buildViewerErrorResult(
      filePath,
      titleOverride,
      error instanceof Error ? error.message : String(error),
    );
  }
}

const CANVAS_UNSCOPED_SCOPE_KEY = "__mixu_unscoped__";
const CANVAS_DEFAULT_LAYER_IDS = {
  background: "layer-background",
  default: "layer-default",
  foreground: "layer-foreground",
} as const;
const CANVAS_UNSAFE_MARKUP_PATTERNS: readonly RegExp[] = [
  /<\s*\/?\s*(?:script|iframe|object|embed|style|link|meta)\b/gi,
  /javascript\s*:/gi,
  /vbscript\s*:/gi,
  /data\s*:\s*text\/html/gi,
];
const CANVAS_PARAM_KEYS: ReadonlySet<string> = new Set([
  "horizon",
  "charOffset",
  "scopeId",
  "query",
  "kind",
  "limit",
]);
const CANVAS_ENTITY_PALETTE: Readonly<
  Record<string, { readonly fill: string; readonly stroke: string }>
> = {
  PERSON: { fill: "#eff6ff", stroke: "#2563eb" },
  PERSONA: { fill: "#f5f3ff", stroke: "#7c3aed" },
  LOCATION: { fill: "#ecfdf5", stroke: "#059669" },
  ORGANIZATION: { fill: "#fffbeb", stroke: "#d97706" },
  OBJECT: { fill: "#ecfeff", stroke: "#0891b2" },
  TEXT_WORK: { fill: "#fdf2f8", stroke: "#db2777" },
  MOTIF: { fill: "#f7fee7", stroke: "#65a30d" },
};
const CANVAS_ASSERTION_PALETTE: Readonly<
  Record<string, { readonly fill: string; readonly stroke: string }>
> = {
  OBSERVED: { fill: "#ecfdf5", stroke: "#0f766e" },
  CLAIMED: { fill: "#fffbeb", stroke: "#b45309" },
  INFERRED: { fill: "#f5f3ff", stroke: "#7c3aed" },
  CORROBORATED: { fill: "#ecfdf5", stroke: "#15803d" },
  CONTRADICTED: { fill: "#fef2f2", stroke: "#b91c1c" },
  RETRACTED: { fill: "#f8fafc", stroke: "#6b7280" },
  UNRESOLVED: { fill: "#fefce8", stroke: "#a16207" },
};
const CANVAS_GROUP_COLORS: readonly string[] = [
  "#64748b",
  "#2563eb",
  "#7c3aed",
  "#059669",
  "#d97706",
  "#0891b2",
  "#db2777",
];
const CANVAS_NODE_SIZES: Readonly<
  Record<string, { readonly width: number; readonly height: number }>
> = {
  "mixu.scope": { width: 280, height: 112 },
  "mixu.entity": { width: 260, height: 118 },
  "mixu.assertion": { width: 300, height: 166 },
  "mixu.event": { width: 280, height: 132 },
  "mixu.overlay": { width: 280, height: 130 },
  evidence: { width: 280, height: 138 },
  control: { width: 360, height: 220 },
};
const CANVAS_GRID_COLUMNS = 3;
const CANVAS_CELL_WIDTH = 336;
const CANVAS_CELL_HEIGHT = 212;
const CANVAS_GROUP_PADDING = 32;
const CANVAS_GROUP_HEADER = 72;
const CANVAS_GROUP_GAP = 72;

interface CanvasProjectionOverrides {
  readonly horizon?: number;
  readonly charOffset?: number;
  readonly scopeId?: string;
  readonly query?: string;
  readonly kind?: NarrativeProjectionKindFilter;
  readonly limit?: number;
  readonly ignoredCount: number;
}

interface CanvasMemberDraft {
  readonly nodeId: string;
  readonly type: string;
  readonly width: number;
  readonly height: number;
  readonly data: Record<string, unknown>;
  readonly style?: Record<string, unknown>;
  readonly layerId: string;
  readonly zIndex: number;
}

interface CanvasGroupDraft {
  readonly scopeKey: string;
  readonly groupId: string;
  readonly title: string;
  readonly color: string;
  readonly members: CanvasMemberDraft[];
}

function basenamePath(rawPath: string): string {
  const normalized = rawPath.replaceAll("\\", "/");
  const segments = normalized.split("/");
  return segments[segments.length - 1] ?? "";
}

/**
 * Sanitizes plain text for Canvas document strings by normalizing whitespace
 * and control characters, stripping forbidden HTML/URI markup, escaping angle
 * brackets/ampersands, and truncating to a bounded length.
 *
 * Time Complexity: O(L) in the input string length.
 * Space Complexity: O(L).
 *
 * @param value Raw text value.
 * @param maxChars Maximum output character count.
 * @returns Safe plain text string.
 */
function sanitizeCanvasText(value: string, maxChars: number): string {
  const boundedInput = value.slice(0, Math.max(maxChars * 4, 1024));
  let text = normalizeWhitespace(boundedInput);
  for (const pattern of CANVAS_UNSAFE_MARKUP_PATTERNS) {
    text = text.replace(pattern, " ");
  }
  text = text
    .replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= maxChars) {
    return compact;
  }
  if (maxChars <= 1) {
    return compact.slice(0, Math.max(0, maxChars));
  }
  return `${compact.slice(0, maxChars - 1)}…`;
}

function stableCanvasHash(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ code, 0x85ebca6b) >>> 0;
    h2 = (h2 + h1) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function allocateCanvasId(
  prefix: string,
  rawKey: string,
  used: Set<string>,
): string {
  const slug = rawKey
    .replace(/[^A-Za-z0-9._:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const hash = stableCanvasHash(rawKey);
  const baseCandidate =
    slug.length > 0 ? `${prefix}-${slug}-${hash}` : `${prefix}-${hash}`;
  let base = baseCandidate.slice(0, 128);
  let candidate = base;
  let counter = 2;
  while (used.has(candidate)) {
    const suffix = `-${counter}`;
    base = baseCandidate.slice(0, 128 - suffix.length);
    candidate = `${base}${suffix}`;
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

function parseCanvasInteger(
  value: unknown,
  label: string,
  minimum: number,
  maximum?: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < minimum ||
    (maximum !== undefined && value > maximum)
  ) {
    const range =
      maximum === undefined
        ? `>= ${minimum}`
        : `between ${minimum} and ${maximum}`;
    throw new Error(`${label} must be an integer ${range}.`);
  }
  return value;
}

function parseCanvasParamOverrides(raw: unknown): CanvasProjectionOverrides {
  if (raw === undefined) {
    return { ignoredCount: 0 };
  }
  const record = expectPlainObject(raw, "Canvas projection params");
  let horizon: number | undefined;
  let charOffset: number | undefined;
  let scopeId: string | undefined;
  let query: string | undefined;
  let kind: NarrativeProjectionKindFilter | undefined;
  let limit: number | undefined;
  let ignoredCount = 0;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      throw new Error("Canvas projection params contains a forbidden key.");
    }
    if (!CANVAS_PARAM_KEYS.has(key)) {
      ignoredCount += 1;
      continue;
    }
    const value = record[key];
    if (value === undefined) {
      continue;
    }
    switch (key) {
      case "horizon":
        horizon = parseCanvasInteger(value, "params.horizon", 0);
        break;
      case "charOffset":
        charOffset = parseCanvasInteger(value, "params.charOffset", 0);
        break;
      case "scopeId":
        if (typeof value !== "string" || value.trim().length === 0) {
          throw new Error("params.scopeId must be a non-empty string.");
        }
        if (value.length > 1024) {
          throw new Error("params.scopeId must be at most 1024 characters.");
        }
        scopeId = value;
        break;
      case "query":
        if (typeof value !== "string") {
          throw new Error("params.query must be a string.");
        }
        if (value.length > NARRATIVE_MAX_QUERY_CHARS) {
          throw new Error(
            `params.query must be at most ${NARRATIVE_MAX_QUERY_CHARS} characters.`,
          );
        }
        query = value;
        break;
      case "kind":
        if (
          typeof value !== "string" ||
          !PROJECTION_KIND_FILTERS.has(value as NarrativeProjectionKindFilter)
        ) {
          throw new Error(
            "params.kind must be one of all, entity, assertion, event, scope, identity_link, or overlay.",
          );
        }
        kind = value as NarrativeProjectionKindFilter;
        break;
      case "limit":
        limit = parseCanvasInteger(
          value,
          "params.limit",
          1,
          NARRATIVE_MAX_LIMIT,
        );
        break;
      default:
        ignoredCount += 1;
        break;
    }
  }
  return {
    ...(horizon !== undefined ? { horizon } : {}),
    ...(charOffset !== undefined ? { charOffset } : {}),
    ...(scopeId !== undefined ? { scopeId } : {}),
    ...(query !== undefined ? { query } : {}),
    ...(kind !== undefined ? { kind } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ignoredCount,
  };
}

function readCanvasProjectionSource(
  raw: unknown,
): NarrativeCanvasProjectionSource {
  const record = expectPlainObject(raw, "Canvas projection source");
  const readString = (key: string): string | undefined => {
    const value = record[key];
    return typeof value === "string" ? value : undefined;
  };
  const path = readString("path");
  const relativePath = readString("relativePath");
  const extension = readString("extension");
  const mimeType = readString("mimeType");
  const contentText = readString("contentText");
  const contentBase64 = readString("contentBase64");
  const sourceSha256 = readString("sourceSha256");
  return {
    ...(path !== undefined ? { path } : {}),
    ...(relativePath !== undefined ? { relativePath } : {}),
    ...(extension !== undefined ? { extension } : {}),
    ...(mimeType !== undefined ? { mimeType } : {}),
    ...(contentText !== undefined ? { contentText } : {}),
    ...(contentBase64 !== undefined ? { contentBase64 } : {}),
    ...(sourceSha256 !== undefined ? { sourceSha256 } : {}),
  };
}

function resolveCanvasSourceContent(
  source: NarrativeCanvasProjectionSource,
): string {
  let rawContent: string;
  if (source.contentText !== undefined && source.contentText.length > 0) {
    rawContent = source.contentText;
  } else if (
    source.contentBase64 !== undefined &&
    source.contentBase64.trim().length > 0
  ) {
    const base64 = source.contentBase64;
    if (
      base64.length > 6_000_000 ||
      base64.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)
    ) {
      throw new Error("Narrative canvas source is not valid base64.");
    }
    let bytes: Buffer;
    try {
      bytes = Buffer.from(base64, "base64");
    } catch {
      throw new Error("Narrative canvas source is not valid base64.");
    }
    if (bytes.byteLength > 4_194_304) {
      throw new Error("Narrative canvas source exceeds 4194304 bytes.");
    }
    rawContent = bytes.toString("utf8");
  } else {
    throw new Error("Narrative canvas document content is empty.");
  }
  if (rawContent.length === 0) {
    throw new Error("Narrative canvas document content is empty.");
  }
  if (rawContent.length > NARRATIVE_MAX_VIEWER_SOURCE_CHARS) {
    throw new Error(
      `Narrative canvas document exceeds ${NARRATIVE_MAX_VIEWER_SOURCE_CHARS} characters.`,
    );
  }
  return rawContent;
}

function buildCanvasProjectionInput(
  parsed: Record<string, unknown>,
  overrides: CanvasProjectionOverrides,
): NarrativeProjectionInput {
  const hasGraphKey = Object.hasOwn(parsed, "graph");
  const wrapper: Record<string, unknown> = hasGraphKey
    ? parsed
    : { graph: parsed };
  const merged: Record<string, unknown> = { graph: wrapper.graph };
  if (hasGraphKey) {
    for (const key of [
      "horizon",
      "charOffset",
      "scopeId",
      "query",
      "kind",
      "limit",
    ] as const) {
      if (Object.hasOwn(parsed, key)) {
        merged[key] = parsed[key];
      }
    }
  }
  if (overrides.horizon !== undefined) {
    merged.horizon = overrides.horizon;
  }
  if (overrides.charOffset !== undefined) {
    merged.charOffset = overrides.charOffset;
  }
  if (overrides.scopeId !== undefined) {
    merged.scopeId = overrides.scopeId;
  }
  if (overrides.query !== undefined) {
    merged.query = overrides.query;
  }
  if (overrides.kind !== undefined) {
    merged.kind = overrides.kind;
  }
  if (overrides.limit !== undefined) {
    merged.limit = overrides.limit;
  }
  return parseProjectionArguments(merged, "Narrative canvas document");
}

function resolveNarrativeCanvasTitle(
  rawTitle: unknown,
  source: NarrativeCanvasProjectionSource,
): string {
  let candidate = typeof rawTitle === "string" ? rawTitle.trim() : "";
  if (candidate.length === 0) {
    candidate = basenamePath(source.relativePath ?? source.path ?? "");
  }
  if (/^(?:\/|\\\\|~[\\/]|[A-Za-z]:[\\/])/.test(candidate)) {
    candidate = basenamePath(candidate);
  }
  const sanitized = sanitizeCanvasText(candidate, 200);
  return sanitized.length > 0 ? sanitized : "Narrative Graph";
}

function sanitizeCanvasErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return sanitizeCanvasText(raw, 300) || "Narrative canvas projection failed.";
}

function groupColorForKey(scopeKey: string): string {
  let total = 0;
  for (let index = 0; index < scopeKey.length; index += 1) {
    total = (total + scopeKey.charCodeAt(index)) % 4096;
  }
  const color =
    CANVAS_GROUP_COLORS[total % CANVAS_GROUP_COLORS.length] ?? "#64748b";
  return color;
}

function formatCanvasEvidenceCitation(
  evidence: ProjectedNarrativeEvidence,
): string {
  const titleText =
    evidence.locator.title !== undefined
      ? sanitizeCanvasText(evidence.locator.title, 200)
      : "";
  const rawHref = evidence.locator.href;
  let hrefText = sanitizeCanvasText(rawHref, 200);
  if (/^(?:\/|\\\\|~[\\/]|[A-Za-z]:[\\/])/.test(rawHref)) {
    hrefText = sanitizeCanvasText(basenamePath(rawHref), 200);
  }
  const parts: string[] = [];
  if (titleText.length > 0 && titleText !== hrefText) {
    parts.push(titleText);
  }
  if (hrefText.length > 0) {
    parts.push(hrefText);
  }
  parts.push(`[${evidence.excerpt_policy}]`);
  return sanitizeCanvasText(parts.join(" @ "), 512);
}

function formatCanvasEvidenceSummary(
  evidence: ProjectedNarrativeEvidence,
): string {
  const citation = formatCanvasEvidenceCitation(evidence);
  const excerpt =
    evidence.excerpt !== undefined
      ? sanitizeCanvasText(evidence.excerpt, 600)
      : "";
  return sanitizeCanvasText(
    excerpt.length > 0 ? `${citation} - "${excerpt}"` : citation,
    1200,
  );
}

function formatCanvasQualifier(
  qualifier: NarrativeQualifier | undefined,
): string {
  if (qualifier === undefined) {
    return "";
  }
  const parts: string[] = [];
  if (qualifier.story_time !== undefined) {
    parts.push(`story_time=${qualifier.story_time}`);
  }
  if (qualifier.diegetic_layer !== undefined) {
    parts.push(`diegetic_layer=${qualifier.diegetic_layer}`);
  }
  if (qualifier.hypothesis_frame !== undefined) {
    parts.push(`hypothesis_frame=${qualifier.hypothesis_frame}`);
  }
  if (qualifier.loop_epoch !== undefined) {
    parts.push(`loop_epoch=${qualifier.loop_epoch}`);
  }
  if (qualifier.episode_id !== undefined) {
    parts.push(`episode_id=${qualifier.episode_id}`);
  }
  if (qualifier.generation_era !== undefined) {
    parts.push(`generation_era=${qualifier.generation_era}`);
  }
  if (qualifier.pov_entity_id !== undefined) {
    parts.push(`pov_entity_id=${qualifier.pov_entity_id}`);
  }
  if (qualifier.storyline !== undefined) {
    parts.push(`storyline=${qualifier.storyline}`);
  }
  if (qualifier.doc_id !== undefined) {
    parts.push(`doc_id=${qualifier.doc_id}`);
  }
  return sanitizeCanvasText(parts.join("; "), 512);
}

function summarizeCanvasPayload(payload: Record<string, unknown>): string {
  const parts: string[] = [];
  const keys = Object.keys(payload).sort(compareLexical);
  for (const key of keys) {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      continue;
    }
    const value = payload[key];
    const safeKey = sanitizeCanvasText(key, 64);
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      parts.push(`${safeKey}: ${sanitizeCanvasText(String(value), 200)}`);
    } else if (value === null) {
      parts.push(`${safeKey}: null`);
    } else {
      let serialized: string;
      try {
        serialized = JSON.stringify(value) ?? "";
      } catch {
        serialized = "";
      }
      parts.push(`${safeKey}: ${sanitizeCanvasText(serialized, 300)}`);
    }
  }
  return sanitizeCanvasText(parts.join("; "), 1200);
}

function createScopeCanvasMember(
  nodeId: string,
  item: NarrativeProjectedScopeItem,
): CanvasMemberDraft {
  const size = CANVAS_NODE_SIZES["mixu.scope"] ?? { width: 280, height: 112 };
  const scopeId = sanitizeCanvasText(item.scope_id, 256);
  const title = sanitizeCanvasText(item.label, 200) || scopeId || "Scope";
  const parentScopeId =
    item.parent_scope_id !== undefined
      ? sanitizeCanvasText(item.parent_scope_id, 256)
      : "";
  const summaryParts = [
    `Scope kind ${item.scope_kind}`,
    `status ${item.status}`,
    `first reveal ${item.first_reveal}`,
  ];
  if (parentScopeId.length > 0) {
    summaryParts.push(`parent ${parentScopeId}`);
  }
  return {
    nodeId,
    type: "mixu.scope",
    width: size.width,
    height: size.height,
    layerId: CANVAS_DEFAULT_LAYER_IDS.default,
    zIndex: 1,
    data: {
      title,
      scopeId,
      scopeKind: item.scope_kind,
      status: item.status,
      firstReveal: item.first_reveal,
      parentScopeId,
      summary: sanitizeCanvasText(summaryParts.join(" · "), 1200),
    },
    style: {
      fill: "#ecfeff",
      stroke: "#0891b2",
      textColor: "#0f172a",
      strokeWidth: 1.5,
    },
  };
}

function createEntityCanvasMember(
  nodeId: string,
  item: NarrativeProjectedEntityItem,
): CanvasMemberDraft {
  const size = CANVAS_NODE_SIZES["mixu.entity"] ?? { width: 260, height: 118 };
  const entityId = sanitizeCanvasText(item.entity_id, 256);
  const displayName = sanitizeCanvasText(item.display_name ?? "", 256);
  const title =
    sanitizeCanvasText(displayName, 200) ||
    sanitizeCanvasText(entityId, 200) ||
    "Unnamed entity";
  const scopeId = sanitizeCanvasText(item.scope_id, 256);
  const resolvedEntityId = sanitizeCanvasText(item.resolved_entity_id, 256);
  const names = sanitizeCanvasText(
    item.visible_names
      .map((name) => `${name.display_text} (${name.name_kind})`)
      .join("; "),
    512,
  );
  const summaryParts = [
    item.entity_type,
    `scope ${scopeId}`,
    `first reveal ${item.first_reveal}`,
    `visible names ${item.visible_names.length}`,
  ];
  if (resolvedEntityId !== entityId) {
    summaryParts.push(`resolved identity ${resolvedEntityId}`);
  }
  const palette = CANVAS_ENTITY_PALETTE[item.entity_type] ?? {
    fill: "#f8fafc",
    stroke: "#64748b",
  };
  return {
    nodeId,
    type: "mixu.entity",
    width: size.width,
    height: size.height,
    layerId: CANVAS_DEFAULT_LAYER_IDS.default,
    zIndex: 1,
    data: {
      title,
      entityId,
      entityType: item.entity_type,
      scopeId,
      firstReveal: item.first_reveal,
      resolvedEntityId,
      names,
      summary: sanitizeCanvasText(summaryParts.join(" · "), 1200),
    },
    style: {
      fill: palette.fill,
      stroke: palette.stroke,
      textColor: "#0f172a",
      strokeWidth: 1.5,
    },
  };
}

function createAssertionCanvasMember(
  nodeId: string,
  item: NarrativeProjectedAssertionItem,
): CanvasMemberDraft {
  const size = CANVAS_NODE_SIZES["mixu.assertion"] ?? {
    width: 300,
    height: 166,
  };
  const assertionId = sanitizeCanvasText(item.assertion_id, 256);
  const subjectId = sanitizeCanvasText(item.subject_id, 256);
  const subjectName = sanitizeCanvasText(
    item.subject_display_name ?? item.subject_id,
    256,
  );
  const predicate = sanitizeCanvasText(item.predicate, 256);
  const objectKind =
    item.object_ref.entity_id !== undefined ? "entity" : "literal";
  let objectTextRaw: string;
  if (item.object_ref.entity_id !== undefined) {
    objectTextRaw =
      item.object_display_name !== undefined
        ? `${item.object_display_name} (${item.object_ref.entity_id})`
        : item.object_ref.entity_id;
  } else {
    const literal = item.object_ref.literal ?? "";
    objectTextRaw =
      item.object_ref.unit !== undefined
        ? `${literal} ${item.object_ref.unit}`
        : literal;
  }
  const objectText = sanitizeCanvasText(objectTextRaw, 256);
  const title =
    sanitizeCanvasText(`${subjectName} ${predicate}`, 200) ||
    sanitizeCanvasText(assertionId, 200) ||
    "Assertion";
  const speakerId =
    item.attribution.speaker_id !== undefined
      ? sanitizeCanvasText(item.attribution.speaker_id, 256)
      : "";
  const scopeId = sanitizeCanvasText(item.scope_id, 256);
  const evidenceText = formatCanvasEvidenceSummary(item.evidence);
  const transitionsText = sanitizeCanvasText(
    item.transitions.length > 0
      ? item.transitions
          .map(
            (transition) =>
              `${transition.status} at r=${transition.reveal_ordinal}${transition.reason !== undefined ? ` (${transition.reason})` : ""}`,
          )
          .join("; ")
      : "No visible transitions.",
    1200,
  );
  const summaryParts = [
    `Assertion ${item.epistemic_status}`,
    `initial ${item.initial_epistemic_status}`,
    `attribution ${item.attribution.kind}`,
    `first reveal ${item.first_reveal}`,
    `scope ${scopeId}`,
  ];
  if (speakerId.length > 0) {
    summaryParts.push(`speaker ${speakerId}`);
  }
  const qualifierText = formatCanvasQualifier(item.qualifier);
  if (qualifierText.length > 0) {
    summaryParts.push(`qualifiers ${qualifierText}`);
  }
  const palette = CANVAS_ASSERTION_PALETTE[item.epistemic_status] ?? {
    fill: "#f8fafc",
    stroke: "#64748b",
  };
  return {
    nodeId,
    type: "mixu.assertion",
    width: size.width,
    height: size.height,
    layerId: CANVAS_DEFAULT_LAYER_IDS.default,
    zIndex: 1,
    data: {
      title,
      assertionId,
      subjectId,
      subjectName,
      predicate,
      objectKind,
      objectText,
      status: item.epistemic_status,
      initialStatus: item.initial_epistemic_status,
      attribution: item.attribution.kind,
      speakerId,
      scopeId,
      firstReveal: item.first_reveal,
      evidence: evidenceText,
      transitions: transitionsText,
      summary: sanitizeCanvasText(summaryParts.join(" · "), 1200),
    },
    style: {
      fill: palette.fill,
      stroke: palette.stroke,
      textColor: "#0f172a",
      strokeWidth: 1.5,
    },
  };
}

function createEventCanvasMember(
  nodeId: string,
  item: NarrativeProjectedEventItem,
  entityDisplayNames: ReadonlyMap<string, string>,
): CanvasMemberDraft {
  const size = CANVAS_NODE_SIZES["mixu.event"] ?? { width: 280, height: 132 };
  const eventId = sanitizeCanvasText(item.event_id, 256);
  const participants = sanitizeCanvasText(
    item.participant_ids
      .map((entityId) => {
        const display = entityDisplayNames.get(entityId);
        return display !== undefined && display.length > 0
          ? `${display} (${entityId})`
          : entityId;
      })
      .join("; "),
    512,
  );
  const storyTime =
    item.story_time !== undefined
      ? sanitizeCanvasText(
          [
            item.story_time.kind,
            item.story_time.expression,
            item.story_time.earliest !== undefined
              ? `earliest ${item.story_time.earliest}`
              : undefined,
            item.story_time.latest !== undefined
              ? `latest ${item.story_time.latest}`
              : undefined,
            item.story_time.certainty,
          ]
            .filter((part): part is string => part !== undefined)
            .join(" · "),
          512,
        )
      : "";
  const evidenceIds = sanitizeCanvasText(
    item.evidence_anchor_ids.join("; "),
    512,
  );
  const scopeId = sanitizeCanvasText(item.scope_id, 256);
  const title =
    sanitizeCanvasText(`${item.event_type} · ${eventId}`, 200) ||
    eventId ||
    "Event";
  const summaryParts = [
    `Event ${item.event_type}`,
    `first reveal ${item.first_reveal}`,
    `scope ${scopeId}`,
    `participants ${item.participant_ids.length}`,
  ];
  if (storyTime.length > 0) {
    summaryParts.push(`story time ${storyTime}`);
  }
  return {
    nodeId,
    type: "mixu.event",
    width: size.width,
    height: size.height,
    layerId: CANVAS_DEFAULT_LAYER_IDS.default,
    zIndex: 1,
    data: {
      title,
      eventId,
      eventType: item.event_type,
      scopeId,
      firstReveal: item.first_reveal,
      participants,
      storyTime,
      evidence: evidenceIds,
      summary: sanitizeCanvasText(summaryParts.join(" · "), 1200),
    },
    style: {
      fill: "#f5f3ff",
      stroke: "#7c3aed",
      textColor: "#0f172a",
      strokeWidth: 1.5,
    },
  };
}

function createOverlayCanvasMember(
  nodeId: string,
  item: NarrativeProjectedOverlayItem,
): CanvasMemberDraft {
  const size = CANVAS_NODE_SIZES["mixu.overlay"] ?? { width: 280, height: 130 };
  const overlayId = sanitizeCanvasText(item.overlay_id, 256);
  const targetId = sanitizeCanvasText(item.object_id, 256);
  const payloadSummary = summarizeCanvasPayload(item.payload);
  const title =
    sanitizeCanvasText(
      `${item.kind} overlay · ${item.object_type} ${targetId}`,
      200,
    ) ||
    overlayId ||
    "Overlay";
  const summary = sanitizeCanvasText(
    `Overlay ${item.kind} on ${item.object_type} ${targetId} · visibility ${item.visibility} · created at reveal ${item.created_at_reveal}`,
    1200,
  );
  return {
    nodeId,
    type: "mixu.overlay",
    width: size.width,
    height: size.height,
    layerId: CANVAS_DEFAULT_LAYER_IDS.default,
    zIndex: 1,
    data: {
      title,
      overlayId,
      targetType: item.object_type,
      targetId,
      overlayKind: item.kind,
      visibility: item.visibility,
      createdAtReveal: item.created_at_reveal,
      payloadSummary,
      summary,
    },
    style: {
      fill: "#fdf2f8",
      stroke: "#db2777",
      textColor: "#0f172a",
      strokeWidth: 1.5,
    },
  };
}

function createEvidenceCanvasMember(
  nodeId: string,
  evidence: ProjectedNarrativeEvidence,
): CanvasMemberDraft {
  const size = CANVAS_NODE_SIZES.evidence ?? { width: 280, height: 138 };
  const evidenceId = sanitizeCanvasText(evidence.evidence_id, 256);
  const citation = formatCanvasEvidenceCitation(evidence);
  const text =
    evidence.excerpt !== undefined
      ? sanitizeCanvasText(evidence.excerpt, 600)
      : "";
  return {
    nodeId,
    type: "evidence",
    width: size.width,
    height: size.height,
    layerId: CANVAS_DEFAULT_LAYER_IDS.default,
    zIndex: 2,
    data: {
      title: sanitizeCanvasText(`Evidence: ${evidenceId}`, 200),
      text,
      citation,
    },
    style: {
      fill: "#f8fafc",
      stroke: "#475569",
      textColor: "#0f172a",
      strokeWidth: 1.5,
    },
  };
}

function compareCanvasItems(
  left: NarrativeProjectionItem,
  right: NarrativeProjectionItem,
): number {
  const rank: Readonly<Record<NarrativeProjectionItemKind, number>> = {
    entity: 0,
    assertion: 1,
    event: 2,
    scope: 3,
    identity_link: 4,
    overlay: 5,
  };
  const diff = rank[left.itemKind] - rank[right.itemKind];
  if (diff !== 0) {
    return diff;
  }
  return compareLexical(getProjectionItemId(left), getProjectionItemId(right));
}

function createNarrativeCanvasLayers(): readonly NarrativeCanvasLayer[] {
  return [
    {
      id: CANVAS_DEFAULT_LAYER_IDS.background,
      name: "Background",
      order: 0,
      visible: true,
      locked: false,
      opacity: 1,
      kind: "background",
    },
    {
      id: CANVAS_DEFAULT_LAYER_IDS.default,
      name: "Default",
      order: 1,
      visible: true,
      locked: false,
      opacity: 1,
      kind: "default",
    },
    {
      id: CANVAS_DEFAULT_LAYER_IDS.foreground,
      name: "Foreground Ink",
      order: 2,
      visible: true,
      locked: false,
      opacity: 1,
      kind: "foreground",
    },
  ];
}

function pushCanvasWarning(warnings: string[], message: string): void {
  if (warnings.length >= 64) {
    return;
  }
  const safeMessage = sanitizeCanvasText(message, 512);
  if (safeMessage.length > 0) {
    warnings.push(safeMessage);
  }
}

function buildNarrativeCanvasDocument(
  projection: NarrativeProjectionResult,
  title: string,
  warnings: string[],
): NarrativeCanvasDocument {
  const orderedItems = [...projection.items].sort(compareCanvasItems);
  const itemScope = new Map<string, string>();
  const scopeLabels = new Map<string, string>();
  const entityDisplayNames = new Map<string, string>();
  const identityEndpointIds = new Map<string, readonly [string, string]>();

  for (const item of orderedItems) {
    switch (item.itemKind) {
      case "scope":
        itemScope.set(`scope:${item.scope_id}`, item.scope_id);
        scopeLabels.set(item.scope_id, item.label);
        break;
      case "entity":
        itemScope.set(`entity:${item.entity_id}`, item.scope_id);
        if (item.display_name !== null) {
          entityDisplayNames.set(item.entity_id, item.display_name);
        }
        break;
      case "assertion":
        itemScope.set(`assertion:${item.assertion_id}`, item.scope_id);
        break;
      case "event":
        itemScope.set(`event:${item.event_id}`, item.scope_id);
        break;
      case "identity_link":
        identityEndpointIds.set(item.link_id, item.entity_ids);
        break;
      case "overlay":
        break;
    }
  }

  const deriveOverlayScope = (item: NarrativeProjectedOverlayItem): string => {
    switch (item.object_type) {
      case "ENTITY":
        return (
          itemScope.get(`entity:${item.object_id}`) ?? CANVAS_UNSCOPED_SCOPE_KEY
        );
      case "ASSERTION":
        return (
          itemScope.get(`assertion:${item.object_id}`) ??
          CANVAS_UNSCOPED_SCOPE_KEY
        );
      case "EVENT":
        return (
          itemScope.get(`event:${item.object_id}`) ?? CANVAS_UNSCOPED_SCOPE_KEY
        );
      case "EDGE": {
        const endpoints = identityEndpointIds.get(item.object_id);
        if (endpoints !== undefined) {
          const first = itemScope.get(`entity:${endpoints[0]}`);
          if (first !== undefined) {
            return first;
          }
          const second = itemScope.get(`entity:${endpoints[1]}`);
          if (second !== undefined) {
            return second;
          }
        }
        return CANVAS_UNSCOPED_SCOPE_KEY;
      }
    }
  };

  const scopeSet = new Set<string>();
  for (const item of orderedItems) {
    switch (item.itemKind) {
      case "entity":
      case "assertion":
      case "event":
      case "scope":
        scopeSet.add(item.scope_id);
        break;
      case "overlay":
        scopeSet.add(deriveOverlayScope(item));
        break;
      case "identity_link":
        break;
    }
  }

  const usedNodeIds = new Set<string>();
  const usedEdgeIds = new Set<string>();
  const usedControlIds = new Set<string>();
  const groupOrder = [...scopeSet].sort(compareLexical);
  const groupsByScope = new Map<string, CanvasGroupDraft>();
  for (const scopeKey of groupOrder) {
    const groupId = allocateCanvasId("mixu-group", scopeKey, usedNodeIds);
    const rawTitle =
      scopeKey === CANVAS_UNSCOPED_SCOPE_KEY
        ? "Unscoped"
        : (scopeLabels.get(scopeKey) ?? scopeKey);
    const titleText =
      sanitizeCanvasText(rawTitle, 200) ||
      sanitizeCanvasText(scopeKey, 200) ||
      "Scope";
    groupsByScope.set(scopeKey, {
      scopeKey,
      groupId,
      title: titleText,
      color: groupColorForKey(scopeKey),
      members: [],
    });
  }

  let nodeCount = groupsByScope.size;
  let truncatedNodes = false;
  const addMember = (scopeKey: string, member: CanvasMemberDraft): boolean => {
    const group = groupsByScope.get(scopeKey);
    if (group === undefined) {
      truncatedNodes = true;
      return false;
    }
    if (nodeCount >= NARRATIVE_CANVAS_MAX_NODES) {
      truncatedNodes = true;
      return false;
    }
    group.members.push(member);
    nodeCount += 1;
    return true;
  };

  const entityNodeIds = new Map<string, string>();
  const assertionNodeIds = new Map<string, string>();
  const eventNodeIds = new Map<string, string>();
  const overlayNodeIds = new Map<string, string>();
  const evidenceNodeIds = new Map<string, string>();

  for (const item of orderedItems) {
    switch (item.itemKind) {
      case "scope": {
        const nodeId = allocateCanvasId(
          "mixu-scope",
          item.scope_id,
          usedNodeIds,
        );
        addMember(item.scope_id, createScopeCanvasMember(nodeId, item));
        break;
      }
      case "entity": {
        const nodeId = allocateCanvasId(
          "mixu-entity",
          item.entity_id,
          usedNodeIds,
        );
        const member = createEntityCanvasMember(nodeId, item);
        if (addMember(item.scope_id, member)) {
          entityNodeIds.set(item.entity_id, nodeId);
        }
        break;
      }
      case "assertion": {
        const nodeId = allocateCanvasId(
          "mixu-assertion",
          item.assertion_id,
          usedNodeIds,
        );
        const member = createAssertionCanvasMember(nodeId, item);
        if (addMember(item.scope_id, member)) {
          assertionNodeIds.set(item.assertion_id, nodeId);
          if (!evidenceNodeIds.has(item.evidence.evidence_id)) {
            const evidenceNodeId = allocateCanvasId(
              "mixu-evidence",
              item.evidence.evidence_id,
              usedNodeIds,
            );
            const evidenceMember = createEvidenceCanvasMember(
              evidenceNodeId,
              item.evidence,
            );
            if (addMember(item.scope_id, evidenceMember)) {
              evidenceNodeIds.set(item.evidence.evidence_id, evidenceNodeId);
            }
          }
        }
        break;
      }
      case "event": {
        const nodeId = allocateCanvasId(
          "mixu-event",
          item.event_id,
          usedNodeIds,
        );
        const member = createEventCanvasMember(
          nodeId,
          item,
          entityDisplayNames,
        );
        if (addMember(item.scope_id, member)) {
          eventNodeIds.set(item.event_id, nodeId);
        }
        break;
      }
      case "identity_link":
        break;
      case "overlay": {
        const scopeKey = deriveOverlayScope(item);
        const nodeId = allocateCanvasId(
          "mixu-overlay",
          item.overlay_id,
          usedNodeIds,
        );
        const member = createOverlayCanvasMember(nodeId, item);
        if (addMember(scopeKey, member)) {
          overlayNodeIds.set(item.overlay_id, nodeId);
        }
        break;
      }
    }
  }

  const nodes: NarrativeCanvasNode[] = [];
  let cursorY = 80;
  for (const scopeKey of groupOrder) {
    const group = groupsByScope.get(scopeKey);
    if (group === undefined) {
      continue;
    }
    const groupX = 80;
    const groupY = cursorY;
    const memberCount = group.members.length;
    const cols = Math.min(CANVAS_GRID_COLUMNS, Math.max(1, memberCount));
    const rows = Math.max(1, Math.ceil(memberCount / cols));
    const groupWidth = CANVAS_GROUP_PADDING * 2 + cols * CANVAS_CELL_WIDTH;
    const groupHeight =
      CANVAS_GROUP_HEADER + rows * CANVAS_CELL_HEIGHT + CANVAS_GROUP_PADDING;
    nodes.push({
      id: group.groupId,
      type: "group",
      typeVersion: 1,
      position: { x: groupX, y: groupY },
      size: { width: groupWidth, height: groupHeight },
      zIndex: 0,
      layerId: CANVAS_DEFAULT_LAYER_IDS.background,
      data: {
        title: group.title,
        color: group.color,
        collapsed: false,
      },
      style: {
        stroke: group.color,
        fill: "#f8fafc",
        textColor: "#0f172a",
        opacity: 0.8,
        strokeWidth: 1.5,
      },
    });
    for (let index = 0; index < group.members.length; index += 1) {
      const member = group.members[index];
      if (member === undefined) {
        continue;
      }
      const column = index % cols;
      const row = Math.floor(index / cols);
      nodes.push({
        id: member.nodeId,
        type: member.type,
        typeVersion: 1,
        position: {
          x: groupX + CANVAS_GROUP_PADDING + column * CANVAS_CELL_WIDTH,
          y: groupY + CANVAS_GROUP_HEADER + row * CANVAS_CELL_HEIGHT,
        },
        size: { width: member.width, height: member.height },
        zIndex: member.zIndex,
        layerId: member.layerId,
        parentId: group.groupId,
        data: member.data,
        ...(member.style !== undefined ? { style: member.style } : {}),
      });
    }
    cursorY = groupY + groupHeight + CANVAS_GROUP_GAP;
  }

  const controlDefs: {
    readonly id: string;
    readonly label: string;
    readonly kind: "button" | "toggle";
    readonly action: Readonly<Record<string, unknown>>;
  }[] = [];
  for (const scopeKey of groupOrder) {
    if (controlDefs.length >= NARRATIVE_CANVAS_MAX_CONTROLS) {
      break;
    }
    const group = groupsByScope.get(scopeKey);
    if (group === undefined) {
      continue;
    }
    const labelBase = group.title.slice(0, 100);
    const toggleLabel =
      sanitizeCanvasText(`Toggle ${labelBase}`, 128) || "Toggle scope";
    controlDefs.push({
      id: allocateCanvasId(
        "mixu-ctl",
        `scope-toggle:${scopeKey}`,
        usedControlIds,
      ),
      label: toggleLabel,
      kind: "button",
      action: { type: "group.toggle", target: group.groupId },
    });
    if (controlDefs.length >= NARRATIVE_CANVAS_MAX_CONTROLS) {
      break;
    }
    const focusLabel =
      sanitizeCanvasText(`Focus ${labelBase}`, 128) || "Focus scope";
    controlDefs.push({
      id: allocateCanvasId(
        "mixu-ctl",
        `scope-focus:${scopeKey}`,
        usedControlIds,
      ),
      label: focusLabel,
      kind: "button",
      action: {
        type: "camera.focus",
        target: group.groupId,
        zoom: 0.9,
        durationMs: 300,
      },
    });
  }
  const evidenceEntries = [...evidenceNodeIds.entries()].sort((left, right) =>
    compareLexical(left[0], right[0]),
  );
  for (const [evidenceId, evidenceNodeId] of evidenceEntries) {
    if (controlDefs.length >= NARRATIVE_CANVAS_MAX_CONTROLS) {
      break;
    }
    const label =
      sanitizeCanvasText(`Toggle evidence: ${evidenceId}`, 128) ||
      "Toggle evidence";
    controlDefs.push({
      id: allocateCanvasId(
        "mixu-ctl",
        `evidence:${evidenceId}`,
        usedControlIds,
      ),
      label,
      kind: "toggle",
      action: { type: "node.toggle", target: evidenceNodeId },
    });
  }

  if (controlDefs.length > 0) {
    if (nodes.length >= NARRATIVE_CANVAS_MAX_NODES) {
      truncatedNodes = true;
    } else {
      const controlNodeId = allocateCanvasId(
        "mixu-controls",
        "narrative-controls",
        usedNodeIds,
      );
      const controlSize = CANVAS_NODE_SIZES.control ?? {
        width: 360,
        height: 220,
      };
      nodes.push({
        id: controlNodeId,
        type: "control",
        typeVersion: 1,
        position: { x: 80, y: cursorY + 40 },
        size: { width: controlSize.width, height: controlSize.height },
        zIndex: 5,
        layerId: CANVAS_DEFAULT_LAYER_IDS.foreground,
        data: {
          title: "Narrative Controls",
          text: "Toggle visible scope frames, focus a scope, or show and hide projected evidence cards. Changing the reveal horizon, scope, query, kind, or limit requires the host to re-project the source document; controls never edit the source or core records.",
        },
        extensions: {
          "kveria.actor": {
            schemaVersion: 1,
            enabled: true,
            controls: controlDefs,
          },
        },
        style: {
          fill: "#fff7ed",
          stroke: "#c2410c",
          textColor: "#0f172a",
          strokeWidth: 1.5,
        },
      });
    }
  }

  const edges: NarrativeCanvasEdge[] = [];
  let truncatedEdges = false;
  let skippedProjectedEdges = 0;
  const linkEndpoints = new Map<string, readonly [string, string]>();

  const addEdge = (
    rawKey: string,
    source: string,
    target: string,
    edgeType: "default" | "smoothstep",
    label: string | undefined,
    dataType: string,
    stroke: string,
  ): boolean => {
    if (edges.length >= NARRATIVE_CANVAS_MAX_EDGES) {
      truncatedEdges = true;
      return false;
    }
    const safeLabel = label !== undefined ? sanitizeCanvasText(label, 200) : "";
    const edge: NarrativeCanvasEdge = {
      id: allocateCanvasId("mixu-edge", rawKey, usedEdgeIds),
      typeVersion: 1,
      source,
      target,
      type: edgeType,
      ...(safeLabel.length > 0 ? { label: safeLabel } : {}),
      dataType,
      layerId: CANVAS_DEFAULT_LAYER_IDS.default,
      style: {
        stroke,
        textColor: "#0f172a",
        strokeWidth: 1.5,
        opacity: 0.9,
      },
    };
    edges.push(edge);
    return true;
  };

  for (const item of orderedItems) {
    switch (item.itemKind) {
      case "assertion": {
        const assertionNodeId = assertionNodeIds.get(item.assertion_id);
        if (assertionNodeId === undefined) {
          break;
        }
        const subjectNodeId = entityNodeIds.get(item.subject_id);
        if (subjectNodeId !== undefined) {
          addEdge(
            `assertion-subject:${item.assertion_id}`,
            subjectNodeId,
            assertionNodeId,
            "default",
            item.predicate.length > 0 ? item.predicate : "subject",
            "mixu.assertion-subject",
            "#2563eb",
          );
        }
        const objectEntityId = item.object_ref.entity_id;
        if (objectEntityId !== undefined) {
          const objectNodeId = entityNodeIds.get(objectEntityId);
          if (objectNodeId !== undefined) {
            addEdge(
              `assertion-object:${item.assertion_id}`,
              assertionNodeId,
              objectNodeId,
              "default",
              "object",
              "mixu.assertion-object",
              "#2563eb",
            );
          }
        }
        const evidenceNodeId = evidenceNodeIds.get(item.evidence.evidence_id);
        if (evidenceNodeId !== undefined) {
          addEdge(
            `assertion-evidence:${item.assertion_id}`,
            evidenceNodeId,
            assertionNodeId,
            "smoothstep",
            "evidence",
            "mixu.assertion-evidence",
            "#475569",
          );
        }
        break;
      }
      case "event": {
        const eventNodeId = eventNodeIds.get(item.event_id);
        if (eventNodeId === undefined) {
          break;
        }
        const seenParticipants = new Set<string>();
        for (const participantId of item.participant_ids) {
          if (seenParticipants.has(participantId)) {
            continue;
          }
          seenParticipants.add(participantId);
          const entityNodeId = entityNodeIds.get(participantId);
          if (entityNodeId === undefined) {
            continue;
          }
          addEdge(
            `event-participant:${item.event_id}:${participantId}`,
            eventNodeId,
            entityNodeId,
            "smoothstep",
            "participant",
            "mixu.event-participant",
            "#7c3aed",
          );
        }
        break;
      }
      case "identity_link": {
        const sourceNodeId = entityNodeIds.get(item.entity_ids[0]);
        const targetNodeId = entityNodeIds.get(item.entity_ids[1]);
        if (sourceNodeId === undefined || targetNodeId === undefined) {
          skippedProjectedEdges += 1;
          break;
        }
        const created = addEdge(
          `identity:${item.link_id}`,
          sourceNodeId,
          targetNodeId,
          "smoothstep",
          `Identity · ${item.kind} · ${item.relation} · ${item.epistemic_status}${item.collapsed ? " · collapsed" : ""}`,
          "mixu.identity-link",
          "#9333ea",
        );
        if (created) {
          linkEndpoints.set(item.link_id, [sourceNodeId, targetNodeId]);
        }
        break;
      }
      case "overlay": {
        const overlayNodeId = overlayNodeIds.get(item.overlay_id);
        if (overlayNodeId === undefined) {
          break;
        }
        const targets: string[] = [];
        switch (item.object_type) {
          case "ENTITY": {
            const target = entityNodeIds.get(item.object_id);
            if (target !== undefined) {
              targets.push(target);
            }
            break;
          }
          case "ASSERTION": {
            const target = assertionNodeIds.get(item.object_id);
            if (target !== undefined) {
              targets.push(target);
            }
            break;
          }
          case "EVENT": {
            const target = eventNodeIds.get(item.object_id);
            if (target !== undefined) {
              targets.push(target);
            }
            break;
          }
          case "EDGE": {
            const endpoints = linkEndpoints.get(item.object_id);
            if (endpoints !== undefined) {
              targets.push(endpoints[0]);
              if (endpoints[1] !== endpoints[0]) {
                targets.push(endpoints[1]);
              }
            }
            break;
          }
        }
        if (targets.length === 0) {
          skippedProjectedEdges += 1;
          break;
        }
        for (let index = 0; index < targets.length; index += 1) {
          const target = targets[index];
          if (target === undefined) {
            continue;
          }
          addEdge(
            `overlay:${item.overlay_id}:${index}`,
            overlayNodeId,
            target,
            "default",
            "overlay",
            "mixu.overlay-target",
            "#db2777",
          );
        }
        break;
      }
      case "entity":
      case "scope":
        break;
    }
  }

  if (truncatedNodes) {
    pushCanvasWarning(
      warnings,
      `Truncated narrative canvas to ${NARRATIVE_CANVAS_MAX_NODES} nodes.`,
    );
  }
  if (truncatedEdges) {
    pushCanvasWarning(
      warnings,
      `Truncated narrative canvas to ${NARRATIVE_CANVAS_MAX_EDGES} edges.`,
    );
  }
  if (skippedProjectedEdges > 0) {
    pushCanvasWarning(
      warnings,
      `Skipped ${skippedProjectedEdges} projected narrative edge(s) whose targets were not in the projected node slice.`,
    );
  }

  return {
    format: "kveria.canvas",
    schemaVersion: 2,
    id: MIXU_NARRATIVE_CANVAS_DOCUMENT_ID,
    title,
    layers: createNarrativeCanvasLayers(),
    nodes,
    edges,
    resources: [],
    strokes: [],
    extensions: {
      "kveria.actorWorld": {
        schemaVersion: 1,
      },
    },
  };
}

/**
 * Projects a Mixu narrative graph document into a deterministic, spoiler-safe
 * `.kvcanvas` schema v2 document at the requested reader reveal horizon.
 *
 * Time Complexity: O(N log N) dominated by projection and deterministic layout.
 * Space Complexity: O(N) proportional to projected visible items and nodes.
 *
 * @param params `canvas.project` RPC params (`viewerId`, `source`, `params`).
 * @returns Validated projection document and bounded advisory warnings.
 * @throws {Error} If params, source document, filters, or graph records are invalid.
 */
export function projectMixuNarrativeCanvas(
  params: unknown,
): NarrativeCanvasProjectionResult {
  try {
    const record = expectPlainObject(params, "canvas.project params");
    if (
      record.viewerId !== undefined &&
      record.viewerId !== MIXU_NARRATIVE_VIEWER_ID
    ) {
      throw new Error("Unsupported mixu-narrative viewer id.");
    }
    const source = readCanvasProjectionSource(record.source);
    const overrides = parseCanvasParamOverrides(record.params);
    const rawContent = resolveCanvasSourceContent(source);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      throw new Error("Narrative canvas document is not valid JSON.");
    }
    if (!isPlainObject(parsed)) {
      throw new Error("Narrative canvas document root must be a JSON object.");
    }
    const projectionInput = buildCanvasProjectionInput(parsed, overrides);
    const projection = projectNarrativeGraph(projectionInput);
    const title = resolveNarrativeCanvasTitle(parsed.title, source);
    const warnings: string[] = [];
    if (overrides.ignoredCount > 0) {
      pushCanvasWarning(
        warnings,
        "Ignored unsupported narrative canvas projection parameter(s).",
      );
    }
    if (projection.truncated) {
      pushCanvasWarning(
        warnings,
        `Narrative projection truncated visible matches to limit ${projection.limit}.`,
      );
    }
    const document = buildNarrativeCanvasDocument(projection, title, warnings);
    const payloadBytes = new TextEncoder().encode(
      JSON.stringify({ document, warnings }),
    ).byteLength;
    if (payloadBytes > 4_194_304) {
      throw new Error(
        "Narrative canvas projection exceeds maximum payload size.",
      );
    }
    return { document, warnings };
  } catch (error) {
    throw new Error(sanitizeCanvasErrorMessage(error), { cause: error });
  }
}

/**
 * Handles the contributed `canvas.project` RPC method for the
 * `narrative-graph` Canvas projection viewer.
 *
 * Time Complexity: O(N log N) dominated by projection and layout.
 * Space Complexity: O(N).
 *
 * @param params Host-forwarded `canvas.project` parameters.
 * @returns Deterministic `.kvcanvas` schema v2 document and warnings.
 * @throws {Error} If params, source content, filters, or graph records are invalid.
 */
export function handleMixuNarrativeCanvasProjectionRpc(
  params: unknown,
): NarrativeCanvasProjectionResult {
  return projectMixuNarrativeCanvas(params);
}

function parseIntegerArgument(
  value: unknown,
  label: string,
  minimum: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < minimum
  ) {
    throw new Error(`${label} must be an integer >= ${minimum}.`);
  }
  return value;
}

function parseGraphValue(raw: unknown, label: string): unknown {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      throw new Error(`${label} must be valid JSON when provided as a string.`);
    }
  }
  if (!isPlainObject(raw)) {
    throw new Error(`${label} must be an object or JSON string.`);
  }
  return raw;
}

function parseProjectionArguments(
  record: Record<string, unknown>,
  context: string,
): NarrativeProjectionInput {
  const graphRaw = parseGraphValue(record.graph, `${context}.graph`);
  const horizon = parseIntegerArgument(record.horizon, `${context}.horizon`, 0);
  const charOffset =
    record.charOffset === undefined
      ? undefined
      : parseIntegerArgument(record.charOffset, `${context}.charOffset`, 0);
  let scopeId: string | undefined;
  if (record.scopeId !== undefined) {
    if (
      typeof record.scopeId !== "string" ||
      record.scopeId.trim().length === 0
    ) {
      throw new Error(`${context}.scopeId must be a non-empty string.`);
    }
    scopeId = record.scopeId;
  }
  let query: string | undefined;
  if (record.query !== undefined) {
    if (typeof record.query !== "string") {
      throw new Error(`${context}.query must be a string.`);
    }
    if (record.query.length > NARRATIVE_MAX_QUERY_CHARS) {
      throw new Error(
        `${context}.query must be at most ${NARRATIVE_MAX_QUERY_CHARS} characters.`,
      );
    }
    query = record.query;
  }
  let kind: NarrativeProjectionKindFilter | undefined;
  if (record.kind !== undefined) {
    if (
      typeof record.kind !== "string" ||
      !PROJECTION_KIND_FILTERS.has(record.kind as NarrativeProjectionKindFilter)
    ) {
      throw new Error(
        `${context}.kind has unsupported value "${typeof record.kind === "string" ? record.kind : typeof record.kind}".`,
      );
    }
    kind = record.kind as NarrativeProjectionKindFilter;
  }
  const limit =
    record.limit === undefined
      ? undefined
      : parseIntegerArgument(record.limit, `${context}.limit`, 1);

  const graph = normalizeNarrativeGraph(graphRaw);
  return {
    graph,
    horizon,
    ...(charOffset !== undefined ? { charOffset } : {}),
    ...(scopeId !== undefined ? { scopeId } : {}),
    ...(query !== undefined ? { query } : {}),
    ...(kind !== undefined ? { kind } : {}),
    ...(limit !== undefined ? { limit } : {}),
  };
}

/**
 * Executes the contributed `mixu_narrative_query` Agent Chat tool RPC against
 * structured narrative graph arguments, returning a spoiler-safe projection.
 *
 * Time Complexity: O(N log N) dominated by graph normalization and projection.
 * Space Complexity: O(N).
 *
 * @param params Host-forwarded `tool.execute` parameters (`toolName`, `args`).
 * @returns Deterministic narrative projection result.
 * @throws {Error} If the tool name, arguments, graph, or filters are invalid.
 */
export function handleMixuNarrativeToolRpc(
  params: unknown,
): NarrativeProjectionResult {
  const record = expectPlainObject(params, "tool.execute params");
  if (record.toolName !== MIXU_NARRATIVE_TOOL_NAME) {
    throw new Error(
      `Unsupported mixu-narrative tool: ${typeof record.toolName === "string" ? record.toolName : typeof record.toolName}`,
    );
  }
  const args = expectPlainObject(record.args, "mixu_narrative_query args");
  const projectionInput = parseProjectionArguments(
    args,
    "mixu_narrative_query args",
  );
  return projectNarrativeGraph(projectionInput);
}

/**
 * Dispatches the contributed `viewer.render` RPC params to the narrative graph
 * inspector Markdown renderer.
 *
 * Time Complexity: O(N log N) dominated by normalization and projection.
 * Space Complexity: O(N).
 *
 * @param params Host-forwarded `viewer.render` parameters.
 * @returns Sanitized Markdown panel payload.
 * @throws {Error} If params are malformed.
 */
export function handleMixuNarrativeViewerRpc(
  params: unknown,
): NarrativeViewerRenderResult {
  const record = expectPlainObject(params, "viewer.render params");
  const filePath =
    typeof record.filePath === "string" ? record.filePath : "narrative.json";
  return renderMixuNarrativeViewer({
    filePath,
    ...(typeof record.viewerId === "string"
      ? { viewerId: record.viewerId }
      : {}),
    ...(typeof record.extension === "string"
      ? { extension: record.extension }
      : {}),
    ...(typeof record.contentText === "string"
      ? { contentText: record.contentText }
      : {}),
    ...(typeof record.contentBase64 === "string"
      ? { contentBase64: record.contentBase64 }
      : {}),
    ...(typeof record.mimeType === "string"
      ? { mimeType: record.mimeType }
      : {}),
    ...(typeof record.vaultId === "string" ? { vaultId: record.vaultId } : {}),
    ...(typeof record.sourceRefId === "string"
      ? { sourceRefId: record.sourceRefId }
      : {}),
  });
}

/**
 * Dispatches a Mixu narrative plugin worker RPC method to the contributed tool
 * or viewer handler.
 *
 * Time Complexity: O(N log N) dominated by projection work.
 * Space Complexity: O(N).
 *
 * @param method Requested worker RPC method name.
 * @param params Raw JSON parameters forwarded by the plugin host.
 * @returns Tool projection or viewer Markdown payload.
 * @throws {Error} If the method is unsupported or params are malformed.
 */
export function handleMixuNarrativeRpc(
  method: string,
  params: unknown,
):
  | NarrativeProjectionResult
  | NarrativeViewerRenderResult
  | NarrativeCanvasProjectionResult {
  if (method === "tool.execute") {
    return handleMixuNarrativeToolRpc(params);
  }
  if (method === "viewer.render") {
    return handleMixuNarrativeViewerRpc(params);
  }
  if (method === MIXU_NARRATIVE_CANVAS_PROJECTION_METHOD) {
    return handleMixuNarrativeCanvasProjectionRpc(params);
  }
  throw new Error(`Unsupported mixu-narrative plugin method: ${method}`);
}

async function handleWorkerMessage(
  port: MessagePort,
  message: unknown,
): Promise<void> {
  if (typeof message !== "object" || message === null) {
    return;
  }
  const record = message as Record<string, unknown>;
  if (typeof record.id !== "string") {
    return;
  }
  const id = record.id;
  const method = typeof record.method === "string" ? record.method : "";
  try {
    const result = await Promise.resolve(
      handleMixuNarrativeRpc(method, record.params),
    );
    port.postMessage({ id, result });
  } catch (error) {
    port.postMessage({
      id,
      error: {
        code: "PLUGIN_EXEC_ERROR",
        message: error instanceof Error ? error.message : String(error),
      },
    });
  }
}

if (parentPort !== null) {
  const port: MessagePort = parentPort;
  port.on("message", (message: unknown) => {
    void handleWorkerMessage(port, message);
  });
}
