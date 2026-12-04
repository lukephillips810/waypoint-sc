import { describe, expect, it } from "vitest";
import { hardFilter } from "./filter.js";
import { makeCandidate, makeQuery } from "./testHelpers.js";

describe("hardFilter", () => {
  it("excludes a candidate whose declared version range excludes the query's declared version", () => {
    const query = makeQuery({ frameworks: ["react"], versions: "0.2.0" });
    const candidate = makeCandidate({
      slug: "react-0.3-migration",
      applies_to: { frameworks: ["react"], versions: ">=0.3", languages: [] },
    });

    const result = hardFilter([candidate], query);
    expect(result).toHaveLength(0);
  });

  it("includes a candidate whose declared version range covers the query's declared version", () => {
    const query = makeQuery({ frameworks: ["react"], versions: "0.3.5" });
    const candidate = makeCandidate({
      slug: "react-0.3-migration",
      applies_to: { frameworks: ["react"], versions: ">=0.3 <0.4", languages: [] },
    });

    const result = hardFilter([candidate], query);
    expect(result.map((c) => c.slug)).toEqual(["react-0.3-migration"]);
  });

  it("flags a version-agnostic candidate but does not exclude it", () => {
    const query = makeQuery({ frameworks: ["react"], versions: "0.3.0" });
    const candidate = makeCandidate({
      slug: "general-testing-advice",
      applies_to: { frameworks: [], versions: "", languages: [] },
    });

    const result = hardFilter([candidate], query);
    expect(result).toHaveLength(1);
    expect(result[0].versionAgnostic).toBe(true);
  });

  it("does not flag a stack-declaring candidate as version-agnostic", () => {
    const query = makeQuery({ frameworks: ["react"], versions: "0.3.0" });
    const candidate = makeCandidate({
      slug: "react-0.3-migration",
      applies_to: { frameworks: ["react"], versions: ">=0.3", languages: [] },
    });

    const result = hardFilter([candidate], query);
    expect(result[0].versionAgnostic).toBe(false);
  });

  it("allows explicit discovery when the query declares no frameworks", () => {
    const query = makeQuery({ explicit: true, frameworks: [], versions: "" });
    const candidates = [
      makeCandidate({
        slug: "react-old",
        applies_to: { frameworks: ["react"], versions: "<0.3", languages: [] },
      }),
      makeCandidate({
        slug: "vue-only",
        applies_to: { frameworks: ["vue"], versions: ">=3.0", languages: [] },
      }),
    ];

    const result = hardFilter(candidates, query);
    expect(result.map((c) => c.slug).sort()).toEqual(["react-old", "vue-only"]);
  });

  it("keeps unrelated frameworks available for explicit discovery", () => {
    // No intersection with the declared stack -- that's a relevance question
    // for recall/rerank, not this deterministic version gate.
    const query = makeQuery({ explicit: true, frameworks: ["react"], versions: "0.3.0" });
    const candidate = makeCandidate({
      slug: "vue-specific",
      applies_to: { frameworks: ["vue"], versions: ">=3.0 <4.0", languages: [] },
    });

    const result = hardFilter([candidate], query);
    expect(result).toHaveLength(1);
  });

  it("allows explicit discovery without a declared version", () => {
    const query = makeQuery({ explicit: true, frameworks: ["react"], versions: "" });
    const candidate = makeCandidate({
      slug: "react-0.3-only",
      applies_to: { frameworks: ["react"], versions: ">=0.3 <0.4", languages: [] },
    });

    const result = hardFilter([candidate], query);
    expect(result).toHaveLength(1);
  });
});

it("quarantines version-constrained resources when automatic requests have no compatible version evidence", () => {
 const candidate=makeCandidate({applies_to:{frameworks:["react"],versions:"^19.0.0",languages:[]}});
 expect(hardFilter([candidate],makeQuery({explicit:false,frameworks:["react"],versions:""}))).toEqual([]);
 expect(hardFilter([candidate],makeQuery({explicit:false,frameworks:[],versions:"19.0.0"}))).toEqual([]);
 expect(hardFilter([candidate],makeQuery({explicit:false,frameworks:["react"],versions:"19.0.0"}))).toHaveLength(1);
});
