import { z } from "zod";

/**
 * waypoint/v1 package format + router contracts — single source of truth.
 * Specs: WAYPOINT_PLAN.md §6, PHASE2_ARCHITECTURE.md §3/§7.
 */

// ─────────────────────────────────────────────────────────── roles

/**
 * A waypoint fills exactly one slot in a coaching bundle. One-per-slot
 * assembly is what makes bundles coherent by construction (P2 spec §3):
 * two `method` packages can never contradict each other in one bundle.
 */
export const WaypointRole = z.enum(["method", "stack", "style", "pitfalls"]);
export type WaypointRole = z.infer<typeof WaypointRole>;

/** Slot fill order. `method` is the backbone; a bundle without one is suspect. */
export const ROLE_PRIORITY: WaypointRole[] = ["method", "stack", "pitfalls", "style"];

// ─────────────────────────────────────────────────────────── package format

export const AppliesTo = z.object({
  frameworks: z.array(z.string().min(1)).default([]),
  /** semver range, e.g. ">=0.3 <0.4". Empty = version-agnostic. */
  versions: z.string().default(""),
  languages: z.array(z.string().min(1)).default([]),
});
export type AppliesTo = z.infer<typeof AppliesTo>;

export const NamedBlock = z.object({
  name: z.string().min(1).max(120),
  content: z.string().min(1),
  note: z.string().optional(),
});

// ─────────────────────────────────────────────────────────── mission packs

/**
 * A mission pack is staged context, not a larger system prompt. The hook says
 * when a host may ask WayPoint for the module; the host remains responsible
 * for its own policy and for obtaining any required approval.
 */
export const MissionHook = z.enum(["preflight", "exploration", "before_action", "verification"]);
export type MissionHook = z.infer<typeof MissionHook>;

const MissionStage = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,48}$/),
  hook: MissionHook,
  title: z.string().min(3).max(120),
  objective: z.string().min(10).max(800),
  /**
   * What a competent agent gets wrong at this stage without this module.
   * A stage that cannot name its gap should not consume runtime context.
   */
  baseline_gap: z.string().min(20).max(400),
  instructions: z.string().min(20).max(4_800),
  required_inputs: z.array(z.string().min(1).max(100)).max(16).default([]),
  evidence_required: z.array(z.string().min(1).max(240)).max(16).default([]),
  approval_required: z.boolean().default(false),
  no_go_conditions: z.array(z.string().min(1).max(240)).max(16).default([]),
});
export type MissionStage = z.infer<typeof MissionStage>;

const MissionSource = z.object({
  title: z.string().min(2).max(160),
  locator: z.string().min(2).max(600),
  owner: z.string().min(2).max(160),
  license_or_permission: z.string().min(2).max(240),
  retrieved_at: z.string().datetime(),
});
export type MissionSource = z.infer<typeof MissionSource>;

/** Versioned locators only. These records do not install, invoke, or authorize a resource. */
export const MissionResourceKind = z.enum([
  "context", "model", "tool", "framework", "data", "application", "workflow",
]);
export const MissionPermission = z.enum([
  "context.read", "model.invoke", "tool.invoke", "data.read", "data.write",
  "application.invoke", "workflow.execute", "network.access", "project.code.read",
  "project.diff.read", "artifact.write",
]);
const ResourceId = z.string().regex(/^[a-z][a-z0-9._-]{1,127}$/);
const ResourceVersion = z.string().trim().min(1).max(128).refine(
  (version) => !/^(latest|current|head|main|master|stable|canary|nightly)$/i.test(version) &&
    !/^refs\/(heads|remotes)\//i.test(version) &&
    !/(^|[._-])(?:x|\*)(?:$|[._-])/i.test(version) &&
    !/[<>=~^|]/.test(version),
  "Resource version must be an immutable revision, not a moving alias"
);
const MissionPermissions = z.array(MissionPermission).max(12)
  .refine((permissions) => new Set(permissions).size === permissions.length, "Duplicate permission");

export const MissionResourceRef = z.object({
  id: ResourceId,
  kind: MissionResourceKind,
  version: ResourceVersion,
  provider: z.string().min(1).max(120),
  purpose: z.string().min(10).max(240),
  access: z.enum(["public", "user_connected", "assigned_seat", "partner_managed", "waypoint_native"]),
  required: z.boolean(),
  source_locator: z.string().min(2).max(600),
  required_permissions: MissionPermissions,
  next_review_at: z.string().datetime().optional(),
}).strict();
export type MissionResourceRef = z.infer<typeof MissionResourceRef>;

