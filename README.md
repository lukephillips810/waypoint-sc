# Waypoint | Capability routing for coding agents

**A strong model can still lack the right tool, private fact or verification method at the moment it needs one.** Waypoint identifies supported capability gaps and routes a small, versioned intervention into the coding harness.

Built by **Luke Phillips**. [Portfolio](https://lukekphillips.com) · [Architecture](docs/architecture.md) · [Trust and evaluation](docs/engineering.md)

![Waypoint harness canvas with lifecycle stages and an attachment inspector](media/harness-canvas.webp)

*Harness authoring canvas: lifecycle stages, attachments and checkpoint configuration. The walkthrough is a visual preview.*

## The system

Waypoint separates capability discovery from execution authority. A router turns an observed gap into a constrained search, removes incompatible resources, ranks the remaining candidates and compiles a bounded intervention for the host. Mission Packs bind source-owned context, tools and evidence requirements to exact versions and lifecycle checkpoints. The companion provides the session experience; the catalog supplies the resources; a persisted trace explains the decision.

![Waypoint architecture: components, workflow and execution boundaries](media/architecture.png)

[Explore the architecture and interface contracts →](docs/architecture.md)

## Engineering focus

- Separate gap detection, compatibility, ranking, permission and verified outcomes.
- Use hybrid vector/full-text retrieval with hard filters before bounded bundle delivery.
- Keep maker-authored content as untrusted data at every model boundary.
- Enforce publication eligibility in the database, beyond UI validation.
- Compare routing with an equal-access baseline: the same host gets the same resources and chooses for itself.

**Stack:** TypeScript, Next.js, React Flow, Supabase/Postgres with row-level security, authenticated MCP and a local Codex adapter.

## Scope and evidence

The implementation includes versioned Mission Packs, routing and trace infrastructure, lifecycle compilation and configured host checkpoints. Broad parallel observation is the companion architecture. Fit scores are heuristic; platform-owned held-out evaluations, Bradley-Terry comparisons and Wilson intervals provide the framework for measuring value. The portfolio's historical 335-test figure was not rerun for this publication, and no new routing-uplift result is claimed.

## Ownership

Luke's work centers on the capability-routing product, Mission Pack structure, harness integration and evidence boundaries. Upstream frameworks and connected model providers retain their own authorship and terms. This showcase does not redistribute their code or imply a partnership. See [publication notes](docs/publication.md).
