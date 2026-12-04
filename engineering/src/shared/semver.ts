/**
 * Dependency-free semver range matcher for `applies_to.versions`.
 *
 * This is the single most important correctness surface in the router
 * (PHASE2_ARCHITECTURE.md §4[1]): "No embedding model reliably knows
 * 0.2 ≠ 0.3; version-wrongness is the single failure most likely to get a
 * background tool disabled." Every branch below is written to be read
 * before it is trusted.
 *
 * Supported range grammar (space-separated clauses are ANDed together):
 *   ""                     matches every version (version-agnostic)
 *   "1.2.3"                exact version
 *   ">=0.3"                partial versions fill missing components with 0
 *   ">=0.3 <0.4"            range intersection
 *   "^1.2.0"                caret: compatible-with, npm semantics (incl. 0.x special case)
 *   "~0.5.1"                tilde: allows patch-level changes only
 *   "1.x" / "1.2.x" / "*"   wildcard components
 *
 * Fail-open vs fail-closed (per the task spec): `applies_to.versions` is
 * OUR OWN data (authored by a waypoint maker, possibly malformed) — an
 * unparseable RANGE fails OPEN (returns true) so a typo in a maker's range
 * string doesn't silently blackhole their waypoint. The queried `version`
 * is USER data (declared by the calling agent) — an unparseable VERSION
 * fails CLOSED (returns false) so garbage input never coasts through a
 * hard filter that exists specifically to catch version mismatches.
 */

interface SemVer {
  major: number;
  minor: number;
  patch: number;
  /** null = no prerelease tag (a plain release). */
  prerelease: string | null;
}

/** A version component as parsed from a range token: a number, or null for an omitted/wildcard component. */
interface PartialVersion {
  major: number | null;
  minor: number | null;
  patch: number | null;
  prerelease: string | null;
}

const VERSION_RE =
  /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

const PARTIAL_RE =
  /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Strict parse of the concrete version being tested. No wildcards allowed here. */
function parseVersion(v: string): SemVer | null {
  const m = VERSION_RE.exec(v.trim());
  if (!m) return null;
  return {
    major: parseInt(m[1], 10),
    minor: m[2] !== undefined ? parseInt(m[2], 10) : 0,
    patch: m[3] !== undefined ? parseInt(m[3], 10) : 0,
    prerelease: m[4] ?? null,
  };
}

/** Lenient parse of a range-token's version part: omitted or x/X/* components become null. */
function parsePartial(token: string): PartialVersion | null {
  const m = PARTIAL_RE.exec(token.trim());
  if (!m) return null;

  const comp = (s: string | undefined): number | null => {
    if (s === undefined || /^[xX*]$/.test(s)) return null;
    return parseInt(s, 10);
  };

  const major = comp(m[1]);
  // Once a component is wildcard/omitted, everything to its right is treated
  // as wildcard too (a range can't specify a patch under an unspecified minor).
  if (major === null) return { major: null, minor: null, patch: null, prerelease: null };
  const minor = comp(m[2]);
  if (minor === null) return { major, minor: null, patch: null, prerelease: null };
  const patch = comp(m[3]);
  if (patch === null) return { major, minor, patch: null, prerelease: null };
  return { major, minor, patch, prerelease: m[4] ?? null };
}

/**
 * Standard semver precedence: compare numerically field by field, then by
 * prerelease (a prerelease sorts BEFORE its own release — "1.2.3-beta" <
 * "1.2.3" — per the semver spec's precedence rules for the tags we use).
 */
function compareVersions(a: SemVer, b: SemVer): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1; // release > prerelease of the same X.Y.Z
  if (b.prerelease === null) return -1;
  return a.prerelease < b.prerelease ? -1 : a.prerelease > b.prerelease ? 1 : 0;
}

function fillZero(p: PartialVersion): SemVer {
  return { major: p.major ?? 0, minor: p.minor ?? 0, patch: p.patch ?? 0, prerelease: p.prerelease };
}

/**
 * Expands a partial version into [floor, ceilExclusive) using the standard
 * "missing component = wildcard at that level" rule: "1.2" means anything
 * 1.2.*, so its ceiling is the next minor; "1" means anything 1.*.*, so its
 * ceiling is the next major. `ceilExclusive` is null when every component
 * is given (an exact version — the caller decides what "exact" means for
 * its operator) or when major itself is wildcard (matches everything).
 */
function rangeFromPartial(p: PartialVersion): { floor: SemVer; ceilExclusive: SemVer | null } {
  const floor = fillZero(p);
  if (p.major === null) return { floor, ceilExclusive: null };
  if (p.minor === null) return { floor, ceilExclusive: { major: p.major + 1, minor: 0, patch: 0, prerelease: null } };
  if (p.patch === null) return { floor, ceilExclusive: { major: p.major, minor: p.minor + 1, patch: 0, prerelease: null } };
  return { floor, ceilExclusive: null };
}

