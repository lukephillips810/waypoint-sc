import { DEFAULT_ROUTER_CONFIG, type RouterConfig } from "./types.js";

function clamp01(x: number): number {
  return Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
}

function isRate(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value >= 0 && value <= 1;
}

// ─────────────────────────────────────────────────── isotonic / Platt fit

/**
 * Pool-Adjacent-Violators over y-values that are already sorted by x.
 * Classic stack-merge formulation: push each point, and while the last two
 * pooled blocks violate monotonicity (left mean > right mean), merge them
 * into one weighted-average block. O(n) amortized. Ties in x are not given
 * special weighting beyond "one point, one vote" — acceptable here since
 * calibration points come from many distinct rerank scores in practice.
 */
function pava(ys: number[]): number[] {
  const values: number[] = [];
  const weights: number[] = [];
  const counts: number[] = [];
  for (const y of ys) {
    values.push(y);
    weights.push(1);
    counts.push(1);
    while (values.length > 1 && values[values.length - 2] > values[values.length - 1]) {
      const w2 = weights.pop()!;
      const v2 = values.pop()!;
      const c2 = counts.pop()!;
      const w1 = weights.pop()!;
      const v1 = values.pop()!;
      const c1 = counts.pop()!;
      const mergedW = w1 + w2;
      values.push((v1 * w1 + v2 * w2) / mergedW);
      weights.push(mergedW);
      counts.push(c1 + c2);
    }
  }
  const result: number[] = [];
  for (let i = 0; i < values.length; i++) {
    for (let k = 0; k < counts[i]; k++) result.push(values[i]);
  }
  return result;
}

/**
 * Platt scaling fallback for thin calibration sets (<20 points, per the
 * task spec): a 1-D logistic regression y ~ sigmoid(a*score + b), fit by
 * batch gradient descent. Deterministic (no randomness), so it's safe to
 * unit test byte-for-byte.
 */
function fitPlatt(points: { score: number; helped: boolean }[]): (s: number) => number {
  if (points.length === 0) {
    // No data to calibrate from at all: pass the raw score through, clamped.
    // This only happens before any eval/outcome data exists for a niche.
    return (s: number) => clamp01(s);
  }
  let a = 1;
  let b = 0;
  const lr = 0.1;
  const iterations = 200;
  const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
  for (let iter = 0; iter < iterations; iter++) {
    let gradA = 0;
    let gradB = 0;
    for (const p of points) {
      const pred = sigmoid(a * p.score + b);
      const err = pred - (p.helped ? 1 : 0);
      gradA += err * p.score;
      gradB += err;
    }
    gradA /= points.length;
    gradB /= points.length;
    a -= lr * gradA;
    b -= lr * gradB;
  }
  return (s: number) => sigmoid(a * s + b);
}

/**
 * Optional score mapper fit from caller-supplied outcomes. Fitting this mapper
 * alone does not establish calibration of the final routing score: its
 * priors and thresholds require independent real-task validation. The current
 * implementation uses isotonic regression at >=20 points and Platt otherwise;
 * this branch rule is not evidence of sufficient calibration data.
 */
export function fitIsotonic(points: { score: number; helped: boolean }[]): (s: number) => number {
  const cleaned = points.filter((p) => Number.isFinite(p.score));
  if (cleaned.length < 20) return fitPlatt(cleaned);

  const sorted = [...cleaned].sort((a, b) => a.score - b.score);
  const xs = sorted.map((p) => p.score);
  const fitted = pava(sorted.map((p) => (p.helped ? 1 : 0)));

  return (s: number) => {
    if (s <= xs[0]) return fitted[0];
    if (s >= xs[xs.length - 1]) return fitted[fitted.length - 1];
    for (let i = 1; i < xs.length; i++) {
      if (s <= xs[i]) {
        const x0 = xs[i - 1];
        const x1 = xs[i];
        const y0 = fitted[i - 1];
        const y1 = fitted[i];
        if (x1 === x0) return y1; // duplicate x: fitted values already equal by construction of pava
        const t = (s - x0) / (x1 - x0);
        return y0 + t * (y1 - y0);
      }
    }
    return fitted[fitted.length - 1];
  };
}

// ─────────────────────────────────────────────────── prior combination

