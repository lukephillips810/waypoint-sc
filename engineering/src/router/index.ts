import {
  ABSTAIN_GUIDANCE,
  ROLE_PRIORITY,
  RouterQuery as RouterQuerySchema,
  RouterResponse as RouterResponseSchema,
  bundleGuidance,
  evaluateContextNeed,
  synthesizeBudget,
  type RouterQuery,
  type NormalizedRouterQuery,
  type RouterResponse,
  type WaypointRole,
} from "@waypoint/shared";
import type { Providers, RerankCandidate } from "@waypoint/providers";
import { calibrate } from "./calibrate.js";
import { hardFilter } from "./filter.js";
import { assembleBundle } from "./assemble.js";
import {
  DEFAULT_ROUTER_CONFIG,
  type CandidateRow,
  type RouterConfig,
  type RouterDecision,
  type ScoredCandidate,
  type StageScores,
} from "./types.js";

export type { CandidateRow, RouterConfig, RouterDecision, ScoredCandidate, StageScores } from "./types.js";
export { DEFAULT_ROUTER_CONFIG } from "./types.js";
export { hardFilter } from "./filter.js";
export { calibrate, fitIsotonic } from "./calibrate.js";
export { assembleBundle } from "./assemble.js";
export { satisfiesRange } from "@waypoint/shared";

export interface RecallOptions {
  vectorTopK: number;
  ftsTopK: number;
  eligibleRoles: WaypointRole[];
}

/**
 * Everything route() needs from the outside world, injected so the router
 * itself stays pure and unit-testable without a database or network.
 */
export interface RouterDeps {
  /** Hybrid recall (pgvector cosine ∪ Postgres FTS), owned by the storage layer (PHASE2 §4[2]). */
  recall(query: RouterQuery, opts: RecallOptions): Promise<CandidateRow[]>;
  providers: Providers;
  /** Optional stage-4 mapper. Defaults to identity. Neither presence nor fitting alone proves final-score calibration. */
  calibrationMapper?: (s: number) => number;
  config?: Partial<RouterConfig>;
  /** Called with the full decision record on EVERY pass, including abstentions (§4[7]: "everything, always"). */
  logDecision?(d: RouterDecision): Promise<void>;
  /** Injected RNG for exploration (§2 decision 11). Defaults to Math.random. */
  random?: () => number;
  /** Injected only for deterministic tests; production uses opaque random ids. */
  idFactory?: (kind: "decision" | "run") => string;
}

function now(): number {
  return Date.now();
}

