# Runtime Component Architecture & Module Contracts

This document specifies the active browser-side module contracts, persistence schemas, error semantics, and verification matrix for MCSChat's modular ES module runtime under `src/`.

> **Active Runtime Baseline**: Transport connectors (`DirectLineService`, `DirectEngineConnector`, and `LocalRouterConnector` under `src/components/directline/`) share a single DOM-free `EventEmitter` + `MessageEntry` contract; message rendering is unified in `src/ui/messageRenderer.js` alongside high-cohesion turn progress (`src/ui/turnWorkPanel.js`) and Credit breakdown (`src/ui/creditBreakdownModal.js`) submodules; runtime logging is unified in `src/services/simpleLoggingManager.js`, and startup storage hygiene is unified in `src/utils/localStorageProtection.js`. Retired parallel queues (`src/core/messageQueue.js`, `src/components/chat/UnifiedMessageQueue.js`), zero-byte placeholder files, and standalone React/Vite Figma mockup bundles have been removed from `src/` (with design mockups archived under `docs/design-archive/figma-mockup/`).

## Domain Data Structures & Persistence Schema（领域数据结构与持久化 Schema）

Browser runtime state is partitioned across encrypted storage (`SecureStorage`) for credentials and guarded `localStorage` keys for workspace preferences and session metadata:

| Storage Tier | Key / Namespace | Schema Contract & Responsibility |
|---|---|---|
| `SecureStorage` (`src/utils/secureStorage.js`) | `agents` / `{provider}ApiKey` | Stores encrypted agent connection records (`copilot` DirectLine secret, `directengine` parameters + `runtimeMode: 'classic' \| 'new'`, `localrouter` `baseUrl`/`apiKey`/`agentId`, or `website` URLs plus `initParams`) and LLM provider keys via `EncryptionService` (`src/utils/encryption.js`). |
| `localStorage` | `mcschat_sessions` / `homeCardOrder` / `agentStats_{id}` | Persists per-agent conversation session histories (`SessionManager`), custom home-grid card order, and aggregated session/message/duration counters (`HomeController`). |
| `localStorage` | `selectedColorTheme` / `agentChatFontSize` / `companionChatFontSize` | Persists active theme preset, `data-theme-tone` surface contrast mode (`light` vs `dark`), font scaling, streaming animation style, and `zh-CN` / `en-US` locale selection (`AppearanceController`). |
| `localStorage` | `enableLLM` / `speechAutoSpeak` / `speechVoiceInput` | Controls on-demand lazy loading of `AICompanion` and speech subsystems during startup; when all three flags are disabled, `Application` skips companion bundle imports. |
| `localStorage` | `mcschat_logs` | Stores the bounded diagnostic log snapshot (`logs` array up to 500 entries, `timestamp`, `version`) managed by `BaseLoggingManager`. |

## Read & Write Interface Boundaries（只读与写入接口边界）

### 1. Workbench Orchestrator & Domain Controllers (`src/core/`)

- **`Application` (`src/core/application.js`)**: Coordinates startup lifecycle, isomorphic connector routing (`DirectLineService`, `DirectEngineConnector`, and `LocalRouterConnector` via `getConnectorForAgent()`), session lifecycle, and lazy module loading via cached promises (`ensureAICompanion()` and `ensureKnowledgeHub()`).
- **`HomeController` (`src/core/homeController.js`)**: Owns `#homePage`, `#agentSplashOverlay`, and `#agentEditOverlay` DOM mutations across all four agent types (`copilot`, `directengine` with Classic/New Copilot runtime mode, `localrouter` gateway endpoint + API key, and `website`), accessible card edit/delete actions, drag-and-drop card ordering, and embedded web-agent preview extraction.
- **`AppearanceController` (`src/core/appearanceController.js`)**: Owns `#appearanceSidePanel`, theme preset resolution (`THEME_PRESETS`, `resolveThemePreset`), CSS custom property synchronization, and live `i18n` locale updates.
- **`FileUploadController` (`src/core/fileUploadController.js`)**: Enforces the 4 MB per-file ceiling across file-picker, drag-and-drop, and clipboard image paste inputs, escaping file names via `Utils.escapeHtml` before rendering upload previews.
- **`versionRegistry.js` (`src/core/versionRegistry.js`)**: Exposes `APP_VERSION`, `BUILD_DATE`, and `MODULE_VERSIONS` strictly for active runtime modules consumed by `src/ui/aboutSection.js`.

### 2. Primary Message Renderer & Interactive Components (`src/ui/`, `src/components/`)