export interface CalibrateRaw {
  /** Raw stage-3 rerank score, 0..1 (or recall-order fallback score). */
  rerank: number;
  /** Exact-version platform evaluation win rate, 0..1; never a BT logit. */
  btWinRate?: number;
  /** 95% CI lower bound of that same exact-version win rate. */
  btCiLow?: number;
  /** Rolling live-outcome win rate. */
  outcomeRate?: number;
  /** Sample size backing `outcomeRate`. */
  outcomeN?: number;
  /**
   * Days since this candidate's last eval batch. ONLY meaningful for role
   * 'stack' (PHASE2 §4[4]: "staleness decay for stack waypoints") — the
   * caller (index.ts) is responsible for leaving this undefined for every
   * other role, since calibrate() itself is not told the candidate's role.
   */
  ageDays?: number;
  /** True iff this candidate is version-agnostic AND the query declared a stack. */
  versionAgnosticPenalty?: boolean;
}

// Each constant below is a prior *multiplier's shape*, not a probability —
// document why the number is what it is, not just what it does.

/** Heuristic shrinkage from the gap between win rate and its lower bound; not a calibrated uncertainty measure. */
const BT_CI_WIDTH_K = 4; // NEEDS VALIDATION (roadmap §B)

/** Rerank stays the primary signal; live outcome rate can nudge, not override, the calibrated score. */
const OUTCOME_BLEND = 0.7; // NEEDS VALIDATION (roadmap §B)

/** Compatibility name: this combines heuristic priors into a routing score, not P(helps). */
export function calibrate(
  raw: CalibrateRaw,
  mapper: (s: number) => number,
  config: RouterConfig = DEFAULT_ROUTER_CONFIG,
): number {
  let p = clamp01(mapper(raw.rerank));

  // --- Prior 1: win-rate CI penalty (both operands in probability units).
  // (PHASE2 §4[4]: "CI-penalized — a wide interval shrinks toward
  // neutral"). A candidate with only 2-3 comparisons can have an inflated
  // point win rate; its CI is what tells us not to trust it yet. We shrink p
  // toward neutral (0.5) in proportion to how wide the interval is, rather
  // than substituting ci_low directly, so a single bad comparison can't
  // tank an otherwise well-reranked candidate.
  if (isRate(raw.btWinRate) && isRate(raw.btCiLow) && raw.btCiLow <= raw.btWinRate) {
    const width = Math.max(0, raw.btWinRate - raw.btCiLow);
    const ciFactor = 1 / (1 + BT_CI_WIDTH_K * width); // 1 at width 0, ->0 as width grows
    p = p * ciFactor + 0.5 * (1 - ciFactor);
  }

  // --- Prior 2: recent outcome rate, Bayesian-shrunk toward neutral (0.5)
  // with prior strength ~5 pseudo-observations (PHASE2 §4[4]: "weighted by
  // sample size"). A single 1-for-1 outcome shouldn't swing calibration as
  // hard as a 40-for-50 track record.
  if (isRate(raw.outcomeRate) && raw.outcomeN !== undefined && Number.isInteger(raw.outcomeN) && raw.outcomeN > 0) {
    const k = config.bayesianPriorStrength;
    const shrunk = (raw.outcomeRate * raw.outcomeN + 0.5 * k) / (raw.outcomeN + k);
    p = p * OUTCOME_BLEND + shrunk * (1 - OUTCOME_BLEND);
  }

  // --- Prior 3: staleness decay for 'stack' waypoints (PHASE2 §4[4]).
  // Exponential half-life ~90 days: a framework that hasn't been re-evaled
  // in a quarter (roughly a release-cycle cadence) may have shipped
  // breaking changes since. Decays p toward neutral, not toward 0 — an old
  // eval isn't proof of harm, just of growing uncertainty.
  if (raw.ageDays !== undefined && raw.ageDays > 0) {
    const halfLife = config.stackHalfLifeDays;
    const decay = Math.pow(0.5, raw.ageDays / halfLife); // 1 at age 0, 0.5 at one half-life, ...
    p = p * decay + 0.5 * (1 - decay);
  }

  // --- Prior 4: version-agnostic penalty. Fixed multiplicative ~0.85 when
  // the candidate declares no stack at all but the query DID declare one
  // (PHASE2 §4[1]/[4]) — it might still help, but it's not proven against
  // this stack specifically.
  if (raw.versionAgnosticPenalty) {
    p *= config.versionAgnosticPenalty;
  }

  return clamp01(p);
}
