import { describe, expect, it } from "vitest";
import { assembleBundle } from "./assemble.js";
import { DEFAULT_ROUTER_CONFIG, type ScoredCandidate } from "./types.js";
import { makeCandidate } from "./testHelpers.js";
import { MissionCapabilityBinding } from "@waypoint/shared";

function scored(overrides: Partial<ScoredCandidate> = {}): ScoredCandidate {
  const base = makeCandidate(overrides);
  return {
    ...base,
    versionAgnostic: overrides.versionAgnostic ?? false,
    rerankScore: overrides.rerankScore ?? 0.8,
    calibratedScore: overrides.calibratedScore ?? 0.8,
    exploration: overrides.exploration ?? false,
  };
}

describe("assembleBundle", () => {
  it("propagates only a supplied validated capability binding and leaves legacy members unchanged", () => {
    const capability_binding = MissionCapabilityBinding.parse({
      resource_refs: [{ id: "workflow-v1", kind: "workflow", version: "1", provider: "Source owner", purpose: "Execute the reviewed source workflow", access: "waypoint_native", required: true, source_locator: "repo:workflow/v1", required_permissions: ["workflow.execute"] }],
      execution_proposal: { format: "execution_proposal/v1", capability_ref: "workflow-v1", workflow_id: "workflow-v1", workflow_version: "1", hook: "preflight", evidence_contract: { id: "evidence-v1", version: "1" }, input_contract: { id: "input-v1", version: "1" }, required_permissions: ["workflow.execute"] },
    });
    const { members } = assembleBundle([
      scored({ slug: "bound", role: "method", capability_binding }),
      scored({ slug: "legacy", role: "stack" }),
    ], 6000, DEFAULT_ROUTER_CONFIG);
    expect(members.find(member => member.slug === "bound")?.capability_binding).toEqual(capability_binding);
    expect(members.find(member => member.slug === "legacy")).not.toHaveProperty("capability_binding");
  });

  it("uses exploration as selection priority without rewriting reported confidence", () => {
    const chosen = scored({ slug: "explore", exploration: true, calibratedScore: 0.7 });
    const { members } = assembleBundle([
      scored({ slug: "leader", calibratedScore: 0.95 }), chosen,
    ], 6000, DEFAULT_ROUTER_CONFIG);
    expect(members[0]).toMatchObject({ slug: "explore", confidence: 0.7, exploration: true });
    expect(chosen.calibratedScore).toBe(0.7);
  });

  it("enforces at most one member per role, keeping the higher-confidence candidate", () => {
    const candidates = [
      scored({ slug: "method-a", waypoint_id: "wa", version_id: "va", role: "method", calibratedScore: 0.7, est_tokens: 500 }),
      scored({ slug: "method-b", waypoint_id: "wb", version_id: "vb", role: "method", calibratedScore: 0.95, est_tokens: 500 }),
    ];

    const { members } = assembleBundle(candidates, 6000, DEFAULT_ROUTER_CONFIG);

    const methodMembers = members.filter((m) => m.role === "method");
    expect(methodMembers).toHaveLength(1);
    expect(methodMembers[0].slug).toBe("method-b");
  });

  it("never exceeds the given budget", () => {
    const candidates = [
      scored({ slug: "method", waypoint_id: "w1", version_id: "v1", role: "method", calibratedScore: 0.9, est_tokens: 2500 }),
      scored({ slug: "stack", waypoint_id: "w2", version_id: "v2", role: "stack", calibratedScore: 0.9, est_tokens: 2500 }),
      scored({ slug: "pitfalls", waypoint_id: "w3", version_id: "v3", role: "pitfalls", calibratedScore: 0.9, est_tokens: 2500 }),
      scored({ slug: "style", waypoint_id: "w4", version_id: "v4", role: "style", calibratedScore: 0.9, est_tokens: 2500 }),
    ];

    const budget = 6000;
    const { members, budgetUsed } = assembleBundle(candidates, budget, DEFAULT_ROUTER_CONFIG);

    expect(budgetUsed).toBeLessThanOrEqual(budget);
    expect(members.reduce((sum, m) => sum + m.est_tokens, 0)).toBe(budgetUsed);
  });

  it("skips an oversized candidate rather than truncating it, and tries the next one for that role", () => {
    const hugeContent = "x".repeat(50_000);
    const huge = scored({
      slug: "huge-style",
      waypoint_id: "wh",
      version_id: "vh",
      role: "style",
      calibratedScore: 0.95, // ranks first by score
      est_tokens: 50_000, // far exceeds the budget
      content_text: hugeContent,
    });
    const small = scored({
      slug: "small-style",
      waypoint_id: "ws",
      version_id: "vs",
      role: "style",
      calibratedScore: 0.5, // would lose on score alone, but is the only one that fits
      est_tokens: 300,
      content_text: "small content",
    });

    const lengthBefore = huge.content_text.length;
    const { members } = assembleBundle([huge, small], 2000, DEFAULT_ROUTER_CONFIG);

    expect(huge.content_text.length).toBe(lengthBefore); // untouched -- never truncated
    expect(members.find((m) => m.slug === "huge-style")).toBeUndefined();
    expect(members.find((m) => m.slug === "small-style")).toBeDefined();
  });

  it("respects the max bundle size even when every role has a candidate that fits", () => {
    const candidates = [
      scored({ slug: "method", waypoint_id: "w1", version_id: "v1", role: "method", calibratedScore: 0.9, est_tokens: 500 }),
      scored({ slug: "stack", waypoint_id: "w2", version_id: "v2", role: "stack", calibratedScore: 0.9, est_tokens: 500 }),
      scored({ slug: "pitfalls", waypoint_id: "w3", version_id: "v3", role: "pitfalls", calibratedScore: 0.9, est_tokens: 500 }),
      scored({ slug: "style", waypoint_id: "w4", version_id: "v4", role: "style", calibratedScore: 0.9, est_tokens: 500 }),
    ];

    const { members } = assembleBundle(candidates, 12_000, DEFAULT_ROUTER_CONFIG);

    expect(members.length).toBeLessThanOrEqual(3);
    expect(members).toHaveLength(3);
    // ROLE_PRIORITY = [method, stack, pitfalls, style] -- style is the one dropped.
    expect(members.map((m) => m.role).sort()).toEqual(["method", "pitfalls", "stack"]);
  });

  it("never includes a zero- or negative-token candidate", () => {
    const bad = scored({ slug: "bad", waypoint_id: "wb", version_id: "vb", role: "method", est_tokens: 0 });
    const { members } = assembleBundle([bad], 6000, DEFAULT_ROUTER_CONFIG);
    expect(members).toHaveLength(0);
  });
});
