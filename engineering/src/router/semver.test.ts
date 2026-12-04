import { describe, expect, it } from "vitest";
import { satisfiesRange } from "@waypoint/shared";

// [version, range, expected]
const cases: Array<[string, string, boolean]> = [
  // empty range = version-agnostic, matches everything
  ["1.2.3", "", true],
  ["0.0.1", "", true],

  // >= with a partial (patch-omitted) version
  ["0.3.0", ">=0.3", true],
  ["0.3.9", ">=0.3", true],
  ["0.2.9", ">=0.3", false],

  // >= .. < intersection, the canonical "declared stack" range
  ["0.3.0", ">=0.3 <0.4", true],
  ["0.3.9", ">=0.3 <0.4", true],
  ["0.4.0", ">=0.3 <0.4", false], // boundary: upper bound is exclusive
  ["0.2.9", ">=0.3 <0.4", false],
  ["0.39.9", ">=0.3 <0.4", false], // not a "39th minor" -- 0.4 means 0.4.0 exactly

  // caret: compatible-with, major pinned when >0
  ["1.2.0", "^1.2.0", true],
  ["1.2.1", "^1.2.0", true],
  ["1.9.9", "^1.2.0", true],
  ["2.0.0", "^1.2.0", false],
  ["1.1.9", "^1.2.0", false],

  // caret: npm's 0.x special case -- minor pinned when major is 0
  ["0.2.3", "^0.2.3", true],
  ["0.2.9", "^0.2.3", true],
  ["0.3.0", "^0.2.3", false],
  ["0.2.2", "^0.2.3", false],

  // caret: 0.0.x special case -- only the exact patch is compatible
  ["0.0.3", "^0.0.3", true],
  ["0.0.4", "^0.0.3", false],

  // tilde: patch-level changes only
  ["0.5.1", "~0.5.1", true],
  ["0.5.9", "~0.5.1", true],
  ["0.5.0", "~0.5.1", false], // below the pinned patch floor
  ["0.6.0", "~0.5.1", false],

  // wildcard components
  ["1.5.3", "1.x", true],
  ["1.0.0", "1.x", true],
  ["2.0.0", "1.x", false],
  ["0.9.9", "1.x", false],
  ["1.2.7", "1.2.x", true],
  ["1.3.0", "1.2.x", false],

  // exact version
  ["1.2.3", "1.2.3", true],
  ["1.2.4", "1.2.3", false],
  ["1.2.2", "1.2.3", false],

  // prerelease handling
  ["1.2.3-beta", "1.2.3", false], // a prerelease never satisfies an exact release match
  ["1.0.0-alpha", "1.0.0-alpha", true], // exact match against the same prerelease tag
  ["1.0.0", "1.0.0-alpha", false], // a release doesn't satisfy an exact prerelease-only range
  ["1.2.3-beta", ">=1.2.0", true], // numeric fields alone already decide this comparison

  // garbage input
  ["not-a-version", ">=1.0.0", false], // unparseable VERSION -> fail closed
  ["", ">=1.0.0", false],
  ["1.2.3", "garbage range!!", true], // unparseable RANGE -> fail open
  ["1.2.3", "   ", true], // whitespace-only range is treated as empty
];

describe("satisfiesRange", () => {
  for (const [version, range, expected] of cases) {
    it(`satisfiesRange(${JSON.stringify(version)}, ${JSON.stringify(range)}) === ${expected}`, () => {
      expect(satisfiesRange(version, range)).toBe(expected);
    });
  }
});