- **`MessageRenderer` (`src/ui/messageRenderer.js`)**: Single rendering pipeline for user turns, streaming agent chunks (`handleStreamingMessageDirect`, `finalizeStreamingMessage`), complete activities (`renderCompleteMessage`), true content-arrival TTFT (`recordFirstContentToken`), Adaptive Card triggers, inline citation previews, and companion evaluation cards (`renderCompanionMessage`).
- **`TurnWorkPanel` (`src/ui/turnWorkPanel.js`)**: Collapsible per-turn `<details>` panel mounted directly above the assistant bubble; merges reasoning thought transcripts (`mergeReasoningText`) and deduplicates tool/informative execution stages with elapsed timing, auto-collapsing when the first non-empty answer chunk arrives.
- **`CreditBreakdownModal` (`src/ui/creditBreakdownModal.js`)**: Renders per-turn metadata Credit badges, session-header cumulative Credit & delegated identity badges, and an interactive breakdown modal with component share bars, `DOMPurify`-sanitized Markdown + `KaTeX` math formulas, and one-click Markdown copy backed by `src/utils/streamingActivity.js`.
- **`AdaptiveCardModal` (`src/components/AdaptiveCardModal.js`)**: Renders interactive Adaptive Cards 2.9 payloads in an accessible modal dialog and routes submit actions back to the active connector.
- **`UnifiedChat` (`src/components/chat/index.js`, `src/components/chat/ui/UnifiedChat.js`)**: Encapsulates the standalone `<unified-chat>` custom element and its scoped Shadow DOM state utilities (`EventBus`, `StateManager`, `BaseAdapter`).
- **`IconManager` (`src/components/svg-icon-manager/index.js`, `unified-index.js`, `lib/IconLibrary.js`)**: Supplies SVG icons with strict downward dependency isolation—`IconLibrary` holds pure in-memory icon state seeded from `unified-index.js` without upward imports.

### 3. Transport Connectors & Shared Utilities (`src/components/directline/`, `src/services/`, `src/utils/`)

- **`DirectLineService`, `DirectEngineConnector` & `LocalRouterConnector`**: Share `EventEmitter` and `MessageEntry` (`src/components/directline/DirectLineService.js`) alongside pure stream normalization and Credit estimation helpers in `src/utils/streamingActivity.js` and `src/components/directline/StreamAssembler.js`. `DirectEngineConnector` persists MSAL cache in same-origin `localStorage` with `ssoSilent` reuse and switches between Classic (`dataverse-backed`) and New Copilot (`agenticruntime/3p/dataverse-backed`) endpoints; `LocalRouterConnector` consumes local Router `/v1/conversations` REST/SSE streams with zero DOM coupling.
- **`LoggingManager` (`src/services/simpleLoggingManager.js`)**: Provides `debug`, `info`, `warn`, `error`, `getLogs`, `getLogStats`, `clearAllLogs`, and `exportLogs` on top of `BaseLoggingManager`.
- **`LocalStorageProtection` (`src/utils/localStorageProtection.js`) & `Utils` (`src/utils/helpers.js`)**: `LocalStorageProtection.initialize()` runs once in `src/main.js` to purge corrupted sentinel strings (`[object Object]`, `[object Array]`, `undefined`, `null`) and malformed JSON in `aiCompanion` / `knowledge` / `speech` keys while guarding runtime `localStorage.setItem` / `getItem`. Domain consumers read structured JSON via `Utils.safeParseLocalStorage`, sanitize untrusted HTML via `Utils.escapeHtml`, and normalize TTS text via `Utils.cleanTextForSpeech`.
- **`DOMUtils` (`src/utils/domUtils.js`) & `MobileUtils` (`src/utils/mobileUtils.js`)**: Provide null-safe DOM queries, class toggles, and responsive sidebar/panel gesture management across mobile (`<= 768px`) and desktop viewports.

## Error & Fallback Semantics（异常与错误语义）

1. **Corrupted Browser Storage Self-Healing**: Startup corruption scans in `LocalStorageProtection.initialize()` and read-time checks in `Utils.safeParseLocalStorage()` remove malformed keys and return typed fallback values while logging explicit `console.warn` diagnostics, preventing startup crashes.
2. **Optional Subsystem Fault Isolation**: Dynamic import failures in `ensureAICompanion()` or `ensureKnowledgeHub()` reset the cached promise so subsequent user triggers can retry without blocking primary agent chat.
3. **Stream Interruption & Empty-Final Cancellation**: Transport disconnects reject in-flight turn promises and clear typing indicators; empty final activities emit `streamCancelled` so `MessageRenderer` removes transient draft bubbles cleanly.

## Compatibility Migration & Verification Matrix（兼容迁移与测试矩阵）

| Verification Layer | Command / Entry Point | Verified Contract Invariants |
|---|---|---|
| Workspace Hygiene & Storage Guard | `node --test tests/workspaceDeadCodeHygiene.test.mjs` | Asserts zero 0-byte files in `src/`, absence of retired parallel queues/loggers/mockups, `LocalStorageProtection` startup corruption cleanup, and clean `MODULE_VERSIONS` registry. |
| Workbench Orchestration & Lazy Load | `node --test src/core/workbenchOrchestrator.test.mjs src/core/homeAppearance.test.mjs src/core/streamingHubParity.test.mjs` | Verifies controller delegation, zero static startup imports of `AICompanion` / `KnowledgeHub`, Local Router & D2E New Copilot parity, collapsible `TurnWorkPanel`, `CreditBreakdownModal` KaTeX/copy, true TTFT, and untouched standalone test pages. |
| Cross-Module Single Source of Truth | `node --test tests/deduplicationConvergence.test.mjs tests/silentErrorsResilience.test.mjs` | Verifies shared `EventEmitter` dispatch, `Utils.cleanTextForSpeech`, `Utils.escapeHtml` XSS prevention, `BaseLoggingManager` persistence, and structured fallback diagnostics. |
| Layer Isolation & Gateway Suite | `node --test gateway/test/layerIsolation.test.js examples/agent-ux/agent-ux.test.mjs` | Enforces zero upward imports in `IconLibrary` and `gateway/src/shared/streamingActivity.js`, plus deterministic stream assembly across all four agent profiles. |
