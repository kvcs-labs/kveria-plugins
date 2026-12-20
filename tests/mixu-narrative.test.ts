import { Buffer } from "node:buffer";
import { Worker } from "node:worker_threads";
import { describe, expect, test } from "bun:test";
import {
  MIXU_NARRATIVE_CANVAS_PROJECTION_METHOD,
  MIXU_NARRATIVE_TOOL_NAME,
  NARRATIVE_CANVAS_MAX_CONTROLS,
  NARRATIVE_CANVAS_MAX_EDGES,
  NARRATIVE_CANVAS_MAX_NODES,
  NARRATIVE_MAX_EVIDENCE_EXCERPT_CHARS,
  NARRATIVE_MAX_LIMIT,
  NARRATIVE_MAX_QUERY_CHARS,
  handleMixuNarrativeCanvasProjectionRpc,
  handleMixuNarrativeRpc,
  handleMixuNarrativeToolRpc,
  handleMixuNarrativeViewerRpc,
  normalizeNarrativeGraph,
  projectMixuNarrativeCanvas,
  projectNarrativeGraph,
  renderMixuNarrativeViewer,
  type NarrativeCanvasNode,
  type NarrativeCanvasProjectionResult,
  type NarrativeProjectedAssertionItem,
  type NarrativeProjectedEntityItem,
  type NarrativeProjectedIdentityLinkItem,
  type NarrativeProjectedOverlayItem,
  type NarrativeProjectionResult,
  type NarrativeViewerRenderResult,
} from "../plugins/official/mixu-narrative/src/index.ts";

interface WorkerResponse {
  readonly id?: string;
  readonly result?: unknown;
  readonly error?: { readonly code?: string; readonly message?: string };
}

function sendWorkerRequest(
  worker: Worker,
  payload: unknown,
  timeoutMs = 5000,
): Promise<WorkerResponse> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Worker RPC request timed out."));
    }, timeoutMs);
    const onMessage = (message: unknown): void => {
      cleanup();
      resolve(message as WorkerResponse);
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      worker.off("message", onMessage);
      worker.off("error", onError);
    };
    worker.on("message", onMessage);
    worker.on("error", onError);
    worker.postMessage(payload);
  });
}

