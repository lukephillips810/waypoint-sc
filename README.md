# Waypoint | Capability routing for coding agents

**A strong model can still lack the right tool, private fact or verification method at the moment it needs one.** Waypoint identifies supported capability gaps and routes a small, versioned intervention into the coding harness.

Built by **Luke Phillips**. [Portfolio](https://lukekphillips.com) · [Architecture](docs/architecture.md) · [Trust and evaluation](docs/engineering.md)

![Waypoint harness canvas with lifecycle stages and an attachment inspector](media/harness-canvas.webp)

*Existing portfolio screenshot of the harness authoring interface. The canvas walkthrough visualizes a flow; it does not execute the agent. Draft entries are not evidence of evaluated or published packs.*

## The system

The router is the decision engine, the companion is the experience, and the catalog is inventory. Mission Packs combine source-owned context, tools and evidence requirements, pinned to exact versions and delivered at the relevant lifecycle checkpoint.

```mermaid
flowchart LR
  H[Permitted host events] --> G[Gap hypothesis]
  G --> R[Retrieve and filter candidates]
  R --> A{Applicable and authorized?}
  A -->|No| S[Abstain or request input]
  A -->|Yes| B[Bounded versioned bundle]
  B --> C[Host checkpoint]
  C --> V[Evidence verification]
  V --> T[Persisted route trace]
```

## Engineering focus

- Separate gap detection, compatibility, ranking, permission and verified outcomes.
- Use hybrid vector/full-text retrieval with hard filters before bounded bundle delivery.
- Keep maker-authored content as untrusted data at every model boundary.
- Enforce publication eligibility in the database, beyond UI validation.
- Compare routing with an equal-access baseline: the same host gets the same resources and chooses for itself.

**Stack:** TypeScript, Next.js, React Flow, Supabase/Postgres with row-level security, authenticated MCP and a local Codex adapter.

## Scope and evidence

This repository publishes system documentation and one approved product screenshot. The implementation includes versioned Mission Packs, routing and trace infrastructure, lifecycle compilation and configured host checkpoints. The general parallel observer is a broader product direction; heuristic fit scores are not calibrated success probabilities. Platform-owned held-out evaluations, pairwise comparisons, Bradley-Terry ranking and Wilson intervals define the evaluation framework.

The portfolio's 335-test figure is historical owner-reported evidence, not a suite rerun for this showcase. Local documentation records later work; this publication makes no fresh test-count, production deployment or measured routing-uplift claim. Application source, hosted configuration, private packs and session records remain private.

## Ownership

Luke's work centers on the capability-routing product, Mission Pack structure, harness integration and evidence boundaries. Upstream frameworks and connected model providers retain their own authorship and terms. This showcase does not redistribute their code or imply a partnership. See [publication notes](docs/publication.md).