function opaqueId(_kind: "decision" | "run"): string {
  const randomUuid = (globalThis.crypto as { randomUUID?: () => string } | undefined)?.randomUUID;
  if (randomUuid) return randomUuid.call(globalThis.crypto);
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (part) => {
    const random = Math.floor(Math.random() * 16);
    const value = part === "x" ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

function withTimeout<T>(p: Promise<T>, ms: number, controller: AbortController): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => { controller.abort(); reject(new Error(`rerank timed out after ${ms}ms`)); }, ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

/**
 * Orchestrates the 7-stage router pipeline (PHASE2_ARCHITECTURE.md §4):
 * hard filter -> recall (injected) -> rerank -> calibrate -> assemble ->
 * decide -> log.
 */
export async function route(rawQuery: RouterQuery, deps: RouterDeps): Promise<RouterResponse> {
  const t0 = now();
  const parsedQuery = RouterQuerySchema.parse(rawQuery);
  const need = evaluateContextNeed(parsedQuery);
  const isExplicit = need.source === "explicit";
  // `source: explicit` is the v2 spelling of the legacy `explicit: true`
  // behavior. Normalize once so quarantine, thresholds, and logs cannot drift.
  const query: NormalizedRouterQuery = { ...parsedQuery, explicit: isExplicit };
  const config: RouterConfig = { ...DEFAULT_ROUTER_CONFIG, ...deps.config };
  const random = deps.random ?? Math.random;
  const idFactory = deps.idFactory ?? opaqueId;
  const decisionId = idFactory("decision");
  const runId = query.run_id ?? idFactory("run");
  // Identity is an uncalibrated routing heuristic, not a probability of helping.
  const mapper = deps.calibrationMapper ?? ((s: number) => s);

  const latency = { recall: 0, rerank: 0, calibrate: 0, assemble: 0, total: 0 };

  // A true adaptive skip or a capability-only gap does not pay the recall /
  // rerank cost. Legacy calls never enter this branch: evaluateContextNeed
  // deliberately preserves their old background-search behavior.
  if (need.decision !== "search") {
    latency.total = now() - t0;
    const guidance = need.decision === "recommend_capability"
      ? `The observable gap is a host capability rather than a context package. Recommend ${need.recommended_capabilities.join(", ")} to the host; WayPoint cannot invoke or authorize another plugin itself.`
      : need.abstention_reason === "policy_disabled"
        ? "WayPoint retrieval is disabled by the supplied host policy. Continue under the host's normal behavior."
        : "No material context gap cleared the adaptive policy. Continue without injecting WayPoint context.";
    const decision: RouterDecision = {
      task: query.task,
      frameworks: query.frameworks,
      versions: query.versions,
      explicit: query.explicit,
      candidates: [],
      budget_synthesized: 0,
      budget_used: 0,
      bundle: [],
      confidence: 0,
      score_kind: "routing_score",
      threshold: 0,
      abstained: false,
      exploration: false,
      decision: need.decision,
      decision_id: decisionId,
      run_id: runId,
      source: need.source,
      context_need_level: need.context_need_level,
      reason_codes: need.reason_codes,
      signal_codes: need.signal_codes,
      recommended_capabilities: need.recommended_capabilities,
      abstention_reason: need.abstention_reason,
      harness_id: query.harness_id,
      node_key: query.node_key,
      latency_ms: latency,
    };
    await deps.logDecision?.(decision);
    return RouterResponseSchema.parse({
      bundle: [],
      confidence: 0,
      score_kind: "routing_score",
      budget_synthesized: 0,
      budget_used: 0,
      abstained: false,
      guidance,
      decision: need.decision,
      decision_id: decisionId,
      run_id: runId,
      source: need.source,
      context_need_level: need.context_need_level,
      reason_codes: need.reason_codes,
      signal_codes: need.signal_codes,
      recommended_capabilities: need.recommended_capabilities,
      abstention_reason: need.abstention_reason,
      harness_id: query.harness_id,
      node_key: query.node_key,
    });
  }

  // ── [2] RECALL (hybrid vector ∪ FTS, owned by the storage layer) ──
  const tRecall0 = now();
  const recalled = await deps.recall(query, {
    vectorTopK: config.recallVectorTopK,
    ftsTopK: config.recallFtsTopK,
    eligibleRoles: ROLE_PRIORITY,
  });
  latency.recall = now() - tRecall0;

  // ── [1] HARD FILTER ── applied to what recall returned; recall stays
  // free of applies_to business logic, which lives here deterministically.
  const filtered = hardFilter(recalled, query);

  // ── [3] RERANK, with a hard timeout and a graceful fallback ──
  const tRerank0 = now();
  const rerankInput: RerankCandidate[] = filtered.map((c) => ({ id: c.version_id, text: c.content_text }));

  const rerankScores = new Map<string, number>();
  const rerankController = new AbortController();
  try {
    const results = await withTimeout(deps.providers.rerank.rerank(query.task, rerankInput, { signal: rerankController.signal }), config.rerankTimeoutMs, rerankController);
    for (const r of results) if (Number.isFinite(r.score) && r.score >= 0 && r.score <= 1) rerankScores.set(r.id, r.score);
  } catch {
    // Explicit discovery retains its legacy fallback; automatic routing abstains.
  }
  latency.rerank = now() - tRerank0;

  // ── [4] CALIBRATE ──
  const tCal0 = now();
  const declaredStack = query.frameworks.length > 0;
  const scored: ScoredCandidate[] = filtered.map((c, i) => {
    const cached = rerankScores.get(c.version_id);
    // Fallback: recall order with a mild, position-decaying penalty, so a
    // rerank outage degrades gracefully instead of flattening every
    // candidate to the same score.
    const rerankScore = cached ?? Math.max(0, 0.8 - i * 0.02);

    // Staleness decay only applies to 'stack' waypoints (PHASE2 §4[4]) —
    // gate ageDays here so calibrate() itself doesn't need to know role.
    const ageDays =
      c.role === "stack" && c.last_eval_at
        ? Math.max(0, (Date.now() - new Date(c.last_eval_at).getTime()) / 86_400_000)
        : undefined;

    const calibratedScore = calibrate(
      {
        rerank: rerankScore,
        btWinRate: c.bt_win_rate,
        btCiLow: c.bt_ci_low,
        outcomeRate: c.recent_outcome_rate,
        outcomeN: c.recent_outcome_n,
        ageDays,
        versionAgnosticPenalty: declaredStack && c.versionAgnostic,
      },
      mapper,
      config,
    );

    return { ...c, rerankScore, calibratedScore, exploration: false };
  });
  latency.calibrate = now() - tCal0;

  // Quarantine (§2 decision 11): unverified waypoints never reach
  // background auto-injection, only explicit (labeled) search.
  const pool = query.explicit ? scored : scored.filter((c) => c.verified && rerankScores.has(c.version_id) && (!c.next_review_at || Date.parse(c.next_review_at) > Date.now()));

  // ── Exploration quota — explicit mode ONLY, never background ──
  // (belt-and-suspenders: gated both by `query.explicit` here AND by the
  // quarantine above already having emptied unverified candidates out of
  // `pool` in background mode).
  if (query.explicit && random() < config.explorationRate) {
    const unverified = pool.filter((c) => !c.verified);
    if (unverified.length > 0) {
      const idx = Math.floor(random() * unverified.length);
      const chosen = unverified[Math.min(idx, unverified.length - 1)];
      // Selection priority is independent of the score. Exploration must
      // still clear the ordinary threshold and budget/role constraints.
      chosen.exploration = true;
    }
  }

  // ── [5] ASSEMBLE ──
  const tAsm0 = now();
  const budgetSynthesized = synthesizeBudget({
    task: query.task,
    candidateCount: pool.length,
    maxTokens: query.max_tokens,
  });
  const { members, budgetUsed } = assembleBundle(pool, budgetSynthesized, config);
  latency.assemble = now() - tAsm0;

  // ── [6] DECIDE ──
  // Legacy confidence field = minimum member routing score, not a measured probability.
  const rawConfidence = members.length > 0 ? Math.min(...members.map((m) => m.confidence)) : 0;
  const threshold = query.explicit ? config.thresholdExplicit : config.thresholdBackground;
  const abstained = members.length === 0 || rawConfidence < threshold;

  const finalMembers = abstained ? [] : members;
  const finalConfidence = abstained ? 0 : rawConfidence;
  const finalBudgetUsed = abstained ? 0 : budgetUsed;
  const explorationInBundle = finalMembers.some((m) => m.exploration);
  const finalDecision = abstained ? "abstain" as const : "search" as const;
  const reasonCodes = [
    ...need.reason_codes,
    abstained
      ? members.length === 0
        ? "no_candidates" as const
        : "candidate_threshold_not_met" as const
      : "candidate_threshold_met" as const,
  ];
  const abstentionReason = abstained ? "no_trustworthy_context" as const : undefined;

  latency.total = now() - t0;

  // ── [7] LOG — always, including on abstain ──
  if (deps.logDecision) {
    // Log every recalled candidate, not just survivors, so a decision is
    // fully reconstructable (§4[7]) — including WHY something never made it.
    const scoredByVersionId = new Map(scored.map((c) => [c.version_id, c]));
    const poolIds = new Set(pool.map((c) => c.version_id));
    const candidateStageScores: StageScores[] = recalled.map((c) => {
      const s = scoredByVersionId.get(c.version_id);
      if (!s) {
        return { waypoint_id: c.waypoint_id, version_id: c.version_id, excluded_stage: "hard_filter" };
      }
      return {
        waypoint_id: c.waypoint_id,
        version_id: c.version_id,
        rerank_score: s.rerankScore,
        calibrated_score: s.calibratedScore,
        score_kind: "routing_score",
        exploration: s.exploration,
        version_agnostic: s.versionAgnostic,
        saved_tool_preference: Boolean(s.verified && s.saved_tool_preference),
        excluded_stage: poolIds.has(c.version_id) ? null : "quarantine",
      };
    });
    const decision: RouterDecision = {
      task: query.task,
      frameworks: query.frameworks,
      versions: query.versions,
      explicit: query.explicit,
      candidates: candidateStageScores,
      budget_synthesized: budgetSynthesized,
      budget_used: finalBudgetUsed,
      bundle: finalMembers,
      confidence: finalConfidence,
      score_kind: "routing_score",
      threshold,
      abstained,
      exploration: explorationInBundle,
      decision: finalDecision,
      decision_id: decisionId,
      run_id: runId,
      source: need.source,
      context_need_level: need.context_need_level,
      reason_codes: reasonCodes,
      signal_codes: need.signal_codes,
      recommended_capabilities: need.recommended_capabilities,
      abstention_reason: abstentionReason,
      harness_id: query.harness_id,
      node_key: query.node_key,
      latency_ms: latency,
    };
    await deps.logDecision(decision);
  }

  return RouterResponseSchema.parse({
    bundle: finalMembers,
    confidence: finalConfidence,
    score_kind: "routing_score",
    budget_synthesized: budgetSynthesized,
    budget_used: finalBudgetUsed,
    abstained,
    guidance: abstained ? ABSTAIN_GUIDANCE : bundleGuidance(finalMembers),
    decision: finalDecision,
    decision_id: decisionId,
    run_id: runId,
    source: need.source,
    context_need_level: need.context_need_level,
    reason_codes: reasonCodes,
    signal_codes: need.signal_codes,
    recommended_capabilities: need.recommended_capabilities,
    abstention_reason: abstentionReason,
    harness_id: query.harness_id,
    node_key: query.node_key,
  });
}