function createFixtureGraph(): Record<string, unknown> {
  return {
    graph_schema_version: 1,
    work_id: "work_locked_stair",
    edition_id: "edition_en_1",
    scopes: [
      {
        scope_id: "scope:main",
        scope_kind: "main",
        label: "Main Plot",
        first_reveal: 0,
        status: "active",
      },
      {
        scope_id: "scope:inner/diary",
        scope_kind: "inner",
        label: "Embedded Diary",
        first_reveal: 6,
        parent_scope_id: "scope:main",
        status: "active",
      },
      {
        scope_id: "scope:theory/kelvin",
        scope_kind: "theory",
        label: "Kelvin's Theory",
        first_reveal: 8,
        parent_scope_id: "scope:main",
        status: "open",
      },
      {
        scope_id: "scope:orphan",
        scope_kind: "inner",
        label: "Orphan Scope",
        first_reveal: 3,
        parent_scope_id: "scope:missing",
        status: "active",
      },
    ],
    evidence_anchors: [
      {
        evidence_id: "ev_reg",
        reveal_ordinal: 1,
        locator: {
          href: "text/ch01.xhtml",
          type: "application/xhtml+xml",
          title: "Chapter 1",
        },
        excerpt_policy: "LOCATOR_ONLY",
        excerpt: "secret excerpt should never show",
      },
      {
        evidence_id: "ev_claim",
        reveal_ordinal: 2,
        locator: {
          href: "text/ch02.xhtml",
          type: "application/xhtml+xml",
          title: "Chapter 2",
        },
        excerpt_policy: "BOUNDED_QUOTE",
        excerpt: "Maid said she was in the kitchen.",
      },
      {
        evidence_id: "ev_room",
        reveal_ordinal: 3,
        locator: { href: "text/ch03.xhtml", type: "application/xhtml+xml" },
        excerpt_policy: "LOCATOR_ONLY",
      },
      {
        evidence_id: "ev_alibi",
        reveal_ordinal: 4,
        locator: { href: "text/ch04.xhtml", type: "application/xhtml+xml" },
        excerpt_policy: "LOCATOR_ONLY",
      },
      {
        evidence_id: "ev_butler",
        reveal_ordinal: 5,
        locator: { href: "text/ch05.xhtml", type: "application/xhtml+xml" },
        excerpt_policy: "LOCATOR_ONLY",
      },
      {
        evidence_id: "ev_diary",
        reveal_ordinal: 6,
        locator: { href: "text/ch06.xhtml", type: "application/xhtml+xml" },
        excerpt_policy: "LOCATOR_ONLY",
      },
      {
        evidence_id: "ev_infer",
        reveal_ordinal: 7,
        locator: { href: "text/ch07.xhtml", type: "application/xhtml+xml" },
        excerpt_policy: "LOCATOR_ONLY",
      },
      {
        evidence_id: "ev_retract",
        reveal_ordinal: 8,
        locator: { href: "text/ch08.xhtml", type: "application/xhtml+xml" },
        excerpt_policy: "LOCATOR_ONLY",
      },
      {
        evidence_id: "ev_link",
        reveal_ordinal: 9,
        locator: { href: "text/ch09.xhtml", type: "application/xhtml+xml" },
        excerpt_policy: "LOCATOR_ONLY",
      },
      {
        evidence_id: "ev_hidden_anchor",
        reveal_ordinal: 20,
        locator: { href: "text/ch20.xhtml", type: "application/xhtml+xml" },
        excerpt_policy: "LOCATOR_ONLY",
      },
    ],
    entities: [
      {
        entity_id: "e_maid",
        entity_type: "PERSON",
        first_reveal: 1,
        canonical_name_id: "n_maid",
        scope_id: "scope:main",
      },
      {
        entity_id: "e_butler",
        entity_type: "PERSON",
        first_reveal: 2,
        canonical_name_id: "n_butler",
        scope_id: "scope:main",
      },
      {
        entity_id: "e_guest",
        entity_type: "PERSONA",
        first_reveal: 1,
        canonical_name_id: "n_guest",
        scope_id: "scope:main",
      },
      {
        entity_id: "e_lord",
        entity_type: "PERSON",
        first_reveal: 5,
        canonical_name_id: "n_lord",
        scope_id: "scope:main",
      },
      {
        entity_id: "e_kitchen",
        entity_type: "LOCATION",
        first_reveal: 2,
        canonical_name_id: "n_kitchen",
        scope_id: "scope:main",
      },
      {
        entity_id: "e_hallway",
        entity_type: "LOCATION",
        first_reveal: 5,
        canonical_name_id: "n_hallway",
        scope_id: "scope:main",
      },
      {
        entity_id: "e_alias",
        entity_type: "PERSON",
        first_reveal: 1,
        canonical_name_id: "n_alias_canonical",
        scope_id: "scope:main",
      },
      {
        entity_id: "e_diary_person",
        entity_type: "PERSON",
        first_reveal: 6,
        canonical_name_id: "n_diary",
        scope_id: "scope:inner/diary",
      },
      {
        entity_id: "e_secret",
        entity_type: "PERSON",
        first_reveal: 9,
        canonical_name_id: "n_secret",
        scope_id: "scope:main",
      },
    ],
    entity_names: [
      {
        name_id: "n_maid",
        entity_id: "e_maid",
        display_text: "Maid",
        first_reveal: 1,
        name_kind: "CANONICAL",
        evidence_anchor_id: "ev_reg",
      },
      {
        name_id: "n_maid_alias",
        entity_id: "e_maid",
        display_text: "The Housemaid",
        first_reveal: 4,
        name_kind: "ALIAS",
        evidence_anchor_id: "ev_alibi",
      },
      {
        name_id: "n_butler",
        entity_id: "e_butler",
        display_text: "Butler",
        first_reveal: 2,
        name_kind: "CANONICAL",
      },
      {
        name_id: "n_guest",
        entity_id: "e_guest",
        display_text: "The Grey Visitor",
        first_reveal: 1,
        name_kind: "CANONICAL",
      },
      {
        name_id: "n_guest_hidden_anchor",
        entity_id: "e_guest",
        display_text: "Hidden Anchor Name",
        first_reveal: 1,
        name_kind: "ALIAS",
        evidence_anchor_id: "ev_hidden_anchor",
      },
      {
        name_id: "n_lord",
        entity_id: "e_lord",
        display_text: "Lord Harrington",
        first_reveal: 5,
        name_kind: "CANONICAL",
      },
      {
        name_id: "n_kitchen",
        entity_id: "e_kitchen",
        display_text: "Kitchen",
        first_reveal: 2,
        name_kind: "CANONICAL",
      },
      {
        name_id: "n_hallway",
        entity_id: "e_hallway",
        display_text: "Hallway",
        first_reveal: 5,
        name_kind: "CANONICAL",
      },
      {
        name_id: "n_alias_early",
        entity_id: "e_alias",
        display_text: "The Masked Figure",
        first_reveal: 1,
        name_kind: "ALIAS",
        evidence_anchor_id: "ev_reg",
      },
      {
        name_id: "n_alias_canonical",
        entity_id: "e_alias",
        display_text: "Canonical Name",
        first_reveal: 5,
        name_kind: "CANONICAL",
        evidence_anchor_id: "ev_butler",
      },
      {
        name_id: "n_diary",
        entity_id: "e_diary_person",
        display_text: "Diary Writer",
        first_reveal: 6,
        name_kind: "CANONICAL",
        evidence_anchor_id: "ev_diary",
      },
      {
        name_id: "n_secret",
        entity_id: "e_secret",
        display_text: "Secret Culprit",
        first_reveal: 9,
        name_kind: "CANONICAL",
        evidence_anchor_id: "ev_link",
      },
    ],
    assertions: [
      {
        assertion_id: "a_reg",
        subject_id: "e_maid",
        predicate: "registered_as",
        object_ref: { literal: "Maid" },
        attribution: { kind: "NARRATOR" },
        first_reveal: 1,
        evidence_anchor_id: "ev_reg",
        epistemic_status: "OBSERVED",
        scope_id: "scope:main",
      },
      {
        assertion_id: "a_1",
        subject_id: "e_maid",
        predicate: "was_in",
        object_ref: { entity_id: "e_kitchen" },
        attribution: { kind: "WITNESS_CLAIM", speaker_id: "e_maid" },
        first_reveal: 2,
        evidence_anchor_id: "ev_claim",
        epistemic_status: "CLAIMED",
        scope_id: "scope:main",
      },
      {
        assertion_id: "a_target_hidden",
        subject_id: "e_maid",
        predicate: "met",
        object_ref: { entity_id: "e_secret" },
        attribution: { kind: "NARRATOR" },
        first_reveal: 2,
        evidence_anchor_id: "ev_room",
        epistemic_status: "OBSERVED",
        scope_id: "scope:main",
      },
      {
        assertion_id: "a_hidden_anchor",
        subject_id: "e_maid",
        predicate: "secretly",
        object_ref: { literal: "x" },
        attribution: { kind: "NARRATOR" },
        first_reveal: 3,
        evidence_anchor_id: "ev_hidden_anchor",
        epistemic_status: "OBSERVED",
        scope_id: "scope:main",
      },
      {
        assertion_id: "a_hidden_subject",
        subject_id: "e_secret",
        predicate: "did",
        object_ref: { literal: "it" },
        attribution: { kind: "NARRATOR" },
        first_reveal: 2,
        evidence_anchor_id: "ev_room",
        epistemic_status: "OBSERVED",
        scope_id: "scope:main",
      },
      {
        assertion_id: "a_char",
        subject_id: "e_maid",
        predicate: "has_clue",
        object_ref: { literal: "letter" },
        attribution: { kind: "NARRATOR" },
        first_reveal: 4,
        reveal_char_end: 200,
        evidence_anchor_id: "ev_alibi",
        epistemic_status: "OBSERVED",
        scope_id: "scope:main",
      },
      {
        assertion_id: "a_2",
        subject_id: "e_butler",
        predicate: "saw_maid_in",
        object_ref: { entity_id: "e_hallway" },
        attribution: { kind: "WITNESS_CLAIM", speaker_id: "e_butler" },
        first_reveal: 5,
        evidence_anchor_id: "ev_butler",
        epistemic_status: "CLAIMED",
        scope_id: "scope:main",
      },
      {
        assertion_id: "a_inner",
        subject_id: "e_diary_person",
        predicate: "wrote",
        object_ref: { literal: "a clue" },
        attribution: { kind: "NARRATOR" },
        first_reveal: 6,
        evidence_anchor_id: "ev_diary",
        epistemic_status: "OBSERVED",
        scope_id: "scope:inner/diary",
      },
      {
        assertion_id: "a_inferred",
        subject_id: "e_maid",
        predicate: "had_key",
        object_ref: { literal: "true" },
        attribution: { kind: "READER_INFERENCE" },
        first_reveal: 7,
        evidence_anchor_id: "ev_infer",
        epistemic_status: "INFERRED",
        scope_id: "scope:main",
        premise_refs: ["a_1"],
      },
      {
        assertion_id: "a_future",
        subject_id: "e_maid",
        predicate: "confessed",
        object_ref: { literal: "yes" },
        attribution: { kind: "NARRATOR" },
        first_reveal: 9,
        evidence_anchor_id: "ev_link",
        epistemic_status: "OBSERVED",
        scope_id: "scope:main",
      },
    ],
    assertion_transitions: [
      {
        transition_id: "tr_maid_retracted",
        assertion_id: "a_1",
        reveal_ordinal: 8,
        status: "RETRACTED",
        evidence_anchor_id: "ev_retract",
        reason: "Maid withdrew the claim.",
      },
      {
        transition_id: "tr_butler_contradicted",
        assertion_id: "a_2",
        reveal_ordinal: 8,
        status: "CONTRADICTED",
        evidence_anchor_id: "ev_retract",
        reason: "Maid alibi contradicted.",
      },
      {
        transition_id: "tr_maid_future",
        assertion_id: "a_1",
        reveal_ordinal: 12,
        status: "CONTRADICTED",
        evidence_anchor_id: "ev_retract",
      },
    ],
    identity_links: [
      {
        link_id: "link_supported",
        entity_ids: ["e_butler", "e_guest"],
        kind: "SUPPORTED",
        first_reveal: 4,
        evidence_anchor_id: "ev_alibi",
        epistemic_status: "OBSERVED",
        relation: "SAME_AS",
      },
      {
        link_id: "link_guest_lord",
        entity_ids: ["e_lord", "e_guest"],
        kind: "CONFIRMED",
        first_reveal: 9,
        evidence_anchor_id: "ev_link",
        epistemic_status: "OBSERVED",
        relation: "SAME_AS",
      },
    ],
    events: [
      {
        event_id: "event_scene",
        event_type: "SCENE",
        first_reveal: 2,
        participant_ids: ["e_maid", "e_secret"],
        story_time: {
          kind: "RELATIVE",
          expression: "that evening",
          certainty: "PROBABLE",
        },
        evidence_anchor_ids: ["ev_claim"],
        scope_id: "scope:main",
      },
      {
        event_id: "event_hidden_evidence",
        event_type: "DISCOVERY",
        first_reveal: 2,
        evidence_anchor_ids: ["ev_hidden_anchor"],
        scope_id: "scope:main",
      },
      {
        event_id: "event_inner",
        event_type: "DISCOVERY",
        first_reveal: 6,
        participant_ids: ["e_diary_person"],
        evidence_anchor_ids: ["ev_diary"],
        scope_id: "scope:inner/diary",
      },
    ],
    user_overlays: [
      {
        overlay_id: "ov_maid_note",
        object_type: "ENTITY",
        object_id: "e_maid",
        created_at: "2026-01-02T00:00:00Z",
        created_at_reveal: 3,
        kind: "NOTE",
        payload: { text: "remember alibi" },
        visibility: "FROM_CREATION",
      },
      {
        overlay_id: "ov_always_color",
        object_type: "ENTITY",
        object_id: "e_maid",
        created_at: "2026-01-09T00:00:00Z",
        created_at_reveal: 8,
        kind: "COLOR",
        payload: { color: "amber", pinned: true },
        visibility: "ALWAYS",
      },
      {
        overlay_id: "ov_future_target",
        object_type: "ENTITY",
        object_id: "e_secret",
        created_at: "2026-01-01T00:00:00Z",
        created_at_reveal: 1,
        kind: "NOTE",
        payload: { text: "future target" },
        visibility: "ALWAYS",
      },
      {
        overlay_id: "ov_assertion_hyp",
        object_type: "ASSERTION",
        object_id: "a_1",
        created_at: "2026-01-04T00:00:00Z",
        created_at_reveal: 4,
        kind: "HYPOTHESIS_EDGE",
        payload: { hypothesis: "maid lied" },
        visibility: "FROM_CREATION",
      },
    ],
  };
}

function projectFixture(options: {
  readonly horizon: number;
  readonly charOffset?: number;
  readonly query?: string;
  readonly kind?:
    | "all"
    | "entity"
    | "assertion"
    | "event"
    | "scope"
    | "identity_link"
    | "overlay";
  readonly scopeId?: string;
  readonly limit?: number;
  readonly graph?: Record<string, unknown>;
}): NarrativeProjectionResult {
  return projectNarrativeGraph({
    graph: normalizeNarrativeGraph(options.graph ?? createFixtureGraph()),
    horizon: options.horizon,
    ...(options.charOffset !== undefined
      ? { charOffset: options.charOffset }
      : {}),
    ...(options.query !== undefined ? { query: options.query } : {}),
    ...(options.kind !== undefined ? { kind: options.kind } : {}),
    ...(options.scopeId !== undefined ? { scopeId: options.scopeId } : {}),
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
  });
}

function itemIds(result: NarrativeProjectionResult): string[] {
  return result.items.map((item) => {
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
  });
}

function findAssertion(
  result: NarrativeProjectionResult,
  assertionId: string,
): NarrativeProjectedAssertionItem | undefined {
  return result.items.find(
    (item): item is NarrativeProjectedAssertionItem =>
      item.itemKind === "assertion" && item.assertion_id === assertionId,
  );
}

function findEntity(
  result: NarrativeProjectionResult,
  entityId: string,
): NarrativeProjectedEntityItem | undefined {
  return result.items.find(
    (item): item is NarrativeProjectedEntityItem =>
      item.itemKind === "entity" && item.entity_id === entityId,
  );
}

