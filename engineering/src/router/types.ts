import type {
  AppliesTo,
  BundleMember,
  ContextAbstentionReason,
  ContextDecisionReasonCode,
  ContextDecisionState,
  ContextNeedLevel,
  ContextNeedSignalCode,
  ContextNeedSource,
  MissionCapabilityBinding,
  WaypointRole,
} from "@waypoint/shared";

/**
 * A candidate row as read from `waypoint_versions` (joined with its parent
 * `waypoints` row and its exact-version `bt_scores` row). The router package never
 * touches the database directly — `deps.recall` in index.ts hands these in
 * — so this shape is the contract between the router and whatever storage
 * layer implements recall.
 */
export interface CandidateRow {
  waypoint_id: string;
  version_id: string;
  slug: string;
  title: string;
  role: WaypointRole;
  applies_to: AppliesTo;
  /** Present when the recall layer already computed a vector; absent for FTS-only hits. */
  embedding?: number[];
  est_tokens: number;
  verified: boolean;
  /** Authenticated, explicitly enabled save preference backed by an audited exact-version tool link. Tie-break only; never a score. */
  saved_tool_preference?: boolean;
  /** Exact-version platform evaluation win rate, 0..1. Never a Bradley-Terry logit. */
  bt_win_rate?: number;
  /** 95% CI lower bound of the same exact-version win rate. Absent = no eval batch has run yet. */
  bt_ci_low?: number;
  /** Rolling live-outcome win rate (report_outcome telemetry), 0..1. */
  recent_outcome_rate?: number;
  /** Sample size backing `recent_outcome_rate` — required to shrink it sensibly. */
  recent_outcome_n?: number;
  /** ISO timestamp of the waypoint's last eval batch. Drives staleness decay for role 'stack'. */
  last_eval_at?: string;
  /** Explicit review deadline from the versioned Mission Pack. Invalid dates quarantine background use. */
  next_review_at?: string;
  /** Parsed from the immutable package only after schema validation. No execution authority. */
  capability_binding?: MissionCapabilityBinding;
  published_at: string;
  /** Full content used for reranking and (post-selection) for the fetch_waypoint payload. */
  content_text: string;
}

/** A candidate after stage 4 (calibrate) — everything assemble.ts needs to pick a bundle. */
export interface ScoredCandidate extends CandidateRow {
  /** Stage 1: true when the candidate declares no frameworks at all (a stack-agnostic waypoint). */
  versionAgnostic: boolean;
  /** Stage 3 raw rerank score, 0..1 (real or recall-order fallback). */
  rerankScore: number;
  /** Stage 4 routing score, 0..1. Legacy field name; not a measured P(helps). */
  calibratedScore: number;
  /** Stage 5/6: set when this candidate is riding along under the exploration quota. */
  exploration?: boolean;
}

/** Per-candidate score trail kept for `router_decisions` logging (PHASE2 §4[7]: "everything, always"). */
export interface StageScores {
  waypoint_id: string;
  version_id: string;
  recall_score?: number;
  rerank_score?: number;
  calibrated_score?: number;
  score_kind?: "routing_score";
  exploration?: boolean;
  version_agnostic?: boolean;
  saved_tool_preference?: boolean;
  excluded_stage?: "hard_filter" | "quarantine" | null;
}

/** The full record written to `router_decisions` for one router pass. */
export interface RouterDecision {
  task: string;
  frameworks: string[];
  versions: string;
  explicit: boolean;
  candidates: StageScores[];
  budget_synthesized: number;
  budget_used: number;
  bundle: BundleMember[];
  /** Compatibility name for the minimum member routing score. */
  confidence: number;
  score_kind?: "routing_score";
  threshold: number;
  abstained: boolean;
  exploration: boolean;
  decision: ContextDecisionState;
  decision_id: string;
  run_id: string;
  source: ContextNeedSource;
  context_need_level: ContextNeedLevel;
  reason_codes: ContextDecisionReasonCode[];
  signal_codes: ContextNeedSignalCode[];
  recommended_capabilities: string[];
  abstention_reason?: ContextAbstentionReason;
  harness_id?: string;
  node_key?: string;
  latency_ms: { recall: number; rerank: number; calibrate: number; assemble: number; total: number };
}

export interface RouterConfig {
  /** τ for user-initiated search (decision 6 in §2 table: start 0.6, tune on holdout). */
  thresholdExplicit: number;
  /** τ for background auto-injection — stricter than explicit per §7 ("no exploration, stricter τ"). */
  thresholdBackground: number;
  /** Share of eligible EXPLICIT traffic that may carry an unverified candidate (§2 decision 11: ~5%). */
  explorationRate: number;
  /** Hard timeout on the rerank call before falling back to recall order (§4[3]: 500ms). */
  rerankTimeoutMs: number;
  /** pgvector cosine top-K per role, before rerank (§4[2]). */
  recallVectorTopK: number;
  /** Postgres FTS top-K per role, before rerank (§4[2]). */
  recallFtsTopK: number;
  /** How many finalists (after recall) the rerank pass scores per role (§4[3]: "~10"). */
  rerankTopK: number;
  /** Hard cap on bundle size (§1 decision 1: "1-3 complementary waypoints"). */
  maxBundleMembers: number;
  /** Bayesian shrinkage strength (in pseudo-observations) pulling a thin outcome sample toward neutral. */
  bayesianPriorStrength: number;
  /** Half-life in days for the 'stack' staleness decay (§4[4]). */
  stackHalfLifeDays: number;
  /** Multiplicative penalty applied when a version-agnostic candidate meets a query that declared a stack (§4[1]/[4]: ~0.85). */
  versionAgnosticPenalty: number;
}

/**
 * NEEDS VALIDATION — every value below is a guess, not a measurement.
 * These priors require held-out evaluation before claims of effectiveness.
 * The 20-task holdout is the experiment that turns these into real numbers.
 */
export const DEFAULT_ROUTER_CONFIG: RouterConfig = {
  thresholdExplicit: 0.6,
  thresholdBackground: 0.68,
  explorationRate: 0.05,
  rerankTimeoutMs: 500,
  recallVectorTopK: 30,
  recallFtsTopK: 15,
  rerankTopK: 10,
  maxBundleMembers: 3,
  bayesianPriorStrength: 5,
  stackHalfLifeDays: 90,
  versionAgnosticPenalty: 0.85,
};