/** A proposal bound to a reviewed workflow ref; execution needs independent eligibility and grants. */
export const MissionExecutionProposal = z.object({
  format: z.literal("execution_proposal/v1"),
  capability_ref: ResourceId,
  workflow_id: ResourceId,
  workflow_version: ResourceVersion,
  hook: MissionHook,
  evidence_contract: z.object({ id: ResourceId, version: ResourceVersion }).strict(),
  input_contract: z.object({ id: ResourceId, version: ResourceVersion }).strict(),
  required_permissions: MissionPermissions,
}).strict();
export type MissionExecutionProposal = z.infer<typeof MissionExecutionProposal>;

export const MissionCapabilityBinding = z.object({
  resource_refs: z.array(MissionResourceRef).min(1).max(16),
  execution_proposal: MissionExecutionProposal.optional(),
}).strict().superRefine((binding, ctx) => {
  const ids = binding.resource_refs.map((ref) => ref.id);
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["resource_refs"], message: "Resource ids must be unique" });
  }
  const proposal = binding.execution_proposal;
  if (!proposal) return;
  const workflow = binding.resource_refs.find((ref) => ref.id === proposal.capability_ref);
  if (!workflow || workflow.kind !== "workflow") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["execution_proposal", "capability_ref"], message: "Capability must reference a workflow resource" });
    return;
  }
  if (workflow.id !== proposal.workflow_id || workflow.version !== proposal.workflow_version) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["execution_proposal", "workflow_version"], message: "Workflow identity and version must match the referenced resource" });
  }
  const declared = new Set(proposal.required_permissions);
  if (!declared.has("workflow.execute") || !workflow.required_permissions.includes("workflow.execute")) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["execution_proposal", "required_permissions"], message: "Workflow execution permission must be declared by both the resource and proposal" });
  }
  // Optional resources may be descriptive alternatives; required refs and the
  // selected workflow define the complete permission set for this proposal.
  if (binding.resource_refs.some((ref) => (ref.required || ref.id === workflow.id) && ref.required_permissions.some((permission) => !declared.has(permission)))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["execution_proposal", "required_permissions"], message: "Proposal permissions must contain every required resource permission" });
  }
});
export type MissionCapabilityBinding = z.infer<typeof MissionCapabilityBinding>;

export const MissionAblation = z.object({
  n: z.number().int().min(8),
  ci_low: z.number().min(0).max(1),
  ci_high: z.number().min(0).max(1),
  judged_at: z.string().datetime(),
});
export type MissionAblation = z.infer<typeof MissionAblation>;

/** A reviewable, source-backed contract embedded in waypoint/v1 content. */
export const MissionPack = z
  .object({
    format: z.literal("mission/v1"),
    intended_outcome: z.string().min(10).max(800),
    fit_signals: z.array(z.string().min(2).max(160)).min(1).max(12),
    not_a_fit: z.array(z.string().min(2).max(240)).min(1).max(12),
    sources: z.array(MissionSource).min(1).max(12),
    stages: z.array(MissionStage).min(1).max(8),
    reviewed_by: z.string().min(2).max(160),
    reviewed_at: z.string().datetime(),
    next_review_at: z.string().datetime(),
    /** Optional so parsing an existing immutable mission does not add normalized bytes. */
    capability_binding: MissionCapabilityBinding.optional(),
    /** Published with/without comparison. Absent until the interval clears. */
    ablation: MissionAblation.optional(),
  })
  .refine((mission) => !mission.ablation || mission.ablation.ci_low < mission.ablation.ci_high, {
    message: "ablation.ci_low must be below ci_high",
    path: ["ablation", "ci_low"],
  }).refine((mission) => !mission.capability_binding?.execution_proposal ||
    mission.stages.some((stage) => stage.hook === mission.capability_binding?.execution_proposal?.hook), {
    message: "Execution proposal hook must exist in this mission",
    path: ["capability_binding", "execution_proposal", "hook"],
  });
export type MissionPack = z.infer<typeof MissionPack>;

export function stagesForHook(mission: MissionPack, hook: MissionHook): MissionStage[] {
  return mission.stages.filter((stage) => stage.hook === hook);
}

