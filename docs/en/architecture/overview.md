# System Architecture Overview

MCSChat combines a zero-build browser module workbench, three isomorphic agent transport connectors, an on-demand AI evaluation subsystem, and an optional loopback delegated Router service. File-level module signatures, method contracts, and storage schemas are specified in [Runtime Component Architecture & Module Contracts](components.md).

## Problem Statement & Architectural Boundaries（问题诊断与演进边界）

Supporting classic Bot Framework channels alongside modern Copilot Studio streaming agents introduces three structural tensions:

1. **Transport Diversity Without Controller Branching**: Agents can connect through DirectLine WebSockets, browser-interactive Direct-to-Engine (D2E) server-sent events in either Classic or New Copilot mode, or a loopback delegated Router gateway. Scattering protocol conditionals across UI controllers causes behavioral drift between the main Agent Hub and standalone diagnostic pages.
2. **Structured Reasoning & Real-Time Cost Visibility**: New Copilot agents emit incremental reasoning summaries and tool-call lifecycle stages before or alongside answer tokens, while Classic D2E streams omit backend orchestration traces. The workbench must surface collapsible reasoning and tool progress above the answer bubble, measure Time-To-First-Token strictly on non-empty answer arrival, and distinguish full-trace Credit estimates from observable lower bounds.
3. **Startup Lean Path & Loopback Credential Isolation**: Developers testing basic agent conversations should not pay bundle parse costs for optional evaluation or document gallery features, and delegated enterprise tokens inside the local Router must never leak to third-party callers or non-loopback network interfaces.

## Conceptual Model & Core Contracts（概念模型与核心契约）

- **Isomorphic Transport Event Envelope**: DirectLine, browser D2E, and local Router connectors inherit from the same DOM-free event emitter base and emit standardized message entries alongside normalized reasoning, tool-call, informative stage, streaming chunk, completion, cancellation, and identity-change signals.
- **Single Canvas Turn Lifecycle**: Each conversation turn pairs a collapsible reasoning and tool progress panel above the assistant bubble with incremental Markdown and math rendering in the primary message view, accompanied by per-turn and cumulative session Credit badges.
- **Pure Streaming & Credit Single Source of Truth**: A pure, zero-DOM streaming reduction and Credit estimation engine owns deterministic text merging, reasoning transcript deduplication, and backtested Standard vs. Harness Credit formulas shared across the main workbench and standalone verification prototypes.
- **Loopback Delegated Gateway**: The local Router binds exclusively to the loopback interface, sealing delegated token caches with authenticated encryption and serializing per-conversation turns behind optimistic file locks.

## Existing C4 Component Evolution Mapping（既有 C4 持久组件演进映射）

All capabilities evolve inside registered persistent architecture components without introducing untracked orphan modules:

| Persistent Component ID | Architectural Role | Evolution Mapping & Boundary |
|---|---|---|
| `workbench-orchestrator` | Multi-Agent & Session Orchestrator | Routes turns across DirectLine, D2E, and local Router connectors without transport-specific UI conditionals; coordinates Home, Appearance, and File Upload domain controllers while lazy-loading optional subsystems. |
| `companion-shell-ui` | Agent Hub & Navigation Shell | Hosts the four-type Agent Hub configuration dialog, responsive workspace navigation bar, header identity pill, and session Credit trigger. |
| `rich-message-renderer` | Rich Message & Turn Observability View | Unifies assistant/companion Markdown rendering with high-cohesion submodules for collapsible reasoning/tool progress, true content-arrival TTFT, and interactive Credit formula popovers. |
| `directline-transport` / `browser-d2e-connector` | Isomorphic Browser Transport Connectors | Shares a common event emitter and message entry model across DirectLine, browser D2E (Classic and New Copilot modes with silent same-origin SSO), and local Router REST/SSE transport. |
| `streaming-state-engine` | Pure Stream & Credit State Engine | Maintains pure stream assembly, thought/tool extraction, and turn/session Credit estimation formulas decoupled from DOM and cross-process boundaries. |
| `ai-companion-qa-engine` / `speech-knowledge-services` | On-Demand Evaluation, Speech & Knowledge | Isolates thinking simulation, heuristic/LLM KPI scoring, multi-persona AutoQA, speech synthesis queues, and local PDF gallery behind cached dynamic imports. |
| `browser-encrypted-storage` | Encrypted Storage & Shared Utilities | Provides AES-GCM credential storage, startup local-storage corruption guards, HTML entity escaping, TTS text cleaning, bilingual i18n, and downward-isolated SVG icon seeding. |
| `d2e-router-http-gateway` / `router-turn-lifecycle-core` | Loopback Router Gateway & Turn Reducer | Mediates enterprise PKCE delegated auth, per-conversation turn locks, sanitized `/v1` SSE streams, admin observability, and daily NDJSON evidence retention. |

