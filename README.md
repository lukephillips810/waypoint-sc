# Waypoint | Capability routing for coding agents

Waypoint is a capability-routing layer for coding agents. It addresses a practical problem: a capable coding agent can still lack the right tool, private context or verification method at the moment it needs one. Waypoint identifies a supported capability gap and delivers a small, versioned intervention at the relevant point in the agent's workflow.

[Product gallery](docs/gallery.md) · [Architecture](docs/architecture.md) · [Trust and evaluation](docs/engineering.md)

![Waypoint harness canvas with lifecycle stages and an attachment inspector](media/harness-canvas.webp)

*Harness authoring canvas: lifecycle stages, attachments and checkpoint configuration. The walkthrough is a visual preview.*

[View all screenshots and demos →](docs/gallery.md)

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

## Code example

[Host receipt parser](examples/README.md) demonstrates a closed event grammar, scope hashing and revision-bound metadata. The example includes synthetic tests and runs locally without credentials or external services. The full application remains private.

## Current scope

Waypoint implements versioned Mission Packs, routing and trace infrastructure, lifecycle compilation and configured host checkpoints. The companion architecture extends this toward parallel session observation. Fit scores are currently heuristic; held-out evaluations, pairwise comparisons and confidence intervals are the framework for measuring whether routing improves outcomes.

The architecture distinguishes between finding a useful resource, being authorized to use it and verifying what happened afterward. The deeper documents explain those contracts and the evaluation design. [Credits and references](docs/credits.md).