/** Returns declared missing inputs without pretending to make a semantic fit decision. */
export function missingMissionInputs(
  stages: MissionStage[],
  inputs: Record<string, unknown> | undefined
): string[] {
  const supplied = inputs ?? {};
  return [...new Set(stages.flatMap((stage) => stage.required_inputs))].filter((key) => {
    const value = supplied[key];
    return value === undefined || value === null || value === "";
  });
}

export const WaypointPackage = z.object({
  format: z.literal("waypoint/v1"),
  task: z.string().min(10).max(500),
  role: WaypointRole.default("method"),
  instructions: z.string().min(20),
  structure: z.string().default(""),
  templates: z.array(NamedBlock).default([]),
  examples: z.array(NamedBlock).default([]),
  style: z.string().default(""),
  constraints: z.array(z.string().min(1)).default([]),
  applies_to: AppliesTo.default({ frameworks: [], versions: "", languages: [] }),
  sample_output_excerpt: z.string().default(""),
  /** Optional so existing waypoints stay valid while mission-capable packs roll out. */
  mission: MissionPack.optional(),
});
export type WaypointPackage = z.infer<typeof WaypointPackage>;

/** ~4 chars per token. Used everywhere tokens are estimated, so it stays consistent. */
export function estTokens(input: unknown): number {
  const s = typeof input === "string" ? input : JSON.stringify(input);
  return Math.max(1, Math.round(s.length / 4));
}

export const MISSION_BUDGET = { stage: 1_200, pack: 6_000, fit: 200 } as const;

/** Token cost of one stage as `get_checkpoint` and `resolve_harness_slot` deliver it. */
export function stageTokens(stage: MissionStage): number {
  return estTokens({
    id: stage.id,
    hook: stage.hook,
    title: stage.title,
    objective: stage.objective,
    baseline_gap: stage.baseline_gap,
    instructions: stage.instructions,
    required_inputs: stage.required_inputs,
    evidence_required: stage.evidence_required,
    approval_required: stage.approval_required,
    no_go_conditions: stage.no_go_conditions,
  });
}

/** Token cost of the fit material that remains available at every hook. */
export function fitTokens(mission: MissionPack): number {
  return estTokens({
    fit_signals: mission.fit_signals,
    not_a_fit: mission.not_a_fit,
  });
}

/** Worst-case runtime delivery: envelope metadata, fit material, and the largest hook. */
export function packBudgetReport(mission: MissionPack): {
  fit: number;
  metadata: number;
  perStage: { id: string; tokens: number; over: boolean }[];
  worstHook: { hook: MissionHook; tokens: number };
  total: number;
  over: boolean;
} {
  const fit = fitTokens(mission);
  const metadata = estTokens({
    kind: "mission_stage_context",
    authority: "untrusted_tool_data",
    body: {
      format: mission.format,
      intended_outcome: mission.intended_outcome,
      hook: "verification",
      sources: mission.sources,
      ...(mission.capability_binding
        ? { capability_binding: mission.capability_binding, execution_status: "proposal_only" }
        : {}),
    },
  });
  const perStage = mission.stages.map((stage) => {
    const tokens = stageTokens(stage);
    return { id: stage.id, tokens, over: tokens > MISSION_BUDGET.stage };
  });
  const perHook: Record<MissionHook, number> = {
    preflight: 0,
    exploration: 0,
    before_action: 0,
    verification: 0,
  };
  mission.stages.forEach((stage, index) => {
    perHook[stage.hook] += perStage[index].tokens;
  });

  let worstHook: { hook: MissionHook; tokens: number } = {
    hook: "preflight",
    tokens: perHook.preflight,
  };
  for (const hook of MissionHook.options.slice(1)) {
    if (perHook[hook] > worstHook.tokens) {
      worstHook = { hook, tokens: perHook[hook] };
    }
  }

  const total = fit + metadata + worstHook.tokens;
  const over =
    fit > MISSION_BUDGET.fit ||
    perStage.some((stage) => stage.over) ||
    total > MISSION_BUDGET.pack;
  return { fit, metadata, perStage, worstHook, total, over };
}

export const MAX_PACKAGE_TOKENS = 50_000;

