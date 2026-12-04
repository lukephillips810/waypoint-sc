# Architecture and interfaces

## A route is a sequence of decisions

1. **Observe:** accept only event categories and context the owner enabled. A failed check or missing tool can support a gap hypothesis; it does not reveal a model's hidden knowledge.
2. **Retrieve:** search versioned Mission Packs with semantic and lexical signals. Reject incompatible model, host, environment, permission and lifecycle combinations.
3. **Select:** rank eligible candidates and construct a bounded bundle. Return a reasoned abstention if there is no supported fit. Calibration is a separate evaluation task.
4. **Deliver:** compile pack stages into host lifecycle checkpoints, keeping content in an untrusted-data envelope.
5. **Act:** the host retains authority over its checkout and permissions. A retrieved recommendation cannot grant itself execution rights.
6. **Verify:** record observed evidence and the selected resource version. A tool receipt establishes an event, not domain correctness.

```mermaid
sequenceDiagram
  participant Host as Coding host
  participant Adapter as Local adapter
  participant API as Authenticated MCP
  participant Router as Router and catalog
  participant DB as Postgres
  Host->>Adapter: Configured checkpoint
  Adapter->>Adapter: Validate pins and required inputs
  Adapter->>API: Bounded task context
  API->>Router: Search eligible versions
  Router->>DB: Retrieve and record selection
  Router-->>Adapter: Bundle or abstention
  Adapter-->>Host: Untrusted pack data
  Host->>Host: Native action permission check
  Host->>Adapter: Observed tool result
  Adapter->>Adapter: Local receipt and evidence obligations
```

## Mission Pack contract

| Field group | Purpose |
|---|---|
| Identity and immutable version | Prevent silent changes between retrieval and use |
| Fit and refusal conditions | Explain where an intervention belongs and when to abstain |
| Baseline gap | State what value is absent without the resource |
| Source-linked content | Preserve expertise ownership and freshness |
| Lifecycle hook | Deliver Gate, Invariant, Checkpoint, Proof or Containment content at the appropriate time |
| Evidence requirements | Define what must be observed after use |
| Compatibility and permission requirements | Keep retrieval separate from authorization |

Private invariants belong to the owner. A public pack cannot invent missing organizational facts. Large source material stays behind locators instead of being inserted wholesale into every prompt.

## Worked route: a missing verification capability

Suppose a host reaches a configured verification checkpoint but lacks a required domain-specific check. The adapter supplies bounded task context and the permitted event. A gap hypothesis identifies the missing verification method; hybrid retrieval finds candidate pack versions. Compatibility and refusal rules narrow that set before reranking. The selected bundle carries the source material, version pin and evidence obligation to the host as data.

The host then decides whether the action is permitted in its environment. After use, the observed result is checked against the obligation and attached to the route trace. An interrupted request, changed configuration or missing authorization stops continuation. If no candidate fits, the route abstains. This is the core systems problem: preserving one chain of identity and authority across retrieval, delivery, action and evidence.

| Decision | Inputs | Output retained for review |
|---|---|---|
| Gap hypothesis | Permitted checkpoint and bounded context | Supported gap or abstention |
| Candidate filtering | Host/model compatibility and refusal rules | Eligible resource versions |
| Selection | Retrieval signals, ranking and bundle budget | Chosen pins and selection rationale |
| Delivery | Compiled lifecycle stage and envelope limits | Host-facing untrusted data |
| Verification | Observed result and source-defined obligation | Trace of evidence, failure or unmet obligation |

## Runtime boundaries and interruption

The local adapter binds explicit tool checkpoints and exact pack versions. It validates returned envelopes, limits content, suppresses duplicate events and cancels late responses after interruption. Changed configuration pins invalidate continuation. The broader companion design expands observation while retaining supported checkpoints for delivery.

Text-pack publication and automatic workflow execution have distinct eligibility paths. Execution eligibility must bind the exact pack, implementation, validator and evidence checker. A pack-authored capability reference is a proposal, not executable authority.

Reviewed landmarks: `PRODUCT.md`, `harness-plans/IMPLEMENTATION-STATUS.md`, `apps/adapter/README.md`, `packages/companion/README.md`, and the Mission Pack publication-gate migration. Application paths are documented for explanation only; no implementation files are included.

## Compact workflow reference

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
