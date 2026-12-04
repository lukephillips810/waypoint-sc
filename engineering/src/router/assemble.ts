import { ROLE_PRIORITY, type BundleMember, type WaypointRole } from "@waypoint/shared";
import type { RouterConfig, ScoredCandidate } from "./types.js";

export interface AssembleResult {
  members: BundleMember[];
  budgetUsed: number;
}

/**
 * Stage 5 — greedy slot assembly under the synthesized budget (PHASE2
 * §4[5]). Fills ROLE_PRIORITY in order, at most one candidate per role, by
 * exploration priority then descending routing score within that role. `maxBundleMembers`
 * (default 3) can leave the lowest-priority role (`style`) unfilled even
 * when a candidate exists for it — decision 1 in §2: "1-3 waypoints."
 *
 * CRITICAL: a candidate that doesn't fit whole is SKIPPED, never truncated
 * — "a half-package is worse than none" (§4[5]). The next candidate for
 * that same role gets a chance at the remaining budget instead.
 */
export function assembleBundle(
  scored: ScoredCandidate[],
  budget: number,
  config: RouterConfig,
): AssembleResult {
  const byRole = new Map<WaypointRole, ScoredCandidate[]>();
  for (const c of scored) {
    const list = byRole.get(c.role);
    if (list) list.push(c);
    else byRole.set(c.role, [c]);
  }
  for (const list of byRole.values()) {
    list.sort((a, b) => Number(Boolean(b.exploration)) - Number(Boolean(a.exploration))
      || b.calibratedScore - a.calibratedScore
      // Preference is considered only on an exact score tie, never for an unverified candidate.
      || Number(Boolean(b.verified && b.saved_tool_preference)) - Number(Boolean(a.verified && a.saved_tool_preference)));
  }

  const members: BundleMember[] = [];
  let budgetUsed = 0;

  for (const role of ROLE_PRIORITY) {
    if (members.length >= config.maxBundleMembers) break;

    const candidatesForRole = byRole.get(role) ?? [];
    for (const c of candidatesForRole) {
      if (c.est_tokens <= 0) continue; // defensive: never seat a malformed zero/negative-size row
      if (budgetUsed + c.est_tokens > budget) continue; // doesn't fit whole -- skip, never truncate

      members.push({
        slug: c.slug,
        waypoint_id: c.waypoint_id,
        version_id: c.version_id,
        ...(c.next_review_at ? { next_review_at: c.next_review_at } : {}),
        role: c.role,
        title: c.title,
        confidence: c.calibratedScore,
        est_tokens: c.est_tokens,
        verified: c.verified,
        exploration: c.exploration ?? false,
        ...(c.capability_binding ? { capability_binding: c.capability_binding } : {}),
      });
      budgetUsed += c.est_tokens;
      break; // one per role, satisfied — move to the next role
    }
  }

  return { members, budgetUsed };
}