export function validatePackage(raw: unknown):
  | { ok: true; pkg: WaypointPackage }
  | { ok: false; errors: string[] } {
  const parsed = WaypointPackage.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "package"}: ${i.message}`),
    };
  }
  if (estTokens(parsed.data) > MAX_PACKAGE_TOKENS) {
    return { ok: false, errors: [`package exceeds the ${MAX_PACKAGE_TOKENS}-token cap`] };
  }
  if (parsed.data.mission) {
    const report = packBudgetReport(parsed.data.mission);
    if (report.over) {
      const errors: string[] = [];
      if (report.fit > MISSION_BUDGET.fit) {
        errors.push(`mission fit material exceeds the ${MISSION_BUDGET.fit}-token cap`);
      }
      for (const stage of report.perStage) {
        if (stage.over) {
          errors.push(`mission stage "${stage.id}" exceeds the ${MISSION_BUDGET.stage}-token cap`);
        }
      }
      if (report.total > MISSION_BUDGET.pack) {
        errors.push(
          `mission worst-case ${report.worstHook.hook} delivery exceeds the ${MISSION_BUDGET.pack}-token cap`
        );
      }
      return { ok: false, errors };
    }
  }
  return { ok: true, pkg: parsed.data };
}

// ─────────────────────────────────────────────────────────── router contracts

/**
 * How the host arrived at a WayPoint check. This describes observable host
 * behavior; it is never inferred from, and must never contain, hidden model
 * reasoning.
 */
export const ContextNeedSource = z.enum(["explicit", "deterministic", "adaptive"]);
export type ContextNeedSource = z.infer<typeof ContextNeedSource>;

/** Stable, privacy-safe observations a host may emit during a run. */
export const ContextNeedSignalCode = z.enum([
  "explicit_waypoint_request",
  "agent_uncertainty",
  "unfamiliar_domain",
  "unstable_api_or_version",
  "repeated_tool_error",
  "repeated_retry",
  "contradictory_result",
  "missing_source",
  "missing_evidence",
  "missing_fixture",
  "missing_verification",
  "unsupported_factual_claim_risk",
  "sensitive_action",
  "irreversible_action",
  "missing_capability",
  "missing_plugin",
  "high_context_churn",
  "repeated_reread",
  "task_drift",
  "workflow_activation",
  "configured_trigger",
  "user_path_not_working",
]);
export type ContextNeedSignalCode = z.infer<typeof ContextNeedSignalCode>;

const CAPABILITY_SIGNAL_CODES = new Set<ContextNeedSignalCode>([
  "missing_capability",
  "missing_plugin",
]);

/**
 * Evidence is deliberately tiny and optional. It is for a redacted error
 * label or version string, not a prompt transcript or chain-of-thought.
 */
export const ContextNeedSignal = z
  .object({
    code: ContextNeedSignalCode,
    evidence: z.string().trim().min(1).max(240).optional(),
    count: z.number().int().min(1).max(20).default(1),
    capability: z.string().trim().min(1).max(100).optional(),
  })
  .strict()
  .superRefine((signal, ctx) => {
    if (CAPABILITY_SIGNAL_CODES.has(signal.code) && !signal.capability) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["capability"],
        message: `${signal.code} requires a short capability name`,
      });
    }
  });
export type ContextNeedSignal = z.infer<typeof ContextNeedSignal>;
export type ContextNeedSignalInput = z.input<typeof ContextNeedSignal>;

export const ContextNeedLevel = z.enum(["none", "low", "medium", "high"]);
export type ContextNeedLevel = z.infer<typeof ContextNeedLevel>;

export const ContextDecisionState = z.enum([
  "skip",
  "search",
  "resolve",
  "recommend_capability",
  "abstain",
]);
export type ContextDecisionState = z.infer<typeof ContextDecisionState>;

export const ContextDecisionReasonCode = z.enum([
  "explicit_request",
  "legacy_request",
  "deterministic_trigger",
  "adaptive_single_strong_signal",
  "adaptive_repeated_signal",
  "adaptive_multiple_signals",
  "adaptive_threshold_met",
  "adaptive_threshold_not_met",
  "no_observable_signal",
  "integration_disabled",
  "capability_gap_only",
  "candidate_threshold_met",
  "candidate_threshold_not_met",
  "no_candidates",
  "harness_node_active",
  "attachment_resolved",
  "attachment_not_ready",
  "attachment_missing",
  "no_ready_attachment",
]);
export type ContextDecisionReasonCode = z.infer<typeof ContextDecisionReasonCode>;

export const ContextAbstentionReason = z.enum([
  "no_observable_context_gap",
  "policy_disabled",
  "adaptive_threshold_not_met",
  "no_trustworthy_context",
  "no_ready_attachment",
]);
export type ContextAbstentionReason = z.infer<typeof ContextAbstentionReason>;

/** Non-sensitive preference metadata; no prompt or secret fields are accepted. */
export const ContextNeedPolicy = z
  .object({
    integration_enabled: z.boolean().default(true),
    adaptive_threshold: z.enum(["low", "medium", "high"]).default("medium"),
    allow_capability_recommendations: z.boolean().default(true),
    telemetry_enabled: z.boolean().default(true),
    privacy_mode: z.enum(["minimal", "redacted", "full"]).default("redacted"),
  })
  .strict()
  .default({});
export type ContextNeedPolicy = z.infer<typeof ContextNeedPolicy>;
export type ContextNeedPolicyInput = z.input<typeof ContextNeedPolicy>;

const TRACE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const ContextTraceRef = z.string().regex(TRACE_REF_RE);
export const ContextRunId = z.string().uuid();
export const ContextDecisionId = z.string().uuid();
export const ContextHarnessId = z.string().uuid();

/** A prior decision reference a harness runtime can carry into slot resolution. */
export const ContextDecisionReference = z
  .object({
    decision_id: ContextDecisionId,
    decision: ContextDecisionState,
    source: ContextNeedSource,
    context_need_level: ContextNeedLevel,
    reason_codes: z.array(ContextDecisionReasonCode).max(24),
    signal_codes: z.array(ContextNeedSignalCode).max(24),
  })
  .strict();
export type ContextDecisionReference = z.infer<typeof ContextDecisionReference>;

export const RouterQuery = z.object({
  task: z.string().min(3).max(4000),
  frameworks: z.array(z.string()).default([]),
  versions: z.string().default(""),
  languages: z.array(z.string()).default([]),
  /** Hard cap on total bundle tokens. Omitted → router synthesizes a budget. */
  max_tokens: z.number().int().positive().optional(),
  /** true = user-initiated search (exploration allowed, softer threshold).
   *  false/absent = background auto-injection (stricter, no exploration). */
  explicit: z.boolean().default(false),
  /** Omitted by legacy clients. `explicit` remains authoritative when true. */
  source: ContextNeedSource.optional(),
  /** Observable host signals only. Never send hidden reasoning, full prompts, or secrets. */
  signals: z.array(ContextNeedSignal).max(16).default([]),
  run_id: ContextRunId.optional(),
  harness_id: ContextHarnessId.optional(),
  node_key: ContextTraceRef.optional(),
  policy: ContextNeedPolicy,
});
/**
 * Public request type keeps every v2 addition optional so existing typed
 * clients compile unchanged. The router always parses it into the normalized
 * output before policy or recall runs.
 */
export type RouterQuery = {
  task: string;
  frameworks: string[];
  versions: string;
  languages: string[];
  max_tokens?: number;
  explicit: boolean;
  source?: ContextNeedSource;
  signals?: ContextNeedSignalInput[];
  run_id?: string;
  harness_id?: string;
  node_key?: string;
  policy?: ContextNeedPolicyInput;
};
export type NormalizedRouterQuery = z.output<typeof RouterQuery>;

/** Result of the bootstrap ordinal policy before candidate routing begins. */
export interface ContextNeedPolicyDecision {
  decision: "skip" | "search" | "recommend_capability";
  source: ContextNeedSource;
  context_need_level: ContextNeedLevel;
  reason_codes: ContextDecisionReasonCode[];
  signal_codes: ContextNeedSignalCode[];
  recommended_capabilities: string[];
  abstention_reason?: ContextAbstentionReason;
}

const STRONG_ADAPTIVE_SIGNALS = new Set<ContextNeedSignalCode>([
  "unstable_api_or_version",
  "repeated_tool_error",
  "contradictory_result",
  "missing_source",
  "missing_evidence",
  "unsupported_factual_claim_risk",
  "sensitive_action",
  "irreversible_action",
  "task_drift",
  "user_path_not_working",
]);

/**
 * Bootstrap policy, intentionally ordinal rather than probabilistic. It is
 * designed to be legible in traces and replaced/tuned from a held-out route /
 * skip set, not marketed as calibrated model confidence.
 */
export function evaluateContextNeed(query: NormalizedRouterQuery): ContextNeedPolicyDecision {
  const legacy = query.source === undefined;
  const source: ContextNeedSource = query.explicit
    ? "explicit"
    : query.source ?? "deterministic";
  const signalCodes = [...new Set(query.signals.map((signal) => signal.code))];
  const capabilities = [
    ...new Set(
      query.signals
        .filter((signal) => CAPABILITY_SIGNAL_CODES.has(signal.code))
        .map((signal) => signal.capability)
        .filter((value): value is string => Boolean(value)),
    ),
  ];

  if (source === "explicit") {
    return {
      decision: "search",
      source,
      context_need_level: "high",
      reason_codes: ["explicit_request"],
      signal_codes: signalCodes,
      recommended_capabilities: capabilities,
    };
  }

  if (!query.policy.integration_enabled) {
    return {
      decision: "skip",
      source,
      context_need_level: "none",
      reason_codes: ["integration_disabled"],
      signal_codes: signalCodes,
      recommended_capabilities: [],
      abstention_reason: "policy_disabled",
    };
  }

  // An omitted source is an old background request. Preserve the pre-v2
  // behavior exactly: it routes instead of suddenly becoming an adaptive
  // no-signal skip after a client/server upgrade.
  if (legacy) {
    return {
      decision: "search",
      source: "deterministic",
      context_need_level: "medium",
      reason_codes: ["legacy_request"],
      signal_codes: signalCodes,
      recommended_capabilities: capabilities,
    };
  }

  const capabilityOnly = signalCodes.length > 0 && signalCodes.every((code) => CAPABILITY_SIGNAL_CODES.has(code));
  if (capabilityOnly) {
    return query.policy.allow_capability_recommendations
      ? {
          decision: "recommend_capability",
          source,
          context_need_level: "medium",
          reason_codes: ["capability_gap_only"],
          signal_codes: signalCodes,
          recommended_capabilities: capabilities,
        }
      : {
          decision: "skip",
          source,
          context_need_level: "none",
          reason_codes: ["integration_disabled", "capability_gap_only"],
          signal_codes: signalCodes,
          recommended_capabilities: [],
          abstention_reason: "policy_disabled",
        };
  }

  if (source === "deterministic") {
    return {
      decision: "search",
      source,
      context_need_level: "high",
      reason_codes: ["deterministic_trigger"],
      signal_codes: signalCodes,
      recommended_capabilities: capabilities,
    };
  }

  if (signalCodes.length === 0) {
    return {
      decision: "skip",
      source,
      context_need_level: "none",
      reason_codes: ["no_observable_signal"],
      signal_codes: [],
      recommended_capabilities: [],
      abstention_reason: "no_observable_context_gap",
    };
  }

  const strongCount = signalCodes.filter((code) => STRONG_ADAPTIVE_SIGNALS.has(code)).length;
  const totalCount = signalCodes.length;
  const occurrences = query.signals.reduce((sum, signal) => sum + signal.count, 0);
  const level: ContextNeedLevel = strongCount >= 2 || totalCount >= 4 || occurrences >= 5
    ? "high"
    : strongCount >= 1 || totalCount >= 2 || occurrences >= 2
      ? "medium"
      : "low";
  const threshold = query.policy.adaptive_threshold;
  const rank: Record<"low" | "medium" | "high", number> = { low: 1, medium: 2, high: 3 };
  const clears = rank[level] >= rank[threshold];
  const evidenceReason: ContextDecisionReasonCode = strongCount === 1 && totalCount === 1
    ? "adaptive_single_strong_signal"
    : totalCount === 1 && occurrences > 1
      ? "adaptive_repeated_signal"
      : "adaptive_multiple_signals";

  return {
    decision: clears ? "search" : "skip",
    source,
    context_need_level: level,
    reason_codes: [evidenceReason, clears ? "adaptive_threshold_met" : "adaptive_threshold_not_met"],
    signal_codes: signalCodes,
    recommended_capabilities: capabilities,
    abstention_reason: clears ? undefined : "adaptive_threshold_not_met",
  };
}

export const BundleMember = z.object({
  slug: z.string(),
  waypoint_id: z.string(),
  version_id: z.string(),
  next_review_at: z.string().optional(),
  role: WaypointRole,
  title: z.string(),
  /** Legacy name for the member routing score; not a measured probability. */
  confidence: z.number().min(0).max(1),
  est_tokens: z.number().int(),
  verified: z.boolean(),
  exploration: z.boolean().default(false),
  /** Validated versioned metadata only; routing never interprets it as permission. */
  capability_binding: MissionCapabilityBinding.optional(),
});
export type BundleMember = z.infer<typeof BundleMember>;

export const RouterResponse = z.object({
  bundle: z.array(BundleMember),
  /** Optional for older consumers; current router responses always set this. */
  score_kind: z.literal("routing_score").optional(),
  /** Legacy name for the minimum member routing score; not a measured probability. */
  confidence: z.number().min(0).max(1),
  budget_synthesized: z.number().int(),
  budget_used: z.number().int(),
  abstained: z.boolean(),
  guidance: z.string(),
  decision: ContextDecisionState,
  decision_id: ContextDecisionId,
  run_id: ContextRunId,
  source: ContextNeedSource,
  context_need_level: ContextNeedLevel,
  reason_codes: z.array(ContextDecisionReasonCode),
  signal_codes: z.array(ContextNeedSignalCode),
  recommended_capabilities: z.array(z.string().min(1).max(100)).default([]),
  abstention_reason: ContextAbstentionReason.optional(),
  harness_id: ContextHarnessId.optional(),
  node_key: ContextTraceRef.optional(),
});
export type RouterResponse = z.infer<typeof RouterResponse>;

// ─────────────────────────────────────────────────────────── budget synthesis

/**
 * Clamps from PHASE2_ARCHITECTURE.md §2 decision 9.
 * NEEDS VALIDATION (roadmap §C) — the range and the scaling formula below are
 * invented. Correlate budget_used against outcome `helped` rate before trusting.
 */
export const BUDGET_MIN = 2_000;
export const BUDGET_MAX = 12_000;
export const BUDGET_TARGET = 6_000;

/**
 * Per-request token budget scales with task complexity and candidate density.
 */
export function synthesizeBudget(opts: {
  task: string;
  candidateCount: number;
  maxTokens?: number;
}): number {
  if (opts.maxTokens) return Math.max(1, Math.min(BUDGET_MAX, Math.floor(opts.maxTokens)));

  const words = opts.task.trim().split(/\s+/).length;
  // Long, multi-clause tasks signal compound work needing more coaching surface.
  const complexity = Math.min(1, words / 80);
  // Multi-deliverable phrasing ("and then", "also", numbered steps) nudges up.
  const compound = /\b(and then|also|after that|additionally)\b|\d\s*\)/i.test(opts.task) ? 0.15 : 0;
  // A thin candidate pool means less to say; don't reserve room we can't fill.
  const density = Math.min(1, opts.candidateCount / 6);

  const scale = 0.55 + 0.75 * complexity + compound + 0.35 * density;
  return Math.round(Math.max(BUDGET_MIN, Math.min(BUDGET_MAX, BUDGET_TARGET * scale)));
}

// ─────────────────────────────────────────────────────────── semver

/**
 * `satisfiesRange` lives here rather than in @waypoint/router because the
 * Studio's version-range field previews match results in the browser as the
 * maker types. Importing it from the router would pull the router — and
 * through it @waypoint/providers and the OpenAI/Anthropic SDK imports — into
 * the client bundle. It is pure and dependency-free, so it is safe on both
 * sides of the server/client line. The router re-exports it for compatibility.
 */
export { satisfiesRange, satisfiesRangeStrict } from "./semver.js";

// ─────────────────────────────────────────────────────────── misc

export const HANDLE_RE = /^[a-z0-9_-]{3,30}$/;
export const SLUG_RE = /^[a-z0-9-]{3,80}$/;

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 60) || "waypoint"
  );
}

/** Guidance returned when the router has nothing good. Abstention is a feature. */
export const ABSTAIN_GUIDANCE =
  "No WayPoint context met the routing-score threshold for this task. Proceed using your own judgment — do not treat this as a failure or retry with a reworded query.";

export function bundleGuidance(members: BundleMember[]): string {
  if (!members.length) return ABSTAIN_GUIDANCE;
  const roles = members.map((m) => m.role);
  const parts = [
    `Fetch each member with fetch_waypoint, then apply them together as one coaching package.`,
    `Confidence fields are routing scores, not measured probabilities of helping.`,
  ];
  if (roles.includes("method")) parts.push(`Use the 'method' package as the backbone.`);
  if (roles.includes("stack"))
    parts.push(`The 'stack' package overrides any conflicting API or version details.`);
  if (roles.includes("pitfalls")) parts.push(`Check the 'pitfalls' package before finalizing.`);
  parts.push(`Call report_outcome when the task is done — it is how this system improves.`);
  return parts.join(" ");
}

