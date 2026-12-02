# MCSChat Project Code Statistics

> **Current Repository Baseline:** Active runtime code is organized around modular ES modules under `src/`, modular stylesheets under `css/`, lightweight live-Agent UX examples under `examples/agent-ux/`, and the optional loopback Router under `gateway/`. Earlier monolithic artifacts (`legacy/chat-legacy.js`, `legacy/index-legacy.html`, `styles.css`, `azure-speech-monitor.html`, and the root `tests/` HTML directory) have been retired. See the [Reuse Guide](development/reuse-guide.md) and [Communication Components](../../src/components/directline/README.md) for current module boundaries.

## Active Codebase Breakdown

### Core Runtime & Reusable UX Modules (`src/` & `examples/agent-ux/`)
- **AI Companion & Evaluation:** `src/ai/aiCompanion.js` (8,028 lines), `src/ai/autoQAEngine.js` (1,478 lines), `src/ai/companionSpeechController.js` (1,322 lines), `src/ai/modelRegistry.js` (640 lines)
- **Workbench Orchestration:** `src/core/application.js` (5,149 lines), `src/core/homeController.js` (876 lines), `src/core/appearanceController.js` (627 lines), `src/main.js` (343 lines), `src/core/fileUploadController.js` (261 lines)
- **Rich Message & Citation Rendering:** `src/ui/messageRenderer.js` (3,821 lines), `src/components/AdaptiveCardModal.js`, `src/components/citationPreview/CitationPreviewPanel.js`
- **Transport & Stream Normalization:** `src/utils/streamingActivity.js` (859 lines), `src/components/directline/DirectLineService.js` (825 lines), `src/components/directline/DirectEngineConnector.js` (487 lines), `src/components/directline/StreamAssembler.js` (184 lines)
- **Agent, Session & Speech Services:** `src/services/speechEngine.js` (1,663 lines), `src/managers/agentManager.js` (856 lines), `src/services/knowledgeHub.js` (793 lines), `src/managers/sessionManager.js` (735 lines)
- **Lightweight Agent UX Reference (`examples/agent-ux/`):** `ConversationView.js` (242 lines), `app.js` (189 lines), `liveTransport.js` (119 lines), `profiles.js` (64 lines), plus `agent-ux.test.mjs` (437 lines)

### Modular Stylesheets & Entry Pages
- **Modular Stylesheets (`css/`):** 17 files totaling 10,356 lines across `css/base/`, `css/layout/`, `css/components/`, and `css/responsive/` (replacing the retired single `styles.css` stylesheet)
- **Application & Diagnostic Pages:** `index.html` (1,613 lines), `examples/agent-ux/index.html` (196 lines), `examples/directline-streaming-test.html` (1,363 lines), `examples/d2e-streaming-test.html` (1,907 lines), and `examples/d2e-router-streaming-test.html` (1,817 lines)

### Optional Local Services & Documentation
- **Optional Local D2E Router (`gateway/`):** 58 JavaScript modules and Node.js test files totaling 8,755 lines for loopback-only delegated routing and telemetry
- **Optional Local Dev Helpers:** `chat-server.js` (100 lines) and `ollama-proxy.js` (113 lines); the primary showcase runs directly over `python3 -m http.server` without requiring either script
- **Primary Documentation:** `README.md` (103 lines), `CHANGELOG.md` (726 lines), `TODO.md` (192 lines), `docs/README.md`, and bilingual guides under `docs/en/` and `docs/zh/`

---

## Historical Snapshot Archive (August 6, 2025)

The metrics below preserve the original August 6, 2025 baseline (50,866 lines across 78 files) recorded prior to modular CSS extraction, legacy directory retirement, controller decomposition, and the addition of `examples/agent-ux/` and `gateway/`.

### Summary Statistics (2025-08-06 Snapshot)

- **Total Files:** 78
- **Total Lines:** 50,866
- **Source Code Lines:** 42,450 (83.4%)
- **Documentation Lines:** 8,416 (16.6%)

| Language/Type | Files | Lines | Percentage | Average Lines/File |
|---------------|-------|-------|------------|-------------------|
| JavaScript    | 27    | 27,300| 53.7%      | 1,011            |
| CSS           | 1     | 8,273 | 16.3%      | 8,273            |
| HTML          | 23    | 6,858 | 13.5%      | 298              |
| Markdown      | 25    | 8,416 | 16.6%      | 337              |
| JSON          | 2     | 19    | 0.04%      | 10               |

### File Size Distribution (2025-08-06 Snapshot)
- **Large Files (>2000 lines):** 5 files — 26,099 lines (51.3%)
- **Medium Files (500–2000 lines):** 12 files — 13,847 lines (27.2%)
- **Small Files (<500 lines):** 61 files — 10,920 lines (21.5%)

### Technology Stack & Architecture Notes
- **Frontend Runtime:** Browser-native ES Modules (`src/`), modular CSS3 (`css/`), and semantic HTML5 without a mandatory frontend bundler
- **Optional Tooling & Tests:** Node.js 22+ built-in test runner (`node --test`) for deterministic transport, controller, and Router verification
