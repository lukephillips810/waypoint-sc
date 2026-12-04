// Shared fixtures for the router test suite. Not itself a test file.
import { RouterQuery as RouterQuerySchema, type RouterQuery, type WaypointRole } from "@waypoint/shared";
import type { CandidateRow } from "./types.js";

export function makeCandidate(overrides: Partial<CandidateRow> = {}): CandidateRow {
  return {
    waypoint_id: "wp-default",
    version_id: "v-default",
    slug: "default-waypoint",
    title: "Default Waypoint",
    role: "method" as WaypointRole,
    applies_to: { frameworks: [], versions: "", languages: [] },
    est_tokens: 500,
    verified: true,
    published_at: "2026-01-01T00:00:00.000Z",
    content_text: "Default waypoint content used for reranking.",
    ...overrides,
  };
}

export function makeQuery(overrides: Partial<RouterQuery> = {}): RouterQuery {
  return RouterQuerySchema.parse({ task: "do the thing carefully and completely", ...overrides });
}