function findOverlay(
  result: NarrativeProjectionResult,
  overlayId: string,
): NarrativeProjectedOverlayItem | undefined {
  return result.items.find(
    (item): item is NarrativeProjectedOverlayItem =>
      item.itemKind === "overlay" && item.overlay_id === overlayId,
  );
}

const TEST_CANVAS_SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TEST_CANVAS_TOKEN_RE = /^[A-Za-z][A-Za-z0-9._:-]{0,63}$/;
const TEST_CANVAS_COLOR_RE =
  /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|token:[a-z0-9_.-]+|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i;
const TEST_CANVAS_UNSAFE_PATTERNS: readonly RegExp[] = [
  /<\s*\/?\s*(?:script|iframe|object|embed|style|link|meta)\b/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
];
function hasCanvasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function assertSafeCanvasString(
  value: unknown,
  label: string,
  maxChars: number,
  allowEmpty = true,
): void {
  expect(typeof value, label).toBe("string");
  const text = value as string;
  expect(text.length, label).toBeLessThanOrEqual(maxChars);
  if (!allowEmpty) {
    expect(text.trim().length, label).toBeGreaterThan(0);
  }
  expect(hasCanvasControlChars(text), label).toBe(false);
  for (const pattern of TEST_CANVAS_UNSAFE_PATTERNS) {
    expect(pattern.test(text), `${label} markup`).toBe(false);
  }
}

function assertCanvasColor(value: unknown, label: string): void {
  expect(typeof value, label).toBe("string");
  expect(TEST_CANVAS_COLOR_RE.test(value as string), label).toBe(true);
}

function assertNoForbiddenKeys(value: unknown, path = "root"): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      assertNoForbiddenKeys(item, `${path}[${index}]`),
    );
    return;
  }
  if (typeof value !== "object" || value === null) {
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    expect(["__proto__", "constructor", "prototype"]).not.toContain(key);
    assertNoForbiddenKeys(child, `${path}.${key}`);
  }
}

function assertSafeStringTree(
  value: unknown,
  path: string,
  maxChars = 100_000,
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      assertSafeStringTree(item, `${path}[${index}]`, maxChars),
    );
    return;
  }
  if (typeof value === "string") {
    expect(hasCanvasControlChars(value), path).toBe(false);
    for (const pattern of TEST_CANVAS_UNSAFE_PATTERNS) {
      expect(pattern.test(value), `${path} markup`).toBe(false);
    }
    expect(value.length, path).toBeLessThanOrEqual(maxChars);
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      expect(hasCanvasControlChars(key), `${path}.${key}`).toBe(false);
      assertSafeStringTree(child, `${path}.${key}`, maxChars);
    }
  }
}

function assertValidCanvasProjection(
  result: NarrativeCanvasProjectionResult,
): void {
  expect(Object.keys(result).sort()).toEqual(["document", "warnings"]);
  expect(Array.isArray(result.warnings)).toBe(true);
  expect(result.warnings.length).toBeLessThanOrEqual(64);
  for (const warning of result.warnings) {
    assertSafeCanvasString(warning, "warning", 512, false);
  }
  const doc = result.document;
  expect(doc.format).toBe("kveria.canvas");
  expect(doc.schemaVersion).toBe(2);
  expect(TEST_CANVAS_SAFE_ID_RE.test(doc.id)).toBe(true);
  assertSafeCanvasString(doc.title, "document.title", 512);
  expect(doc.resources).toEqual([]);
  expect(doc.strokes).toEqual([]);
  expect(doc.layers).toEqual([
    {
      id: "layer-background",
      name: "Background",
      order: 0,
      visible: true,
      locked: false,
      opacity: 1,
      kind: "background",
    },
    {
      id: "layer-default",
      name: "Default",
      order: 1,
      visible: true,
      locked: false,
      opacity: 1,
      kind: "default",
    },
    {
      id: "layer-foreground",
      name: "Foreground Ink",
      order: 2,
      visible: true,
      locked: false,
      opacity: 1,
      kind: "foreground",
    },
  ]);
  expect(doc.extensions["kveria.linkedView"]).toBeUndefined();
  expect(doc.extensions["kveria.actorWorld"]).toEqual({ schemaVersion: 1 });
  assertSafeStringTree(doc, "document");
  assertNoForbiddenKeys(doc);
  const json = JSON.stringify(result);
  expect(json).not.toContain("kveria.linkedView");

  expect(doc.nodes.length).toBeLessThanOrEqual(NARRATIVE_CANVAS_MAX_NODES);
  expect(doc.edges.length).toBeLessThanOrEqual(NARRATIVE_CANVAS_MAX_EDGES);
  const layerIds = new Set(doc.layers.map((layer) => layer.id));
  const nodesById = new Map<string, NarrativeCanvasNode>();
  for (const node of doc.nodes) {
    expect(TEST_CANVAS_SAFE_ID_RE.test(node.id), node.id).toBe(true);
    expect(nodesById.has(node.id), `duplicate node ${node.id}`).toBe(false);
    nodesById.set(node.id, node);
    expect(TEST_CANVAS_TOKEN_RE.test(node.type), node.type).toBe(true);
    expect(Number.isInteger(node.typeVersion)).toBe(true);
    expect(node.typeVersion).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(node.position.x)).toBe(true);
    expect(Number.isFinite(node.position.y)).toBe(true);
    expect(Math.abs(node.position.x)).toBeLessThanOrEqual(100_000_000);
    expect(Math.abs(node.position.y)).toBeLessThanOrEqual(100_000_000);
    expect(node.size.width).toBeGreaterThanOrEqual(1);
    expect(node.size.height).toBeGreaterThanOrEqual(1);
    if (node.layerId !== undefined) {
      expect(layerIds.has(node.layerId), `layer ${node.layerId}`).toBe(true);
    }
    if (node.style !== undefined) {
      for (const key of Object.keys(node.style)) {
        expect([
          "fill",
          "stroke",
          "textColor",
          "opacity",
          "strokeWidth",
          "fontSize",
        ]).toContain(key);
      }
      for (const key of ["fill", "stroke", "textColor"] as const) {
        if (node.style[key] !== undefined) {
          assertCanvasColor(node.style[key], `node ${node.id}.${key}`);
        }
      }
      if (typeof node.style.opacity === "number") {
        expect(node.style.opacity).toBeGreaterThanOrEqual(0);
        expect(node.style.opacity).toBeLessThanOrEqual(1);
      }
    }
    expect(typeof node.data).toBe("object");
    expect(node.data).not.toBeNull();
  }
  const groupNodeIds = new Set(
    doc.nodes.filter((node) => node.type === "group").map((node) => node.id),
  );
  const nodeIds = new Set(doc.nodes.map((node) => node.id));
  for (const node of doc.nodes) {
    if (node.parentId !== undefined) {
      expect(groupNodeIds.has(node.parentId), `parent ${node.parentId}`).toBe(
        true,
      );
    }
    const actor = node.extensions?.["kveria.actor"] as
      | {
          readonly schemaVersion: number;
          readonly controls?: readonly {
            readonly id: string;
            readonly label: string;
            readonly kind?: string;
            readonly action: {
              readonly type: string;
              readonly target?: string;
            };
          }[];
        }
      | undefined;
    if (actor === undefined) {
      continue;
    }
    expect(actor.schemaVersion).toBe(1);
    const controls = actor.controls ?? [];
    expect(controls.length).toBeLessThanOrEqual(NARRATIVE_CANVAS_MAX_CONTROLS);
    const controlIds = new Set<string>();
    for (const control of controls) {
      expect(TEST_CANVAS_SAFE_ID_RE.test(control.id)).toBe(true);
      expect(controlIds.has(control.id)).toBe(false);
      controlIds.add(control.id);
      assertSafeCanvasString(control.label, "control.label", 128, false);
      expect(["button", "toggle", undefined]).toContain(control.kind);
      expect([
        "node.show",
        "node.hide",
        "node.toggle",
        "group.expand",
        "group.collapse",
        "group.toggle",
        "camera.focus",
      ]).toContain(control.action.type);
      const target = control.action.target;
      expect(typeof target).toBe("string");
      if (control.action.type.startsWith("group.")) {
        expect(groupNodeIds.has(target as string)).toBe(true);
      } else {
        expect(nodeIds.has(target as string)).toBe(true);
      }
    }
  }

  const edgeIds = new Set<string>();
  for (const edge of doc.edges) {
    expect(TEST_CANVAS_SAFE_ID_RE.test(edge.id), edge.id).toBe(true);
    expect(edgeIds.has(edge.id)).toBe(false);
    edgeIds.add(edge.id);
    expect(Number.isInteger(edge.typeVersion)).toBe(true);
    expect(edge.typeVersion).toBeGreaterThanOrEqual(1);
    expect(nodeIds.has(edge.source), `edge source ${edge.source}`).toBe(true);
    expect(nodeIds.has(edge.target), `edge target ${edge.target}`).toBe(true);
    expect(["default", "straight", "step", "smoothstep", "bezier"]).toContain(
      edge.type,
    );
    if (edge.label !== undefined) {
      assertSafeCanvasString(edge.label, `edge ${edge.id}.label`, 512);
    }
    if (edge.dataType !== undefined) {
      expect(TEST_CANVAS_TOKEN_RE.test(edge.dataType)).toBe(true);
    }
    if (edge.layerId !== undefined) {
      expect(layerIds.has(edge.layerId)).toBe(true);
    }
  }
}

