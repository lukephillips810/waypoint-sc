import type { RouterQuery } from "@waypoint/shared";
import type { CandidateRow, ScoredCandidate } from "./types.js";
import { satisfiesRange, satisfiesRangeStrict } from "@waypoint/shared";

/** hardFilter's output shape before rerank/calibrate have run. */
export type FilteredCandidate = CandidateRow & Pick<ScoredCandidate, "versionAgnostic">;

/**
 * Stage 1 — deterministic hard filter (PHASE2 §4[1]).
 *
 * Excludes a candidate only when it BOTH (a) declares support for a
 * framework the query also declares, AND (b) its version range excludes the
 * query's declared version for that framework. A candidate that doesn't
 * mention the queried framework at all is left to recall/rerank to judge on
 * relevance — this stage's only job is the deterministic version gate, not
 * general topical filtering.
 *
 * `versionAgnostic` is a property of the CANDIDATE (it declares no
 * frameworks at all), independent of what the query asked for — the caller
 * (calibrate, via index.ts) is the one that decides whether that matters,
 * by also checking whether the query itself declared a stack.
 */
export function hardFilter(candidates: CandidateRow[], query: RouterQuery): FilteredCandidate[] {
  const declaredFrameworks = query.frameworks.map((f) => f.toLowerCase().trim());
  const declaredVersion = query.versions.trim();

  const out: FilteredCandidate[] = [];
  for (const c of candidates) {
    const versionAgnostic = c.applies_to.frameworks.length === 0;
    // Automatic use requires affirmative compatibility for a version-constrained resource.
    // Explicit discovery may still show candidates whose environment the user has not declared.
    const versionConstrained = c.applies_to.versions.trim() !== "";
    const knownFramework = c.applies_to.frameworks.some(f => declaredFrameworks.includes(f.toLowerCase().trim()));
    if (!query.explicit && versionConstrained && (!declaredVersion || !knownFramework)) continue;

    if (declaredFrameworks.length === 0) {
      // Query declared no stack at all — nothing to hard-filter against.
      out.push({ ...c, versionAgnostic });
      continue;
    }

    const candidateFrameworks = c.applies_to.frameworks.map((f) => f.toLowerCase().trim());
    const intersects = candidateFrameworks.some((f) => declaredFrameworks.includes(f));
    if (!intersects) {
      // Candidate targets a different (or no) framework than declared —
      // that's a relevance question for recall/rerank, not this gate.
      out.push({ ...c, versionAgnostic });
      continue;
    }

    if (declaredVersion !== "" && !(query.explicit ? satisfiesRange : satisfiesRangeStrict)(declaredVersion, c.applies_to.versions)) {
      continue; // excluded: this candidate explicitly does not support the declared version
    }

    out.push({ ...c, versionAgnostic });
  }
  return out;
}
