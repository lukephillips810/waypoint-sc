import { describe, expect, it, vi } from "vitest";
import { localProviders, type Providers, type RerankCandidate, type RerankProvider, type RerankResult } from "@waypoint/providers";
import { route, type RecallOptions, type RouterDecision } from "./index.js";
import type { CandidateRow } from "./types.js";
import { makeCandidate, makeQuery } from "./testHelpers.js";

const DECISION_ID = "11111111-1111-4111-8111-111111111111";
const RUN_ID = "22222222-2222-4222-8222-222222222222";
const EXISTING_RUN_ID = "33333333-3333-4333-8333-333333333333";
const HARNESS_ID = "44444444-4444-4444-8444-444444444444";
const fixedId = (kind: "decision" | "run") => kind === "decision" ? DECISION_ID : RUN_ID;

/** Rerank stub that returns a fixed score for every candidate, regardless of content. */
function fixedScoreRerank(score: number): RerankProvider {
  return {
    name: "fixed-score-stub",
    async rerank(_query: string, candidates: RerankCandidate[]): Promise<RerankResult[]> {
      return candidates.map((c) => ({ id: c.id, score }));
    },
  };
}

/** Rerank stub that never resolves within the configured timeout. */
function hangingRerank(delayMs: number): RerankProvider {
  return {
    name: "hanging-stub",
    async rerank(_query: string, candidates: RerankCandidate[]): Promise<RerankResult[]> {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return candidates.map((c) => ({ id: c.id, score: 0.99 }));
    },
  };
}

function providersWith(rerank: RerankProvider): Providers {
  return { ...localProviders(), rerank };
}

function recallOf(candidates: CandidateRow[]) {
  return async (_query: unknown, _opts: RecallOptions): Promise<CandidateRow[]> => candidates;
}