function buildLargeCanvasGraph(
  assertionCount: number,
): Record<string, unknown> {
  const evidenceAnchors = Array.from(
    { length: assertionCount },
    (_, index) => ({
      evidence_id: `ev_${index}`,
      reveal_ordinal: 1,
      locator: {
        href: `text/ch${index}.xhtml`,
        type: "application/xhtml+xml",
        title: `Chapter ${index}`,
      },
      excerpt_policy: "LOCATOR_ONLY",
    }),
  );
  const assertions = Array.from({ length: assertionCount }, (_, index) => ({
    assertion_id: `a_${String(index).padStart(3, "0")}`,
    subject_id: "e_sub",
    predicate: `pred_${index}`,
    object_ref: { entity_id: "e_sub" },
    attribution: { kind: "NARRATOR" },
    first_reveal: 1,
    evidence_anchor_id: `ev_${index}`,
    epistemic_status: "OBSERVED",
  }));
  return {
    graph_schema_version: 1,
    entities: [
      {
        entity_id: "e_sub",
        entity_type: "PERSON",
        first_reveal: 1,
        canonical_name_id: "n_sub",
        notes: "SECRET CANVAS NOTES NEVER PROJECTED",
      },
    ],
    entity_names: [
      {
        name_id: "n_sub",
        entity_id: "e_sub",
        display_text: "Subject",
        first_reveal: 1,
        name_kind: "CANONICAL",
      },
    ],
    evidence_anchors: evidenceAnchors,
    assertions,
  };
}

