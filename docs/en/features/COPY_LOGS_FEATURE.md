# Diagnostic Log Management & Clipboard Export Specification

This specification defines the active diagnostic logging and clipboard export behavior across MCSChat's primary workbench and standalone streaming diagnostic pages.

## Product Goals & Scope Boundaries（产品目标与范围边界）

Diagnostic logging captures client-side runtime events—covering DirectLine transport handshakes, D2E streaming frames, speech synthesis transitions, session updates, and UI actions—within an in-memory ring buffer backed by `localStorage` (`mcschat_logs`).

Scope boundaries:

1. **Single Runtime Logging Manager**: The workbench standardizes on `src/services/simpleLoggingManager.js` (`BaseLoggingManager` and its default `LoggingManager` export) as the sole runtime logger. Unreferenced parallel logging managers and zero-byte UI shells have been retired from `src/`.
2. **Client-Local Persistence Only**: Diagnostic logs remain in browser memory and `localStorage` (capped at 1,000 in-memory entries and 500 persisted entries) until the developer explicitly copies or exports them as JSON. No diagnostic telemetry is transmitted to external servers.
3. **Standalone Diagnostic Page Parity & Zero-Regression Boundary**: Standalone streaming test harnesses under `examples/` (`directline-streaming-test.html`, `d2e-streaming-test.html`, and `d2e-router-streaming-test.html`) expose one-click clipboard copy, raw SSE trace export, and log-clear controls in their floating debug headers while remaining untouched as self-contained external communication prototypes; the primary Agent Hub workbench shares the same underlying `src/utils/streamingActivity.js` reducers and clipboard copy fallback in its interactive Credit breakdown modal without mutating the standalone test pages.

## Core User Roles & Journeys（核心用户角色与旅程）

| Role | Primary Goal | Typical Journey |
|---|---|---|
| Agent Developer | Capture connection and streaming diagnostics for bug reports | Open a streaming diagnostic page or the workbench log panel, filter entries by category or severity, and copy or export the formatted trace with environment context. |
| QA Reviewer | Compare protocol timing and error recovery across runs | Trigger a conversation turn, inspect structured category prefixes (`[DIRECTLINE]`, `[SPEECH]`, `[AI]`, `[UI]`), copy the full trace to clipboard, and clear the buffer before the next test case. |

## Persistent Domain Capability Map（持久领域能力地图）

### 1. Structured Ring-Buffer Logging (`src/services/simpleLoggingManager.js`)

- **Normalized Categories and Severity Levels**: Every entry normalizes its category (`speech`, `ai`, `directline`, `session`, `ui`, `worker`, `system`) and level (`debug`, `info`, `warn`, `error`), attaching an ISO-8601 timestamp, unique log ID, metadata object, and serialized `Error` stack when present.
- **Bounded Persistence**: `BaseLoggingManager` retains up to 1,000 recent entries in memory and periodically persists the latest 500 entries under `mcschat_logs` in `localStorage`.

### 2. Log Filtering, Export, and Clipboard Copy

- **Multi-Dimensional Filtering**: `getLogs({ level, category, search, timeLimit })` filters buffered entries by severity, subsystem category, case-insensitive keyword match, and timestamp cutoff.
- **JSON File Export**: `exportLogs()` serializes the active log buffer as formatted JSON (`mcschat-logs-<timestamp>.json`) via a temporary Blob download link and revokes the object URL immediately after download.
- **Diagnostic Header Copy Controls**: Streaming diagnostic pages group `Copy` and `Clear` controls inside `.logs-controls`:

```html
<div class="logs-header">
    <span>Debug Logs</span>
    <div class="logs-controls">
        <button class="btn btn-info" id="copyLogsBtn">Copy</button>
        <button class="btn btn-error" id="clearLogsBtn">Clear</button>
    </div>
</div>
```

- **Clipboard API with Legacy Fallback**: Clicking `Copy` in diagnostic log headers or `Copy Markdown` in the workbench Credit breakdown modal (`src/ui/creditBreakdownModal.js`) writes to `navigator.clipboard.writeText()` in secure contexts (`https:` or `localhost` / `127.0.0.1`), and falls back to a hidden `<textarea>` with `document.execCommand('copy')` when the async Clipboard API is unavailable. Controls briefly lock during copy feedback to prevent duplicate triggers.
