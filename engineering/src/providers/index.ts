/**
 * Provider-agnostic AI interfaces.
 *
 * Every call site depends on these interfaces, never on a vendor SDK, so the
 * embedding / rerank / judge provider can be swapped without touching the
 * router or the eval harness. Deterministic local implementations ship so the
 * whole test suite runs with ZERO API keys and zero network — which also means
 * CI never charges money and never flakes on a provider outage.
 */

export const EMBEDDING_DIM = 1536; // matches waypoint_versions.embedding vector(1536)

export interface EmbeddingProvider {
  readonly name: string;
  embed(texts: string[]): Promise<number[][]>;
}

export interface RerankCandidate {
  id: string;
  text: string;
}

export interface RerankResult {
  id: string;
  score: number; // 0..1, higher = better match for the query
  rationale?: string;
}

export interface RerankProvider {
  readonly name: string;
  rerank(query: string, candidates: RerankCandidate[], options?: { signal?: AbortSignal }): Promise<RerankResult[]>;
}

export interface JudgeVerdict {
  /** 'a' | 'b' | 'tie' — refers to the two anonymous arms, never to with/without. */
  winner: "a" | "b" | "tie";
  rationale: string;
}

export interface JudgeProvider {
  readonly name: string;
  /**
   * Compare two candidate outputs for the same task.
   * IMPLEMENTATIONS MUST NOT receive or infer which arm used a waypoint —
   * the blinding invariant is enforced by the caller and tested in
   * apps/evals; violating it invalidates every published number.
   */
  judge(input: { task: string; outputA: string; outputB: string }): Promise<JudgeVerdict>;
}

export interface GenerationProvider {
  readonly name: string;
  generate(input: { system?: string; prompt: string }): Promise<{ text: string; tokens: number }>;
}

// ───────────────────────────────────────── deterministic local implementations

function hash32(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function tokenize(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9_.+-]{2,}/g) ?? [];
}

/**
 * Hashed bag-of-words embedding. Not semantically strong, but deterministic,
 * free, offline, and dimensionally identical to the real thing — so tests
 * exercise the same code paths the production provider will.
 */
export class LocalEmbeddingProvider implements EmbeddingProvider {
  readonly name = "local-hash-bow";

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const v = new Array<number>(EMBEDDING_DIM).fill(0);
      const toks = tokenize(t);
      for (const tok of toks) {
        v[hash32(tok) % EMBEDDING_DIM] += 1;
        // bigram-ish signal so word order isn't wholly ignored
        v[hash32(tok + "#2") % EMBEDDING_DIM] += 0.5;
      }
      const norm = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1;
      return v.map((x) => x / norm);
    });
  }
}

/** Lexical-overlap reranker: deterministic stand-in with sane ordering behavior. */
export class LocalRerankProvider implements RerankProvider {
  readonly name = "local-lexical";

  async rerank(query: string, candidates: RerankCandidate[]): Promise<RerankResult[]> {
    const q = new Set(tokenize(query));
    return candidates
      .map((c) => {
        const ct = tokenize(c.text);
        if (!ct.length || !q.size) return { id: c.id, score: 0 };
        const cs = new Set(ct);
        let inter = 0;
        for (const t of q) if (cs.has(t)) inter++;
        // Dice coefficient — bounded 0..1, rewards overlap without punishing length as harshly as Jaccard
        const score = (2 * inter) / (q.size + cs.size);
        return { id: c.id, score: Math.min(1, score * 2.2), rationale: `lexical overlap ${inter}` };
      })
      .sort((a, b) => b.score - a.score);
  }
}

/** Deterministic judge for tests: prefers the longer, more structured output. */
export class LocalJudgeProvider implements JudgeProvider {
  readonly name = "local-heuristic";

  async judge(input: { task: string; outputA: string; outputB: string }): Promise<JudgeVerdict> {
    const score = (s: string) =>
      s.length * 0.5 + (s.match(/^\s*[-*\d]/gm)?.length ?? 0) * 40 + tokenize(s).length;
    const a = score(input.outputA);
    const b = score(input.outputB);
    if (Math.abs(a - b) / Math.max(a, b, 1) < 0.05) return { winner: "tie", rationale: "comparable" };
    return { winner: a > b ? "a" : "b", rationale: "heuristic: structure + specificity" };
  }
}

export class LocalGenerationProvider implements GenerationProvider {
  readonly name = "local-echo";
  async generate(input: { system?: string; prompt: string }) {
    const text = `${input.system ? `[ctx:${input.system.length}] ` : ""}${input.prompt}`;
    return { text, tokens: Math.round(text.length / 4) };
  }
}

// ───────────────────────────────────────── provider registry

export interface Providers {
  embedding: EmbeddingProvider;
  rerank: RerankProvider;
  judge: JudgeProvider;
  generation: GenerationProvider;
}

export function localProviders(): Providers {
  return {
    embedding: new LocalEmbeddingProvider(),
    rerank: new LocalRerankProvider(),
    judge: new LocalJudgeProvider(),
    generation: new LocalGenerationProvider(),
  };
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
