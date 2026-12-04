import { describe, expect, it } from "vitest";
import { calibrate, fitIsotonic } from "./calibrate.js";

const identity = (s: number) => s;

describe("fitIsotonic", () => {
  it("produces a monotone non-decreasing mapper even from noisy training data (PAVA branch, >=20 points)", () => {
    // Deliberately noisy: "helped" doesn't perfectly track score, which is
    // exactly the case isotonic regression exists to smooth into a monotone
    // curve without assuming a parametric shape.
    const noise = [0.12, -0.15, 0.05, -0.08, 0.2, -0.22, 0.02];
    const points = Array.from({ length: 30 }, (_, i) => {
      const score = i / 29;
      const helped = score + noise[i % noise.length] > 0.5;
      return { score, helped };
    });

    const mapper = fitIsotonic(points);

    const probes = Array.from({ length: 41 }, (_, i) => i / 40);
    let prev = mapper(probes[0]);
    for (let i = 1; i < probes.length; i++) {
      const cur = mapper(probes[i]);
      expect(cur).toBeGreaterThanOrEqual(prev);
      prev = cur;
    }
  });

  it("stays monotone via the Platt fallback when given fewer than 20 points", () => {
    const points = [
      { score: 0.1, helped: false },
      { score: 0.3, helped: false },
      { score: 0.5, helped: true },
      { score: 0.7, helped: true },
      { score: 0.9, helped: true },
    ];
    const mapper = fitIsotonic(points);
    const probes = [0, 0.2, 0.4, 0.6, 0.8, 1];
    let prev = mapper(probes[0]);
    for (const s of probes.slice(1)) {
      const cur = mapper(s);
      expect(cur).toBeGreaterThanOrEqual(prev);
      prev = cur;
    }
  });
});

describe("calibrate", () => {
  it("ignores invalid probability-unit priors, including historical BT logits", () => {
    expect(calibrate({ rerank: 0.8, btWinRate: 2.3, btCiLow: 0.6 }, identity)).toBe(0.8);
    expect(calibrate({ rerank: 0.8, btWinRate: -0.2, btCiLow: 0.1 }, identity)).toBe(0.8);
    expect(calibrate({ rerank: 0.8, btWinRate: 0.7, btCiLow: 0.8 }, identity)).toBe(0.8);
    expect(calibrate({ rerank: 0.8, outcomeRate: NaN, outcomeN: 10 }, identity)).toBe(0.8);
  });

  it("fails closed on nonfinite mapper output", () => {
    for (const value of [NaN, Infinity, -Infinity]) {
      expect(calibrate({ rerank: 0.8 }, () => value)).toBe(0);
    }
  });

  it("shrinks confidence more for a wide win-rate confidence interval than a narrow one at the same win rate", () => {
    const narrow = calibrate({ rerank: 0.9, btWinRate: 0.8, btCiLow: 0.75 }, identity); // width 0.05
    const wide = calibrate({ rerank: 0.9, btWinRate: 0.8, btCiLow: 0.3 }, identity); // width 0.5
    expect(wide).toBeLessThan(narrow);
    expect(narrow).toBeLessThan(0.9); // even a narrow CI still shrinks slightly toward neutral
  });

  it("shrinks a low-sample outcome rate toward the neutral prior more than a high-sample one", () => {
    const highN = calibrate({ rerank: 0.5, outcomeRate: 0.9, outcomeN: 200 }, identity);
    const lowN = calibrate({ rerank: 0.5, outcomeRate: 0.9, outcomeN: 1 }, identity);
    expect(lowN).toBeLessThan(highN);
    expect(lowN).toBeGreaterThan(0.5); // still nudged up from the 0.5 rerank baseline, just barely
  });

  it("scores a stale 'stack' waypoint below an otherwise-identical fresh one", () => {
    const fresh = calibrate({ rerank: 0.9, ageDays: 0 }, identity);
    const stale = calibrate({ rerank: 0.9, ageDays: 180 }, identity); // two 90-day half-lives
    expect(stale).toBeLessThan(fresh);
    expect(fresh).toBeCloseTo(0.9, 5);
  });

  it("applies the version-agnostic penalty only when the flag is set", () => {
    const withPenalty = calibrate({ rerank: 0.9, versionAgnosticPenalty: true }, identity);
    const withoutPenalty = calibrate({ rerank: 0.9, versionAgnosticPenalty: false }, identity);
    expect(withoutPenalty).toBeCloseTo(0.9, 5);
    expect(withPenalty).toBeCloseTo(0.9 * 0.85, 5);
    expect(withPenalty).toBeLessThan(withoutPenalty);
  });

  it("clamps the final score to [0, 1] even when priors would push it out of range", () => {
    const mapperOverOne = () => 1.5;
    const result = calibrate({ rerank: 0.9 }, mapperOverOne);
    expect(result).toBeLessThanOrEqual(1);
    expect(result).toBeGreaterThanOrEqual(0);
  });

  it("leaves the score untouched when no priors are supplied at all", () => {
    expect(calibrate({ rerank: 0.42 }, identity)).toBeCloseTo(0.42, 10);
  });
});
