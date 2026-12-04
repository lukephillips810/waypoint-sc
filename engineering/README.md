# Waypoint routing core

The context-routing pipeline with dependency-injected recall, local provider implementations, schemas and behavioral tests. It selects a bounded bundle or returns an explicit skip, recommendation or abstention.

## Code map and significance

| Section | Classification | What to inspect |
| --- | --- | --- |
| [route](src/router/index.ts) | Orchestration | Parse, classify need, recall, filter, rerank with cancellation, score, assemble and record the decision. |
| [filter](src/router/filter.ts) | Compatibility boundary | Automatic requests require compatible version evidence; explicit discovery has different fallback semantics. |
| [calibrate](src/router/calibrate.ts) | Ranking algorithm | PAVA isotonic mapping, thin-set logistic fitting, uncertainty shrinkage and age adjustments. Final scores remain heuristics. |
| [assemble](src/router/assemble.ts) | Constraint solver | Greedy role-slot allocation, whole-package token budgets, preference tie-breaks and exploration labels. |
| [shared contracts](src/shared/index.ts) | Domain schemas | Versioned packages, mission hooks, capability proposals, context signals, responses and delivery budgets. |
| [semver](src/shared/semver.ts) | Deterministic parser | Supported range grammar and strict versus legacy compatibility behavior. |
| [local providers](src/providers/index.ts) | Test infrastructure | Hashed lexical embeddings, lexical reranking and deterministic stand-ins behind the same interfaces. |
| [pipeline tests](src/router/index.test.ts) and [background tests](src/router/background-safety.test.ts) | Behavioral verification | Timeout cancellation, abstention, quarantine, decision traces and explicit/background differences. |

## Run locally

Node 22.12 or newer:

```sh
cd engineering
npm install
npm test
npm run typecheck
```

Tests inject synthetic candidates and providers; they do not read a database, call an LLM or submit telemetry. Zod is the runtime schema dependency. TypeScript and Vitest are development dependencies.

## Follow one request

`RouterQuery → evaluateContextNeed → recall → hardFilter → rerank → calibrate → assembleBundle → RouterResponse`

`RouterDeps` supplies recall, providers, optional logging, configuration and deterministic IDs/randomness. This keeps the selection logic independent of storage and vendor SDKs. Read `index.test.ts` for complete calls that exercise both successful routes and refusal paths.

The decision trace records each recalled candidate's stage scores and exclusion stage, the selected versions, budget, source signals and timings. A low-scoring bundle is discarded as a whole. Background routing excludes unverified or overdue candidates and abstains when reranking fails; explicit discovery can use a labeled exploration candidate and recall-order fallback.

## Tradeoffs and scope

Greedy role selection is straightforward to explain and audit, but does not find a globally optimal combination. Token estimates use a character heuristic. The built-in version parser supports the documented subset, not every npm semver expression. Ranking scores, default budgets and thresholds require independent outcome evaluation; passing tests does not establish routing uplift.

This is context selection, not authority to invoke a tool. Capability bindings remain proposals, and host execution needs separate authorization. The public [receipt example](../examples/README.md) shows a complementary execution-record boundary.

## Source and adaptations

Extracted from Waypoint's router, shared-contract and provider packages. Package aliases resolve locally; unrelated registry/observer re-exports, application catalog exports and remote-provider resolution were removed. Core routing behavior and original test fixtures are retained. The local judge/generator are deterministic test doubles, not quality evaluators. No hosted adapters, deployment configuration, customer content or private history are included. No additional redistribution license is granted by this package.