/** Caret (^): "compatible with", npm semantics — the leftmost nonzero component is held fixed. */
function caretRange(p: PartialVersion): { floor: SemVer; ceilExclusive: SemVer } {
  const major = p.major ?? 0;
  const minor = p.minor ?? 0;
  const patch = p.patch ?? 0;
  const floor: SemVer = { major, minor, patch, prerelease: p.prerelease };
  let ceilExclusive: SemVer;
  if (major > 0) {
    ceilExclusive = { major: major + 1, minor: 0, patch: 0, prerelease: null };
  } else if (p.minor === null) {
    // ^0 / ^0.x — nothing but major pinned at 0.
    ceilExclusive = { major: 1, minor: 0, patch: 0, prerelease: null };
  } else if (minor > 0) {
    ceilExclusive = { major: 0, minor: minor + 1, patch: 0, prerelease: null };
  } else if (p.patch === null) {
    // ^0.0 / ^0.0.x — nothing but major.minor pinned at 0.0.
    ceilExclusive = { major: 0, minor: 1, patch: 0, prerelease: null };
  } else {
    // ^0.0.3 — everything below 0.0 is unstable enough that even a patch bump may break.
    ceilExclusive = { major: 0, minor: 0, patch: patch + 1, prerelease: null };
  }
  return { floor, ceilExclusive };
}

/** Tilde (~): "reasonably close to", allows only patch-level movement (or minor, if no patch was given). */
function tildeRange(p: PartialVersion): { floor: SemVer; ceilExclusive: SemVer } {
  const major = p.major ?? 0;
  const minor = p.minor ?? 0;
  const patch = p.patch ?? 0;
  const floor: SemVer = { major, minor, patch, prerelease: p.prerelease };
  const ceilExclusive: SemVer =
    p.minor === null
      ? { major: major + 1, minor: 0, patch: 0, prerelease: null } // ~1 -> >=1.0.0 <2.0.0
      : { major, minor: minor + 1, patch: 0, prerelease: null }; // ~1.2(.3) -> >=1.2.(0|3) <1.3.0
  return { floor, ceilExclusive };
}

/**
 * One AND-clause of the range ("^1.2.0", ">=0.3", "1.x", ...) compiled into
 * a predicate over a concrete SemVer. Returns null when the clause itself
 * cannot be parsed — the caller treats that as "the whole range is bad."
 */
function buildPredicate(token: string): ((v: SemVer) => boolean) | null {
  const m = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(token.trim());
  if (!m) return null;
  const op = m[1] ?? "=";
  const partial = parsePartial(m[2]);
  if (!partial) return null;

  if (op === "^") {
    const { floor, ceilExclusive } = caretRange(partial);
    return (v) => compareVersions(v, floor) >= 0 && compareVersions(v, ceilExclusive) < 0;
  }
  if (op === "~") {
    const { floor, ceilExclusive } = tildeRange(partial);
    return (v) => compareVersions(v, floor) >= 0 && compareVersions(v, ceilExclusive) < 0;
  }

  const allGiven = partial.major !== null && partial.minor !== null && partial.patch !== null;

  if (op === ">=") {
    const floor = fillZero(partial);
    return (v) => compareVersions(v, floor) >= 0;
  }
  if (op === "<") {
    // "<0.4" (or "<0.4.0") always means "before 0.4.0" — filling missing
    // components with 0 gives exactly that exclusive cutoff either way.
    const floor = fillZero(partial);
    return (v) => compareVersions(v, floor) < 0;
  }
  if (op === "<=") {
    if (allGiven) {
      const exact = fillZero(partial);
      return (v) => compareVersions(v, exact) <= 0;
    }
    // "<=1.2" means "any 1.2.x", i.e. strictly below the next minor.
    const { ceilExclusive } = rangeFromPartial(partial);
    return (v) => (ceilExclusive ? compareVersions(v, ceilExclusive) < 0 : true);
  }
  if (op === ">") {
    if (allGiven) {
      const exact = fillZero(partial);
      return (v) => compareVersions(v, exact) > 0;
    }
    // ">1.2" excludes all of 1.2.x, i.e. at or above the next minor.
    const { ceilExclusive } = rangeFromPartial(partial);
    return (v) => (ceilExclusive ? compareVersions(v, ceilExclusive) >= 0 : true);
  }

  // op === "=" (bare token, including wildcards like "1.x" or "*")
  if (allGiven) {
    const exact = fillZero(partial);
    return (v) => compareVersions(v, exact) === 0;
  }
  const { floor, ceilExclusive } = rangeFromPartial(partial);
  if (!ceilExclusive) return () => true; // fully wildcard ("*"/"x") — matches everything
  return (v) => compareVersions(v, floor) >= 0 && compareVersions(v, ceilExclusive) < 0;
}

export function satisfiesRange(version: string, range: string): boolean {
  const rangeTrimmed = range.trim();
  if (rangeTrimmed === "") return true; // version-agnostic: empty range matches everything

  const v = parseVersion(version);
  if (!v) return false; // unparseable version: fail closed (user data)

  const tokens = rangeTrimmed.split(/\s+/).filter(Boolean);
  const predicates: Array<(v: SemVer) => boolean> = [];
  for (const tok of tokens) {
    const pred = buildPredicate(tok);
    if (!pred) return true; // unparseable range: fail open (our own data)
    predicates.push(pred);
  }
  return predicates.every((p) => p(v));
}

/** Automatic execution rejects unsupported maker range syntax; legacy explicit search stays compatible. */
export function satisfiesRangeStrict(version: string, range: string): boolean {
 const trimmed=range.trim();
 if(!trimmed)return true;
 const parsed=parseVersion(version);
 if(!parsed)return false;
 const predicates=trimmed.split(/\s+/).map(buildPredicate);
 return predicates.every(p=>p!==null&&p(parsed));
}
