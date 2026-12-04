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

## Explore the implementation

[Runnable routing core and code map](engineering/README.md) · [Execution receipt example](examples/README.md)

| Area | Entry point | Engineering significance |
| --- | --- | --- |
| Decision pipeline | [route](engineering/src/router/index.ts) | Dependency injection, asynchronous stages, timeout cancellation and structured decision records. |
| Compatibility | [Hard filter](engineering/src/router/filter.ts) | Deterministic checks before a relevance score can affect selection. |
| Scoring | [Calibration utilities](engineering/src/router/calibrate.ts) | Monotonic fitting and conservative handling of thin evidence. |
| Bundle construction | [Assembly](engineering/src/router/assemble.ts) | Role constraints and a hard budget without silently truncating packages. |
| Contracts | [Shared schemas](engineering/src/shared/index.ts) | Explicit types for signals, packages, proposals and response states. |

```sh
cd engineering
npm install
npm test
npm run typecheck
```

## Why the routing layer exists

A coding agent can have many tools and documents available while still missing the right context at a particular step. Waypoint separates the observation that something may be missing from the decision that a particular resource fits. It also separates a recommendation from permission to execute it.

The routing core makes those distinctions concrete. It can skip retrieval when the observable gap is weak, recommend a capability when context alone cannot solve the problem, reject incompatible versions, and abstain when no bundle meets its constraints. Successful selection carries exact version references and a trace that explains what was considered and excluded.

A host can supply its own storage and reranking provider through typed interfaces. The included local providers exercise the same orchestration without external services; they make the failure paths reproducible, rather than depending on a model outage to test them.

![Waypoint capability listings](media/waypoint-02.webp)

*Discovery exposes resources; routing applies task, compatibility and budget constraints.*

![Waypoint workspace](media/waypoint-04.webp)

*The workspace connects project context with harness authoring and resource selection.*


## Current scope

Waypoint implements versioned Mission Packs, routing and trace infrastructure, lifecycle compilation and configured host checkpoints. The companion architecture extends this toward parallel session observation. Fit scores are currently heuristic; held-out evaluations, pairwise comparisons and confidence intervals are the framework for measuring whether routing improves outcomes.

The architecture distinguishes between finding a useful resource, being authorized to use it and verifying what happened afterward. The deeper documents explain those contracts and the evaluation design. [Credits and references](docs/credits.md).