## Architectural Invariants（架构级守恒不变量）

1. **Unidirectional Layering & Zero Upward Imports**: Pure utilities, stream reducers, gateway shared primitives, and in-memory icon stores never import upward into UI views, orchestrators, or cross-process browser/gateway directories.
2. **Single Source of Truth Across Transports**: Stream chunk merging, reasoning transcript reduction, Credit estimation, HTML escaping, and speech text cleaning each reside in one authoritative pure implementation reused across connectors and views.
3. **DOM Sanitization & Observable Fallbacks**: Untrusted model text, reasoning summaries, filenames, and Credit explanations pass through `textContent`, entity escaping, or HTML sanitization before DOM insertion, while math formulas render into isolated placeholders after sanitization; storage and network fallbacks emit structured diagnostics rather than swallowing exceptions silently.
4. **Zero Standalone Prototype Drift & Loopback Isolation**: The three standalone streaming benchmark pages remain untouched as lightweight external communication references, and local development servers plus the delegated Router bind strictly to `127.0.0.1` without logging raw credentials.

## Cross-Component Runtime Sequence（跨角色运行时交互时序）

```mermaid
sequenceDiagram
    actor Dev as Developer / QA
    participant Hub as Workbench Orchestrator & Shell
    participant Tx as Isomorphic Connector (DL / D2E / Router)
    participant Pure as Pure Stream & Credit Engine
    participant UI as Turn Progress + Message View + Credit Modal

    Dev->>Hub: Select agent card & send prompt
    Hub->>UI: Start response timer & open collapsible turn work panel
    Hub->>Tx: Dispatch turn over active connector
    loop Streaming SSE / WebSocket frames
        Tx->>Pure: Extract stream metadata, thoughts, tool stages & snapshots
        Pure-->>Tx: Normalized deltas & stage events
        Tx-->>Hub: Emit reasoning, toolCall, informative, or messageChunk
        Hub->>UI: Update reasoning/tool stages; on first non-empty text record TTFT & collapse panel
    end
    Tx-->>Hub: Emit finalized message entry
    Hub->>Pure: Compute turn & cumulative session Credit estimate
    Hub->>UI: Render final Markdown/math, TTFT, and clickable Est. Credit badge
```

## Milestone Slicing & Contract-First Governance（里程碑拆卡与 LLD 契约先行规约）

1. **Contract-First Shared Primitives**: Any evolution to transport events, stream assembly actions, or Credit formulas is specified first in the module contract document before parallel UI or gateway consumers wire into it.
2. **Vertical Domain Slicing**: Features slice cleanly across reusable transports/samples, workbench views, on-demand companion/speech services, and the loopback Router, extracting focused submodules whenever shared files approach size guardrails.
3. **Deterministic Dual-Gate Handoff**: Every slice verifies targeted behavioral unit tests, static security/layer invariants, and prose quality audits before handing off to independent multi-viewport visual QA.