describe("Mixu Narrative Domain Profile Official Plugin", () => {
  test("normalizes valid graphs and rejects malformed graph contracts", () => {
    const normalized = normalizeNarrativeGraph(createFixtureGraph());
    expect(normalized.graph_schema_version).toBe(1);
    expect(normalized.work_id).toBe("work_locked_stair");
    expect(normalized.entities.length).toBe(9);
    expect(normalized.assertions.length).toBe(10);

    expect(() =>
      normalizeNarrativeGraph({
        ...createFixtureGraph(),
        graph_schema_version: 2,
      }),
    ).toThrow("Unsupported graph_schema_version");

    const duplicateEntities = {
      graph_schema_version: 1,
      entities: [
        { entity_id: "e_dup", entity_type: "PERSON", first_reveal: 1 },
        { entity_id: "e_dup", entity_type: "PERSON", first_reveal: 1 },
      ],
    };
    expect(() => normalizeNarrativeGraph(duplicateEntities)).toThrow(
      "Duplicate entity_id",
    );

    const badObjectRef = {
      graph_schema_version: 1,
      assertions: [
        {
          assertion_id: "a_bad",
          subject_id: "e_a",
          predicate: "is",
          object_ref: { entity_id: "e_b", literal: "both" },
          attribution: { kind: "NARRATOR" },
          first_reveal: 1,
          evidence_anchor_id: "ev_a",
          epistemic_status: "OBSERVED",
        },
      ],
    };
    expect(() => normalizeNarrativeGraph(badObjectRef)).toThrow(
      "exactly one of entity_id or literal",
    );

    const forbiddenPayload = JSON.parse(
      '{"graph_schema_version":1,"user_overlays":[{"overlay_id":"ov_bad","object_type":"ENTITY","object_id":"e_a","created_at":"2026-01-01T00:00:00Z","created_at_reveal":1,"kind":"NOTE","payload":{"__proto__":{"polluted":true}},"visibility":"ALWAYS"}]}',
    ) as Record<string, unknown>;
    expect(() => normalizeNarrativeGraph(forbiddenPayload)).toThrow(
      "forbidden key",
    );
  });

  test("enforces monotonic reveal horizons and omits unrevealed records", () => {
    const horizon1 = projectFixture({ horizon: 1, limit: 100 });
    const json1 = JSON.stringify(horizon1);

    expect(itemIds(horizon1)).toContain("e_maid");
    expect(itemIds(horizon1)).toContain("a_reg");
    expect(itemIds(horizon1)).not.toContain("a_1");
    expect(itemIds(horizon1)).not.toContain("e_secret");
    expect(itemIds(horizon1)).not.toContain("scope:inner/diary");
    expect(json1).not.toContain("a_future");
    expect(json1).not.toContain("e_secret");
    expect(json1).not.toContain("Secret Culprit");
    expect(json1).not.toContain("Diary Writer");
    expect(json1).not.toContain("Lord Harrington");
    expect(json1).not.toContain("Canonical Name");
    expect(json1).not.toContain("Hidden Anchor Name");
    expect(json1).not.toContain("secret excerpt should never show");

    const horizon2 = projectFixture({ horizon: 2, limit: 100 });
    expect(itemIds(horizon2)).toContain("a_1");
    expect(itemIds(horizon2)).not.toContain("a_2");
    expect(itemIds(horizon2)).not.toContain("e_lord");

    const horizon5 = projectFixture({ horizon: 5, limit: 100 });
    const a1At5 = findAssertion(horizon5, "a_1");
    const a2At5 = findAssertion(horizon5, "a_2");
    expect(a1At5?.epistemic_status).toBe("CLAIMED");
    expect(a1At5?.evidence.excerpt).toBe("Maid said she was in the kitchen.");
    expect(a2At5?.epistemic_status).toBe("CLAIMED");
    expect(JSON.stringify(horizon5)).not.toContain("scope:inner/diary");
    expect(JSON.stringify(horizon5)).not.toContain("event_inner");
    expect(JSON.stringify(horizon5)).not.toContain("a_hidden_anchor");
    expect(JSON.stringify(horizon5)).not.toContain("a_hidden_subject");
    expect(JSON.stringify(horizon5)).not.toContain("a_target_hidden");
  });

  test("applies retroactive status protection, inference pruning, and right-endpoint gating", () => {
    const horizon4Before = projectFixture({
      horizon: 4,
      charOffset: 199,
      limit: 100,
    });
    expect(itemIds(horizon4Before)).not.toContain("a_char");

    const horizon4At = projectFixture({
      horizon: 4,
      charOffset: 200,
      limit: 100,
    });
    expect(itemIds(horizon4At)).toContain("a_char");

    const horizon7 = projectFixture({ horizon: 7, limit: 100 });
    const inferredAt7 = findAssertion(horizon7, "a_inferred");
    expect(inferredAt7?.epistemic_status).toBe("INFERRED");

    const horizon8 = projectFixture({ horizon: 8, limit: 100 });
    const a1At8 = findAssertion(horizon8, "a_1");
    const a2At8 = findAssertion(horizon8, "a_2");
    expect(a1At8?.epistemic_status).toBe("RETRACTED");
    expect(a1At8?.initial_epistemic_status).toBe("CLAIMED");
    expect(a1At8?.transitions.length).toBe(1);
    expect(a1At8?.transitions[0]?.status).toBe("RETRACTED");
    expect(a2At8?.epistemic_status).toBe("CONTRADICTED");
    expect(itemIds(horizon8)).not.toContain("a_inferred");
    expect(JSON.stringify(horizon8)).not.toContain("a_inferred");

    const horizon9 = projectFixture({
      horizon: 9,
      query: "a_1",
      limit: 100,
    });
    const a1At9 = findAssertion(horizon9, "a_1");
    expect(a1At9?.epistemic_status).toBe("RETRACTED");
    expect(a1At9?.transitions.length).toBe(1);
  });

  test("isolates inner scopes and hides scopes with unrevealed parents", () => {
    const horizon5 = projectFixture({ horizon: 5, limit: 100 });
    const ids5 = itemIds(horizon5);
    expect(ids5).not.toContain("scope:orphan");
    expect(ids5).not.toContain("scope:inner/diary");
    expect(ids5).not.toContain("e_diary_person");
    expect(ids5).not.toContain("a_inner");

    const horizon6 = projectFixture({ horizon: 6, limit: 100 });
    const ids6 = itemIds(horizon6);
    expect(ids6).toContain("scope:inner/diary");
    expect(ids6).toContain("e_diary_person");
    expect(ids6).toContain("a_inner");
    expect(ids6).toContain("event_inner");
    expect(ids6).not.toContain("scope:orphan");

    const innerOnly = projectFixture({
      horizon: 6,
      scopeId: "scope:inner/diary",
      limit: 100,
    });
    expect(itemIds(innerOnly).sort()).toEqual(
      ["a_inner", "e_diary_person", "event_inner", "scope:inner/diary"].sort(),
    );
    for (const item of innerOnly.items) {
      if (item.itemKind === "scope") {
        expect(item.scope_id).toBe("scope:inner/diary");
      } else {
        expect(item).toHaveProperty("scope_id", "scope:inner/diary");
      }
    }

    const hiddenScopeQuery = projectFixture({
      horizon: 5,
      scopeId: "scope:theory/kelvin",
      limit: 100,
    });
    expect(hiddenScopeQuery.items).toEqual([]);
    expect(hiddenScopeQuery.matchedCount).toBe(0);

    const theoryScope = projectFixture({
      horizon: 8,
      scopeId: "scope:theory/kelvin",
      kind: "scope",
    });
    expect(itemIds(theoryScope)).toEqual(["scope:theory/kelvin"]);
  });

  test("delays identity collapse until observed confirmation and respects alias isolation", () => {
    const horizon4 = projectFixture({ horizon: 4, limit: 100 });
    const guest4 = findEntity(horizon4, "e_guest");
    const lordMissing4 = findEntity(horizon4, "e_lord");
    expect(guest4?.resolved_entity_id).toBe("e_guest");
    expect(guest4?.display_name).toBe("The Grey Visitor");
    expect(lordMissing4).toBeUndefined();

    const supportedLink = horizon4.items.find(
      (item): item is NarrativeProjectedIdentityLinkItem =>
        item.itemKind === "identity_link" && item.link_id === "link_supported",
    );
    expect(supportedLink?.collapsed).toBe(false);

    const aliasAt1 = findEntity(
      projectFixture({ horizon: 1, limit: 100 }),
      "e_alias",
    );
    expect(aliasAt1?.display_name).toBe("The Masked Figure");
    expect(aliasAt1?.visible_names.map((name) => name.display_text)).toEqual([
      "The Masked Figure",
    ]);

    const aliasAt4 = findEntity(
      projectFixture({ horizon: 4, limit: 100 }),
      "e_alias",
    );
    expect(aliasAt4?.display_name).toBe("The Masked Figure");
    expect(JSON.stringify(aliasAt4)).not.toContain("Canonical Name");

    const aliasAt5 = findEntity(
      projectFixture({ horizon: 5, limit: 100 }),
      "e_alias",
    );
    expect(aliasAt5?.display_name).toBe("Canonical Name");
    expect(aliasAt5?.visible_names.map((name) => name.display_text)).toEqual([
      "The Masked Figure",
      "Canonical Name",
    ]);

    const horizon8 = projectFixture({ horizon: 8, limit: 100 });
    expect(itemIds(horizon8)).not.toContain("link_guest_lord");
    const lord8 = findEntity(horizon8, "e_lord");
    expect(lord8?.resolved_entity_id).toBe("e_lord");

    const horizon9 = projectFixture({ horizon: 9, limit: 100 });
    const guest9 = findEntity(horizon9, "e_guest");
    const lord9 = findEntity(horizon9, "e_lord");
    expect(guest9?.resolved_entity_id).toBe("e_guest");
    expect(lord9?.resolved_entity_id).toBe("e_guest");
    expect(lord9?.display_name).toBe("Lord Harrington");

    const confirmedLink = horizon9.items.find(
      (item): item is NarrativeProjectedIdentityLinkItem =>
        item.itemKind === "identity_link" && item.link_id === "link_guest_lord",
    );
    expect(confirmedLink?.collapsed).toBe(true);
    expect(confirmedLink?.epistemic_status).toBe("OBSERVED");
  });

  test("does not collapse claimed, framed, or distinct identity links", () => {
    const graph = {
      graph_schema_version: 1,
      evidence_anchors: [
        {
          evidence_id: "ev_id",
          reveal_ordinal: 1,
          locator: { href: "text/ch01.xhtml", type: "application/xhtml+xml" },
          excerpt_policy: "LOCATOR_ONLY",
        },
      ],
      entities: [
        { entity_id: "e_a", entity_type: "PERSON", first_reveal: 1 },
        { entity_id: "e_b", entity_type: "PERSON", first_reveal: 1 },
        { entity_id: "e_c", entity_type: "PERSON", first_reveal: 1 },
      ],
      entity_names: [
        {
          name_id: "n_a",
          entity_id: "e_a",
          display_text: "A",
          first_reveal: 1,
          name_kind: "CANONICAL",
        },
        {
          name_id: "n_b",
          entity_id: "e_b",
          display_text: "B",
          first_reveal: 1,
          name_kind: "CANONICAL",
        },
        {
          name_id: "n_c",
          entity_id: "e_c",
          display_text: "C",
          first_reveal: 1,
          name_kind: "CANONICAL",
        },
      ],
      identity_links: [
        {
          link_id: "link_claimed",
          entity_ids: ["e_a", "e_b"],
          kind: "CONFIRMED",
          first_reveal: 1,
          evidence_anchor_id: "ev_id",
          epistemic_status: "CLAIMED",
          relation: "SAME_AS",
        },
        {
          link_id: "link_framed",
          entity_ids: ["e_a", "e_b"],
          kind: "CONFIRMED",
          first_reveal: 1,
          evidence_anchor_id: "ev_id",
          epistemic_status: "OBSERVED",
          relation: "SAME_AS",
          frame_id: "frame_1",
        },
        {
          link_id: "link_distinct",
          entity_ids: ["e_a", "e_b"],
          kind: "CONFIRMED",
          first_reveal: 1,
          evidence_anchor_id: "ev_id",
          epistemic_status: "OBSERVED",
          relation: "DISTINCT",
        },
        {
          link_id: "link_observed",
          entity_ids: ["e_b", "e_c"],
          kind: "CONFIRMED",
          first_reveal: 1,
          evidence_anchor_id: "ev_id",
          epistemic_status: "OBSERVED",
          relation: "SAME_AS",
        },
      ],
    };
    const result = projectNarrativeGraph({
      graph: normalizeNarrativeGraph(graph),
      horizon: 1,
      kind: "identity_link",
      limit: 100,
    });
    const links = result.items.filter(
      (item): item is NarrativeProjectedIdentityLinkItem =>
        item.itemKind === "identity_link",
    );
    expect(
      links.find((link) => link.link_id === "link_claimed")?.collapsed,
    ).toBe(false);
    expect(
      links.find((link) => link.link_id === "link_framed")?.collapsed,
    ).toBe(false);
    expect(
      links.find((link) => link.link_id === "link_distinct")?.collapsed,
    ).toBe(false);
    expect(
      links.find((link) => link.link_id === "link_observed")?.collapsed,
    ).toBe(true);

    const entities = projectNarrativeGraph({
      graph: normalizeNarrativeGraph(graph),
      horizon: 1,
      kind: "entity",
      limit: 100,
    });
    const entityB = findEntity(entities, "e_b");
    const entityC = findEntity(entities, "e_c");
    expect(entityB?.resolved_entity_id).toBe("e_b");
    expect(entityC?.resolved_entity_id).toBe("e_b");
  });

  test("grounds evidence, strips locator-only excerpts, and truncates long excerpts", () => {
    const horizon2 = projectFixture({ horizon: 2, limit: 100 });
    const aReg = findAssertion(horizon2, "a_reg");
    expect(aReg?.evidence.excerpt_policy).toBe("LOCATOR_ONLY");
    expect(aReg?.evidence.excerpt).toBeUndefined();
    expect(JSON.stringify(horizon2)).not.toContain(
      "secret excerpt should never show",
    );

    const eventScene = horizon2.items.find(
      (item) => item.itemKind === "event" && item.event_id === "event_scene",
    );
    expect(eventScene?.itemKind).toBe("event");
    if (eventScene?.itemKind === "event") {
      expect(eventScene.participant_ids).toEqual(["e_maid"]);
    }
    expect(itemIds(horizon2)).not.toContain("event_hidden_evidence");

    const longExcerpt = "q".repeat(NARRATIVE_MAX_EVIDENCE_EXCERPT_CHARS + 150);
    const minimal = {
      graph_schema_version: 1,
      evidence_anchors: [
        {
          evidence_id: "ev_long",
          reveal_ordinal: 1,
          locator: { href: "text/ch01.xhtml", type: "application/xhtml+xml" },
          excerpt_policy: "PUBLIC_DOMAIN_QUOTE",
          excerpt: longExcerpt,
        },
      ],
      entities: [{ entity_id: "e_a", entity_type: "PERSON", first_reveal: 1 }],
      assertions: [
        {
          assertion_id: "a_long",
          subject_id: "e_a",
          predicate: "quoted",
          object_ref: { literal: "long" },
          attribution: { kind: "NARRATOR" },
          first_reveal: 1,
          evidence_anchor_id: "ev_long",
          epistemic_status: "OBSERVED",
        },
      ],
    };
    const longResult = projectNarrativeGraph({
      graph: normalizeNarrativeGraph(minimal),
      horizon: 1,
      kind: "assertion",
    });
    const longAssertion = findAssertion(longResult, "a_long");
    expect(longAssertion?.evidence.excerpt?.length).toBe(
      NARRATIVE_MAX_EVIDENCE_EXCERPT_CHARS,
    );
  });

  test("projects reader overlays according to creation horizon and target visibility", () => {
    const horizon2 = projectFixture({
      horizon: 2,
      kind: "overlay",
      limit: 100,
    });
    expect(itemIds(horizon2)).toEqual(["ov_always_color"]);
    expect(itemIds(horizon2)).not.toContain("ov_future_target");

    const horizon3 = projectFixture({
      horizon: 3,
      kind: "overlay",
      limit: 100,
    });
    expect(itemIds(horizon3)).toContain("ov_maid_note");
    expect(findOverlay(horizon3, "ov_maid_note")?.payload).toEqual({
      text: "remember alibi",
    });

    const horizon4 = projectFixture({
      horizon: 4,
      kind: "overlay",
      limit: 100,
    });
    expect(itemIds(horizon4)).toContain("ov_assertion_hyp");

    const horizon9 = projectFixture({
      horizon: 9,
      kind: "overlay",
      limit: 100,
    });
    expect(itemIds(horizon9)).toContain("ov_future_target");
  });

  test("ranks exact surface matches first and enforces query, kind, and limit caps", () => {
    const maidQuery = projectFixture({
      horizon: 7,
      query: "Maid",
      limit: 100,
    });
    expect(maidQuery.items[0]?.itemKind).toBe("entity");
    if (maidQuery.items[0]?.itemKind === "entity") {
      expect(maidQuery.items[0].entity_id).toBe("e_maid");
    }
    expect(maidQuery.matchedCount).toBeGreaterThan(1);

    const limited = projectFixture({
      horizon: 7,
      query: "Maid",
      limit: 1,
    });
    expect(limited.items.length).toBe(1);
    expect(limited.returnedCount).toBe(1);
    expect(limited.truncated).toBe(true);
    expect(limited.matchedCount).toBe(maidQuery.matchedCount);

    const kitchenQuery = projectFixture({
      horizon: 7,
      query: "kitchen",
      limit: 100,
    });
    expect(itemIds(kitchenQuery)).toContain("e_kitchen");
    expect(itemIds(kitchenQuery)).toContain("a_1");

    const assertionsOnly = projectFixture({
      horizon: 7,
      kind: "assertion",
      limit: 100,
    });
    expect(
      assertionsOnly.items.every((item) => item.itemKind === "assertion"),
    ).toBe(true);

    const none = projectFixture({
      horizon: 7,
      query: "nonexistent-token-xyz",
      limit: 100,
    });
    expect(none.items).toEqual([]);
    expect(none.matchedCount).toBe(0);
    expect(none.truncated).toBe(false);

    expect(() => projectFixture({ horizon: 1, limit: 0 })).toThrow(
      "limit must be an integer between 1 and",
    );
    expect(() =>
      projectFixture({ horizon: 1, limit: NARRATIVE_MAX_LIMIT + 1 }),
    ).toThrow("limit must be an integer between 1 and");
    expect(() =>
      projectFixture({
        horizon: 1,
        query: "q".repeat(NARRATIVE_MAX_QUERY_CHARS + 1),
      }),
    ).toThrow(`query must be at most ${NARRATIVE_MAX_QUERY_CHARS}`);
  });

  test("omits hidden attribution context anchors and POV entity qualifiers at earlier horizons", () => {
    const graph = {
      graph_schema_version: 1,
      evidence_anchors: [
        {
          evidence_id: "ev_visible",
          reveal_ordinal: 1,
          locator: { href: "text/ch01.xhtml", type: "application/xhtml+xml" },
          excerpt_policy: "LOCATOR_ONLY",
        },
        {
          evidence_id: "ev_hidden_context",
          reveal_ordinal: 20,
          locator: { href: "text/ch20.xhtml", type: "application/xhtml+xml" },
          excerpt_policy: "LOCATOR_ONLY",
        },
      ],
      entities: [
        { entity_id: "e_visible", entity_type: "PERSON", first_reveal: 1 },
        { entity_id: "e_hidden_pov", entity_type: "PERSON", first_reveal: 9 },
      ],
      assertions: [
        {
          assertion_id: "a_visibility",
          subject_id: "e_visible",
          predicate: "claims",
          object_ref: { literal: "clue" },
          attribution: {
            kind: "WITNESS_CLAIM",
            speaker_id: "e_visible",
            context_anchor_id: "ev_hidden_context",
          },
          qualifier: {
            story_time: "dawn",
            pov_entity_id: "e_hidden_pov",
          },
          first_reveal: 1,
          evidence_anchor_id: "ev_visible",
          epistemic_status: "CLAIMED",
        },
      ],
    };
    const projectAt = (horizon: number) =>
      projectNarrativeGraph({
        graph: normalizeNarrativeGraph(graph),
        horizon,
        kind: "assertion",
        limit: 100,
      });

    const horizon1 = projectAt(1);
    const assertion1 = findAssertion(horizon1, "a_visibility");
    expect(assertion1).toBeDefined();
    expect(assertion1?.attribution.context_anchor_id).toBeUndefined();
    expect(assertion1?.qualifier?.pov_entity_id).toBeUndefined();
    expect(assertion1?.qualifier?.story_time).toBe("dawn");
    expect(JSON.stringify(horizon1)).not.toContain("ev_hidden_context");
    expect(JSON.stringify(horizon1)).not.toContain("e_hidden_pov");

    const horizon9 = projectAt(9);
    const assertion9 = findAssertion(horizon9, "a_visibility");
    expect(assertion9?.attribution.context_anchor_id).toBeUndefined();
    expect(assertion9?.qualifier?.pov_entity_id).toBe("e_hidden_pov");
    expect(JSON.stringify(horizon9)).not.toContain("ev_hidden_context");

    const horizon20 = projectAt(20);
    const assertion20 = findAssertion(horizon20, "a_visibility");
    expect(assertion20?.attribution.context_anchor_id).toBe(
      "ev_hidden_context",
    );
    expect(assertion20?.qualifier?.pov_entity_id).toBe("e_hidden_pov");

    const qualifierOnlyHidden = projectNarrativeGraph({
      graph: normalizeNarrativeGraph({
        graph_schema_version: 1,
        evidence_anchors: [
          {
            evidence_id: "ev_visible",
            reveal_ordinal: 1,
            locator: {
              href: "text/ch01.xhtml",
              type: "application/xhtml+xml",
            },
            excerpt_policy: "LOCATOR_ONLY",
          },
        ],
        entities: [
          { entity_id: "e_visible", entity_type: "PERSON", first_reveal: 1 },
          { entity_id: "e_hidden_pov", entity_type: "PERSON", first_reveal: 9 },
        ],
        assertions: [
          {
            assertion_id: "a_hidden_qualifier_only",
            subject_id: "e_visible",
            predicate: "wonders",
            object_ref: { literal: "why" },
            attribution: { kind: "NARRATOR" },
            qualifier: { pov_entity_id: "e_hidden_pov" },
            first_reveal: 1,
            evidence_anchor_id: "ev_visible",
            epistemic_status: "OBSERVED",
          },
        ],
      }),
      horizon: 1,
      kind: "assertion",
      limit: 100,
    });
    const assertionOnly = findAssertion(
      qualifierOnlyHidden,
      "a_hidden_qualifier_only",
    );
    expect(assertionOnly?.qualifier).toBeUndefined();
    expect(JSON.stringify(qualifierOnlyHidden)).not.toContain("e_hidden_pov");
  });

  test("tool RPC returns grounded projections from object and JSON graph arguments", () => {
    const result = handleMixuNarrativeToolRpc({
      toolName: MIXU_NARRATIVE_TOOL_NAME,
      args: {
        graph: createFixtureGraph(),
        horizon: 8,
        kind: "assertion",
        limit: 100,
      },
    });
    expect(result.kind).toBe("mixu-narrative-projection");
    expect(result.graphSchemaVersion).toBe(1);
    expect(result.returnedCount).toBeGreaterThan(0);
    expect(findAssertion(result, "a_1")?.epistemic_status).toBe("RETRACTED");
    expect(findAssertion(result, "a_inferred")).toBeUndefined();

    const fromJsonString = handleMixuNarrativeToolRpc({
      toolName: MIXU_NARRATIVE_TOOL_NAME,
      args: {
        graph: JSON.stringify(createFixtureGraph()),
        horizon: 2,
        query: "Maid",
        limit: 5,
      },
    });
    expect(fromJsonString.horizon.ordinal).toBe(2);
    expect(fromJsonString.query).toBe("Maid");
    expect(fromJsonString.limit).toBe(5);

    expect(() =>
      handleMixuNarrativeToolRpc({
        toolName: "other_tool",
        args: { graph: createFixtureGraph(), horizon: 1 },
      }),
    ).toThrow("Unsupported mixu-narrative tool");
    expect(() =>
      handleMixuNarrativeToolRpc({
        toolName: MIXU_NARRATIVE_TOOL_NAME,
        args: { graph: "{bad-json", horizon: 1 },
      }),
    ).toThrow("must be valid JSON");
    expect(() => handleMixuNarrativeRpc("plugin.unknown", {})).toThrow(
      "Unsupported mixu-narrative plugin method",
    );
  });

  test("viewer renders sanitized Markdown at the requested horizon without spoilers", () => {
    const document = {
      title: "Locked Stair <script>",
      graph: createFixtureGraph(),
      horizon: 8,
      limit: 100,
      query: "",
    };
    const rendered = renderMixuNarrativeViewer({
      filePath: "/home/alice/private/locked.narrative.json",
      extension: ".narrative.json",
      contentText: JSON.stringify(document),
    });
    expect(rendered.kind).toBe("markdown");
    expect(rendered.markdown.startsWith("# Locked Stair &lt;script&gt;")).toBe(
      true,
    );
    expect(rendered.markdown).toContain("Reader horizon:** ordinal 8");
    expect(rendered.markdown).toContain("a\\_1");
    expect(rendered.markdown).toContain("RETRACTED");
    expect(rendered.markdown).not.toContain("<script>");
    expect(rendered.markdown).not.toContain("a_inferred");
    expect(rendered.markdown).not.toContain("a_future");
    expect(rendered.markdown).not.toContain("Secret Culprit");
    expect(rendered.markdown).not.toContain("/home/alice");
    expect(rendered.markdown).not.toContain("secret excerpt should never show");
    expect(rendered.summary).toContain("reader horizon 8");

    const base64Rendered = renderMixuNarrativeViewer({
      filePath: "C:\\Users\\alice\\private\\locked.mixu.json",
      extension: ".mixu.json",
      contentBase64: Buffer.from(JSON.stringify(document), "utf8").toString(
        "base64",
      ),
    });
    expect(base64Rendered.kind).toBe("markdown");
    expect(base64Rendered.markdown).toContain("Locked Stair &lt;script&gt;");
    expect(base64Rendered.markdown).not.toContain("Users");

    const invalidJson = renderMixuNarrativeViewer({
      filePath: "broken.narrative.json",
      contentText: "{not-json",
    });
    expect(invalidJson.markdown).toContain("Unable to render narrative graph");
    expect(invalidJson.markdown).toContain("not valid JSON");
    expect(invalidJson.summary).toBe("Narrative graph could not be rendered.");

    const empty = renderMixuNarrativeViewer({
      filePath: "empty.narrative.json",
      contentText: "",
    });
    expect(empty.markdown).toContain("Document content is empty");

    const viaRpc = handleMixuNarrativeViewerRpc({
      viewerId: "narrative-graph",
      filePath: "locked.narrative.json",
      extension: ".narrative.json",
      contentText: JSON.stringify(document),
    });
    expect(viaRpc.kind).toBe("markdown");
    expect(viaRpc.markdown.startsWith("# Locked Stair &lt;script&gt;")).toBe(
      true,
    );
  });

  test("worker entrypoint serves tool.execute and viewer.render and reports errors", async () => {
    const worker = new Worker(
      new URL(
        "../plugins/official/mixu-narrative/src/index.ts",
        import.meta.url,
      ),
    );
    try {
      const toolResponse = await sendWorkerRequest(worker, {
        id: "mixu-tool-ok",
        method: "tool.execute",
        params: {
          toolName: MIXU_NARRATIVE_TOOL_NAME,
          args: {
            graph: createFixtureGraph(),
            horizon: 9,
            kind: "entity",
            limit: 100,
          },
        },
      });
      expect(toolResponse.id).toBe("mixu-tool-ok");
      expect(toolResponse.error).toBeUndefined();
      const projection = toolResponse.result as NarrativeProjectionResult;
      expect(projection.kind).toBe("mixu-narrative-projection");
      expect(projection.items.every((item) => item.itemKind === "entity")).toBe(
        true,
      );
      expect(findEntity(projection, "e_lord")?.resolved_entity_id).toBe(
        "e_guest",
      );
      expect(itemIds(projection)).toContain("e_secret");

      const viewerResponse = await sendWorkerRequest(worker, {
        id: "mixu-viewer-ok",
        method: "viewer.render",
        params: {
          viewerId: "narrative-graph",
          filePath: "locked.narrative.json",
          extension: ".narrative.json",
          contentText: JSON.stringify({
            title: "Locked Stair",
            graph: createFixtureGraph(),
            horizon: 2,
            limit: 100,
          }),
        },
      });
      expect(viewerResponse.id).toBe("mixu-viewer-ok");
      expect(viewerResponse.error).toBeUndefined();
      const viewer = viewerResponse.result as NarrativeViewerRenderResult;
      expect(viewer.kind).toBe("markdown");
      expect(viewer.markdown).toContain("a\\_1");
      expect(viewer.markdown).not.toContain("a\\_2");
      expect(viewer.markdown).not.toContain("Secret Culprit");

      const errorResponse = await sendWorkerRequest(worker, {
        id: "mixu-error",
        method: "plugin.unknown",
        params: {},
      });
      expect(errorResponse.id).toBe("mixu-error");
      expect(errorResponse.error?.code).toBe("PLUGIN_EXEC_ERROR");
      expect(errorResponse.error?.message).toContain("Unsupported");
    } finally {
      await worker.terminate();
    }
  });

  test("canvas.project returns a deterministic valid .kvcanvas v2 projection", () => {
    const document = {
      title: "Locked Stair <script>alert(1)</script>",
      graph: createFixtureGraph(),
      horizon: 8,
      limit: 100,
      query: "",
    };
    const params = {
      viewerId: "narrative-graph",
      source: {
        path: "/home/alice/private/locked.narrative.json",
        relativePath: "locked.narrative.json",
        extension: ".narrative.json",
        mimeType: "application/json",
        contentText: JSON.stringify(document),
      },
      params: {},
    };
    const first = projectMixuNarrativeCanvas(params);
    const second = handleMixuNarrativeCanvasProjectionRpc(params);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    assertValidCanvasProjection(first);

    const doc = first.document;
    expect(doc.id).toBe("mixu-narrative-canvas");
    expect(doc.title).toContain("Locked Stair");
    expect(doc.title).not.toContain("<script>");
    const nodeTypes = new Set(doc.nodes.map((node) => node.type));
    expect(nodeTypes.has("mixu.scope")).toBe(true);
    expect(nodeTypes.has("mixu.entity")).toBe(true);
    expect(nodeTypes.has("mixu.assertion")).toBe(true);
    expect(nodeTypes.has("mixu.event")).toBe(true);
    expect(nodeTypes.has("mixu.overlay")).toBe(true);
    expect(nodeTypes.has("mixu.scope")).toBe(true);
    expect(nodeTypes.has("evidence")).toBe(true);
    expect(nodeTypes.has("group")).toBe(true);
    expect(nodeTypes.has("control")).toBe(true);
    const controlNode = doc.nodes.find((node) => node.type === "control");
    const actor = controlNode?.extensions?.["kveria.actor"] as {
      readonly controls?: readonly {
        readonly action: { readonly type: string; readonly target?: string };
      }[];
    };
    expect(actor.controls?.some((c) => c.action.type === "group.toggle")).toBe(
      true,
    );
    expect(actor.controls?.some((c) => c.action.type === "camera.focus")).toBe(
      true,
    );
    expect(actor.controls?.some((c) => c.action.type === "node.toggle")).toBe(
      true,
    );
    expect(
      doc.edges.some((edge) => edge.dataType === "mixu.assertion-subject"),
    ).toBe(true);
    expect(
      doc.edges.some((edge) => edge.dataType === "mixu.assertion-object"),
    ).toBe(true);
    expect(
      doc.edges.some((edge) => edge.dataType === "mixu.assertion-evidence"),
    ).toBe(true);
    expect(
      doc.edges.some((edge) => edge.dataType === "mixu.event-participant"),
    ).toBe(true);
    expect(
      doc.edges.some((edge) => edge.dataType === "mixu.identity-link"),
    ).toBe(true);
    expect(
      doc.edges.some((edge) => edge.dataType === "mixu.overlay-target"),
    ).toBe(true);

    const json = JSON.stringify(first);
    expect(json).not.toContain("/home/alice");
    expect(json).not.toContain("private");
    expect(json).not.toContain("<script>");

    const fromBase64 = handleMixuNarrativeRpc(
      MIXU_NARRATIVE_CANVAS_PROJECTION_METHOD,
      {
        viewerId: "narrative-graph",
        source: {
          path: "C:\\Users\\alice\\private\\locked.mixu.json",
          extension: ".mixu.json",
          contentBase64: Buffer.from(JSON.stringify(document), "utf8").toString(
            "base64",
          ),
        },
        params: {},
      },
    ) as NarrativeCanvasProjectionResult;
    assertValidCanvasProjection(fromBase64);
    const base64Json = JSON.stringify(fromBase64);
    expect(base64Json).not.toContain("Users");
    expect(base64Json).not.toContain("alice");
    expect(
      JSON.stringify(fromBase64.document.nodes.map((n) => n.data)),
    ).not.toContain("<script>");
  });

  test("canvas.project applies bounded params overrides and accepts a bare graph", () => {
    const graph = createFixtureGraph();
    const wrapper = {
      title: "Locked Stair",
      graph,
      horizon: 1,
      limit: 5,
      query: "Maid",
    };
    const overridden = projectMixuNarrativeCanvas({
      viewerId: "narrative-graph",
      source: {
        path: "locked.narrative.json",
        extension: ".narrative.json",
        contentText: JSON.stringify(wrapper),
      },
      params: {
        horizon: 8,
        limit: 100,
        query: "",
        kind: "all",
        charOffset: 250,
        scopeId: "scope:main",
      },
    });
    assertValidCanvasProjection(overridden);
    const overrideJson = JSON.stringify(overridden);
    expect(overrideJson).toContain("a_1");
    expect(overrideJson).toContain("RETRACTED");
    expect(overrideJson).not.toContain("Embedded Diary");

    const bare = projectMixuNarrativeCanvas({
      viewerId: "narrative-graph",
      source: {
        path: "bare.narrative.json",
        extension: ".narrative.json",
        contentText: JSON.stringify(createFixtureGraph()),
      },
      params: { horizon: 2, limit: 100 },
    });
    assertValidCanvasProjection(bare);
    expect(JSON.stringify(bare)).toContain("a_1");
    expect(JSON.stringify(bare)).not.toContain("Lord Harrington");

    const ignored = projectMixuNarrativeCanvas({
      viewerId: "narrative-graph",
      source: {
        path: "locked.narrative.json",
        extension: ".narrative.json",
        contentText: JSON.stringify({
          graph: createFixtureGraph(),
          horizon: 1,
          limit: 100,
        }),
      },
      params: { mode: "preview", extraFlag: true },
    });
    assertValidCanvasProjection(ignored);
    expect(ignored.warnings).toContain(
      "Ignored unsupported narrative canvas projection parameter(s).",
    );

    const scalar = projectMixuNarrativeCanvas({
      viewerId: "narrative-graph",
      source: {
        path: "locked.narrative.json",
        extension: ".narrative.json",
        contentText: JSON.stringify({
          graph: createFixtureGraph(),
          horizon: 1,
          limit: 100,
        }),
      },
      params: { query: "kitchen", kind: "assertion", limit: 5 },
    });
    assertValidCanvasProjection(scalar);

    for (const badParams of [
      { horizon: -1 },
      { horizon: 1.5 },
      { charOffset: -2 },
      { scopeId: "" },
      { scopeId: 4 },
      { query: "q".repeat(NARRATIVE_MAX_QUERY_CHARS + 1) },
      { kind: "bogus<script>alert(1)</script>" },
      { limit: 0 },
      { limit: NARRATIVE_MAX_LIMIT + 1 },
    ]) {
      expect(() =>
        projectMixuNarrativeCanvas({
          viewerId: "narrative-graph",
          source: {
            path: "/home/alice/secret/locked.narrative.json",
            extension: ".narrative.json",
            contentText: JSON.stringify({
              graph: createFixtureGraph(),
              horizon: 1,
              limit: 100,
            }),
          },
          params: badParams,
        }),
      ).toThrow();
      try {
        projectMixuNarrativeCanvas({
          viewerId: "narrative-graph",
          source: {
            path: "/home/alice/secret/locked.narrative.json",
            extension: ".narrative.json",
            contentText: JSON.stringify({
              graph: createFixtureGraph(),
              horizon: 1,
              limit: 100,
            }),
          },
          params: badParams,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        expect(message).not.toContain("/home/alice");
        expect(message).not.toContain("<script>");
      }
    }
  });

  test("canvas.project omits hidden records, aliases, evidence, qualifiers, notes, and unsafe markup", () => {
    const graph = {
      ...createFixtureGraph(),
      entities: (
        createFixtureGraph().entities as readonly Record<string, unknown>[]
      ).map((entity) =>
        entity.entity_id === "e_maid"
          ? { ...entity, notes: "SECRET CANVAS NOTES NEVER PROJECTED" }
          : entity,
      ),
    };
    const result = projectMixuNarrativeCanvas({
      viewerId: "narrative-graph",
      source: {
        path: "/home/alice/private/locked.narrative.json",
        extension: ".narrative.json",
        contentText: JSON.stringify({
          title: "Locked <script>alert(1)</script> javascript:alert(2)",
          graph,
          horizon: 4,
          limit: 100,
          query: "",
        }),
      },
      params: {},
    });
    assertValidCanvasProjection(result);
    const json = JSON.stringify(result);
    for (const forbidden of [
      "SECRET CANVAS NOTES NEVER PROJECTED",
      "a_future",
      "a_inferred",
      "a_hidden_anchor",
      "a_hidden_subject",
      "a_target_hidden",
      "e_secret",
      "Secret Culprit",
      "Lord Harrington",
      "Diary Writer",
      "Canonical Name",
      "Hidden Anchor Name",
      "n_guest_hidden_anchor",
      "ev_hidden_anchor",
      "ev_hidden_context",
      "secret excerpt should never show",
      "Embedded Diary",
      "Kelvin's Theory",
      "Orphan Scope",
      "scope:inner/diary",
      "scope:theory/kelvin",
      "scope:orphan",
      "event_hidden_evidence",
      "link_guest_lord",
      "tr_maid_retracted",
      "Maid withdrew",
      "a_2",
      "e_lord",
      "/home/alice",
      "private/locked",
      "<script>",
      "javascript:",
    ]) {
      expect(json, forbidden).not.toContain(forbidden);
    }
    expect(json).not.toContain('"__proto__"');
    expect(json).not.toContain('"constructor"');
    expect(json).not.toContain('"prototype"');
    expect(json).not.toContain('"notes"');
    expect(json).toContain("ov_maid_note");
    expect(json).toContain("remember alibi");
    expect(json).toContain("a_1");

    const hiddenScopeFilter = projectMixuNarrativeCanvas({
      viewerId: "narrative-graph",
      source: {
        path: "locked.narrative.json",
        extension: ".narrative.json",
        contentText: JSON.stringify({
          graph: createFixtureGraph(),
          horizon: 3,
          scopeId: "scope:inner/diary",
          limit: 100,
        }),
      },
      params: {},
    });
    assertValidCanvasProjection(hiddenScopeFilter);
    expect(hiddenScopeFilter.document.nodes).toEqual([]);
    expect(hiddenScopeFilter.document.edges).toEqual([]);
    expect(JSON.stringify(hiddenScopeFilter)).not.toContain(
      "scope:inner/diary",
    );
  });

  test("canvas.project reports safe errors without host paths or raw source", () => {
    const base = {
      viewerId: "narrative-graph",
      source: {
        path: "/home/alice/private/secret.narrative.json",
        extension: ".narrative.json",
      },
      params: {},
    };
    const cases: unknown[] = [
      null,
      { ...base, source: { ...base.source, contentText: "" } },
      { ...base, source: { ...base.source, contentText: "{not-json" } },
      { ...base, source: { ...base.source, contentText: "[]" } },
      {
        ...base,
        source: { ...base.source, contentText: JSON.stringify({ graph: {} }) },
      },
      {
        ...base,
        source: {
          ...base.source,
          contentText: JSON.stringify({ graph: "bad-json", horizon: 1 }),
        },
      },
      {
        ...base,
        source: {
          ...base.source,
          contentBase64: "not base64 !!!",
        },
      },
      {
        ...base,
        viewerId: "other-viewer",
        source: { ...base.source, contentText: "{}" },
      },
      { ...base, params: "bad" },
      {
        ...base,
        source: {
          ...base.source,
          contentText: "x".repeat(2_000_001),
        },
      },
    ];
    for (const request of cases) {
      let message = "";
      try {
        projectMixuNarrativeCanvas(request);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message.length).toBeGreaterThan(0);
      expect(message).not.toContain("/home/alice");
      expect(message).not.toContain("secret.narrative.json");
      expect(message).not.toContain("{not-json");
      expect(message).not.toContain("{");
      expect(message).not.toContain("<");
    }
  });

  test("canvas.project enforces node and edge caps with deterministic warnings", () => {
    const document = {
      title: "Large Graph",
      graph: buildLargeCanvasGraph(100),
      horizon: 1,
      limit: 100,
      query: "",
    };
    const request = {
      viewerId: "narrative-graph",
      source: {
        path: "large.narrative.json",
        extension: ".narrative.json",
        contentText: JSON.stringify(document),
      },
      params: {},
    };
    const first = projectMixuNarrativeCanvas(request);
    const second = projectMixuNarrativeCanvas(request);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    assertValidCanvasProjection(first);
    expect(first.document.nodes.length).toBeLessThanOrEqual(
      NARRATIVE_CANVAS_MAX_NODES,
    );
    expect(first.document.edges.length).toBeLessThanOrEqual(
      NARRATIVE_CANVAS_MAX_EDGES,
    );
    expect(
      first.warnings.some((warning) =>
        warning.includes(
          `Truncated narrative canvas to ${NARRATIVE_CANVAS_MAX_NODES} nodes.`,
        ),
      ),
    ).toBe(true);
    expect(
      first.warnings.some((warning) =>
        warning.includes(
          `Truncated narrative canvas to ${NARRATIVE_CANVAS_MAX_EDGES} edges.`,
        ),
      ),
    ).toBe(true);
    const json = JSON.stringify(first);
    expect(json).not.toContain("SECRET CANVAS NOTES NEVER PROJECTED");
    expect(JSON.stringify(first.warnings).length).toBeLessThanOrEqual(64 * 512);
  });

  test("worker canvas.project RPC serves deterministic projection and safe errors", async () => {
    const worker = new Worker(
      new URL(
        "../plugins/official/mixu-narrative/src/index.ts",
        import.meta.url,
      ),
    );
    try {
      const request = {
        viewerId: "narrative-graph",
        source: {
          path: "/home/alice/private/locked.narrative.json",
          extension: ".narrative.json",
          contentText: JSON.stringify({
            title: "Locked Stair",
            graph: createFixtureGraph(),
            horizon: 8,
            limit: 100,
          }),
        },
        params: {},
      };
      const response = await sendWorkerRequest(worker, {
        id: "mixu-canvas-ok",
        method: "canvas.project",
        params: request,
      });
      expect(response.id).toBe("mixu-canvas-ok");
      expect(response.error).toBeUndefined();
      const result = response.result as NarrativeCanvasProjectionResult;
      assertValidCanvasProjection(result);
      expect(JSON.stringify(result)).not.toContain("/home/alice");
      const direct = projectMixuNarrativeCanvas(request);
      expect(JSON.stringify(result)).toBe(JSON.stringify(direct));

      const errorResponse = await sendWorkerRequest(worker, {
        id: "mixu-canvas-error",
        method: "canvas.project",
        params: {
          viewerId: "narrative-graph",
          source: {
            path: "/home/alice/private/broken.narrative.json",
            extension: ".narrative.json",
            contentText: "{broken",
          },
          params: {},
        },
      });
      expect(errorResponse.id).toBe("mixu-canvas-error");
      expect(errorResponse.error?.code).toBe("PLUGIN_EXEC_ERROR");
      expect(errorResponse.error?.message).not.toContain("/home/alice");
    } finally {
      await worker.terminate();
    }
  });
});