describe("route", () => {
  it("skips an adaptive request without a sufficient observable context gap", async () => {
    const recall = vi.fn(recallOf([makeCandidate()]));
    const logDecision = vi.fn(async (_d: RouterDecision) => {});

    const response = await route(
      makeQuery({
        source: "adaptive",
        signals: [{ code: "agent_uncertainty", count: 1 }],
      }),
      {
        recall,
        providers: providersWith(fixedScoreRerank(0.99)),
        logDecision,
        idFactory: fixedId,
      },
    );

    expect(response).toMatchObject({
      decision: "skip",
      decision_id: DECISION_ID,
      run_id: RUN_ID,
      source: "adaptive",
      context_need_level: "low",
      abstained: false,
      bundle: [],
      abstention_reason: "adaptive_threshold_not_met",
    });
    expect(recall).not.toHaveBeenCalled();
    expect(logDecision).toHaveBeenCalledWith(expect.objectContaining({ decision: "skip" }));
  });

  it("returns a capability recommendation without pretending the server can invoke a plugin", async () => {
    const recall = vi.fn(recallOf([]));
    const response = await route(
      makeQuery({
        source: "adaptive",
        signals: [{ code: "missing_plugin", capability: "browser control", count: 1 }],
      }),
      {
        recall,
        providers: providersWith(fixedScoreRerank(0.99)),
        idFactory: fixedId,
      },
    );

    expect(response).toMatchObject({
      decision: "recommend_capability",
      recommended_capabilities: ["browser control"],
      abstained: false,
    });
    expect(response.guidance).toMatch(/cannot invoke or authorize/i);
    expect(recall).not.toHaveBeenCalled();
  });

  it("routes a deterministic workflow activation and preserves trace references", async () => {
    const response = await route(
      makeQuery({
        source: "deterministic",
        signals: [{ code: "workflow_activation", count: 1 }],
        run_id: EXISTING_RUN_ID,
        harness_id: HARNESS_ID,
        node_key: "before-write",
      }),
      {
        recall: recallOf([makeCandidate({ verified: true })]),
        providers: providersWith(fixedScoreRerank(0.95)),
        idFactory: fixedId,
      },
    );

    expect(response).toMatchObject({
      decision: "search",
      run_id: EXISTING_RUN_ID,
      harness_id: HARNESS_ID,
      node_key: "before-write",
      source: "deterministic",
      context_need_level: "high",
      reason_codes: ["deterministic_trigger", "candidate_threshold_met"],
    });
  });

  it("abstains when every candidate scores below threshold", async () => {
    const candidate = makeCandidate({ role: "method", verified: true });
    const logDecision = vi.fn(async (_d: RouterDecision) => {});

    const response = await route(makeQuery({ explicit: true }), {
      recall: recallOf([candidate]),
      providers: providersWith(fixedScoreRerank(0.1)), // well below both thresholds
      logDecision,
    });

    expect(response.abstained).toBe(true);
    expect(response.decision).toBe("abstain");
    expect(response.abstention_reason).toBe("no_trustworthy_context");
    expect(response.bundle).toEqual([]);
    expect(response.confidence).toBe(0);
    expect(response.guidance).toMatch(/own judgment/);
    expect(logDecision).toHaveBeenCalledTimes(1);
    expect(logDecision.mock.calls[0][0].abstained).toBe(true);
  });

  it("uses a stricter threshold in background mode than explicit mode for the same input", async () => {
    const candidate = makeCandidate({
      waypoint_id: "wp-1",
      version_id: "v-1",
      slug: "solid-method",
      role: "method",
      verified: true,
    });
    // rerank score 0.63 -> calibrated to exactly 0.63 (no bt/outcome/age priors,
    // no version-agnostic penalty since the query declares no stack).
    const deps = {
      recall: recallOf([candidate]),
      providers: providersWith(fixedScoreRerank(0.63)),
    };

    const explicitResult = await route(makeQuery({ explicit: true }), deps);
    const backgroundResult = await route(makeQuery({ explicit: false }), deps);

    expect(explicitResult.abstained).toBe(false);
    expect(explicitResult.confidence).toBeGreaterThanOrEqual(0.6);
    expect(explicitResult.confidence).toBeLessThan(0.68);

    expect(backgroundResult.abstained).toBe(true);
    expect(backgroundResult.confidence).toBe(0);
  });

  it("falls back to recall order gracefully when rerank times out, and still returns a response", async () => {
    const candidate = makeCandidate({ role: "method", verified: true });
    const logDecision = vi.fn(async (_d: RouterDecision) => {});

    const response = await route(makeQuery({ explicit: true }), {
      recall: recallOf([candidate]),
      providers: providersWith(hangingRerank(200)), // resolves well after the timeout below
      config: { rerankTimeoutMs: 20 },
      logDecision,
    });

    // Must not throw, and must return a well-formed response either way.
    expect(typeof response.abstained).toBe("boolean");
    expect(Array.isArray(response.bundle)).toBe(true);

    // The fallback score for the first (only) recall-order candidate is 0.8.
    const logged = logDecision.mock.calls[0][0];
    expect(logged.candidates[0].rerank_score ?? -1).toBeCloseTo(0.8, 5);
  });

  it("never fires exploration in background mode, even with random() pinned at 0 across many runs", async () => {
    const verifiedMethod = makeCandidate({
      waypoint_id: "wp-verified",
      version_id: "v-verified",
      slug: "verified-method",
      role: "method",
      verified: true,
    });
    const unverifiedStack = makeCandidate({
      waypoint_id: "wp-unverified",
      version_id: "v-unverified",
      slug: "unverified-stack",
      role: "stack",
      verified: false,
    });

    const deps = {
      recall: recallOf([verifiedMethod, unverifiedStack]),
      // High fixed score so the verified candidate clears even the stricter
      // background threshold -- giving exploration a real, non-vacuous
      // chance to leak in if the gating were broken.
      providers: providersWith(fixedScoreRerank(0.95)),
      random: () => 0, // always < any positive explorationRate
    };

    for (let i = 0; i < 200; i++) {
      const response = await route(makeQuery({ explicit: false }), deps);
      expect(response.bundle.some((m) => m.exploration)).toBe(false);
      expect(response.bundle.some((m) => m.slug === "unverified-stack")).toBe(false);
    }
  });

  it("can prioritize exploration in explicit mode without changing its score", async () => {
    const unverifiedStack = makeCandidate({
      waypoint_id: "wp-unverified",
      version_id: "v-unverified",
      slug: "unverified-stack",
      role: "stack",
      verified: false,
      est_tokens: 300,
    });

    const response = await route(makeQuery({ explicit: true }), {
      recall: recallOf([unverifiedStack]),
      providers: providersWith(fixedScoreRerank(0.75)),
      random: () => 0, // < explorationRate, and picks index 0 of the unverified pool
    });

    expect(response.bundle.find((m) => m.slug === "unverified-stack")?.exploration).toBe(true);
    expect(response.confidence).toBe(0.75);
    expect(response.score_kind).toBe("routing_score");
  });

  it("does not boost below-threshold exploration into a successful route", async () => {
    const logDecision = vi.fn(async (_d: RouterDecision) => {});
    const response = await route(makeQuery({ explicit: true }), {
      recall: recallOf([makeCandidate({ verified: false })]),
      providers: providersWith(fixedScoreRerank(0.5)),
      random: () => 0,
      logDecision,
    });
    expect(response).toMatchObject({ abstained: true, bundle: [], score_kind: "routing_score" });
    expect(logDecision.mock.calls[0][0].candidates[0]).toMatchObject({
      calibrated_score: 0.5, exploration: true, score_kind: "routing_score",
    });
  });

  it("labels identity and caller-mapped outputs as routing scores, not measured probabilities", async () => {
    for (const calibrationMapper of [undefined, (score: number) => score]) {
      const response = await route(makeQuery({ explicit: true }), {
        recall: recallOf([makeCandidate()]),
        providers: providersWith(fixedScoreRerank(0.8)),
        calibrationMapper,
        random: () => 1,
      });
      expect(response).toMatchObject({ confidence: 0.8, score_kind: "routing_score" });
      expect(response.guidance).toContain("not measured probabilities");
    }
  });

  it("always calls logDecision, including on abstention", async () => {
    const candidate = makeCandidate({ role: "method", verified: true });
    const logDecision = vi.fn(async (_d: RouterDecision) => {});

    await route(makeQuery({ explicit: true }), {
      recall: recallOf([candidate]),
      providers: providersWith(fixedScoreRerank(0.05)),
      logDecision,
    });

    expect(logDecision).toHaveBeenCalledTimes(1);
    const decision = logDecision.mock.calls[0][0];
    expect(decision.abstained).toBe(true);
    expect(decision.candidates).toHaveLength(1);
    expect(decision.budget_synthesized).toBeGreaterThan(0);
  });

  it("also calls logDecision on a successful (non-abstained) pass", async () => {
    const candidate = makeCandidate({ role: "method", verified: true });
    const logDecision = vi.fn(async (_d: RouterDecision) => {});

    const response = await route(makeQuery({ explicit: true }), {
      recall: recallOf([candidate]),
      providers: providersWith(fixedScoreRerank(0.95)),
      logDecision,
    });

    expect(response.abstained).toBe(false);
    expect(logDecision).toHaveBeenCalledTimes(1);
    expect(logDecision.mock.calls[0][0].abstained).toBe(false);
    expect(logDecision.mock.calls[0][0].bundle.length).toBeGreaterThan(0);
  });
});
