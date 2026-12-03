# MCSChat — Custom Agent UX Reference

Build your own Microsoft Copilot Studio chat experience with browser-native JavaScript.
Use the transport and streaming modules in your own UI, or explore the complete
**Copilot Studio Companion** showcase.

[Quick start](docs/en/setup/quick-start.md) · [Reuse guide](docs/en/development/reuse-guide.md) · [中文入门](docs/zh/setup/quick-start.md) · [中文复用指南](docs/zh/development/reuse-guide.md)

## Choose your starting point

| Your goal | Start here |
|-----------|------------|
| Connect your own Agent with a small UI | Choose a [harness × transport example](examples/agent-ux/README.md); each field explains what it means and where to get it |
| Run the complete interface | Follow the startup below, then add your own Agent |
| Build your own chat UX | Read the [reuse map](docs/en/development/reuse-guide.md); start with communication and stream state, not the application controller |
| Inspect streaming behavior | Use the [diagnostic pages](#streaming-diagnostics) after checking their configuration |
| Explore a local server-side D2E integration | See the optional [Router guide](gateway/README.md) |

**Start small:** open the [example launcher](examples/agent-ux/index.html) and select a profile (`?example=standard-dl`, `?example=standard-dte`, `?example=ghcp-dl`, or `?example=ghcp-dte`).
All four connect to your own Agent; there is no simulation mode.
GHCP/DL compatibly supports both incremental streaming (when enabled on the backend) and complete one-shot replies; GHCP/DtE remains
experimental. See the [configuration and copy instructions](examples/agent-ux/README.md).
The repository root still opens the full showcase.

The small examples keep chat on the left and all Agent configuration in a right
sidebar, with field-level setup help and a narrow-screen stacked layout.
Compact 14px main text and 13px help keep the example easy to scan.

## Run the showcase

You need a modern browser, Python 3, and network access for CDN-hosted libraries.
There is **no frontend build, package installation, Node.js server, or Gateway requirement**.

```bash
git clone https://github.com/illusion615/MCSChat.git
cd MCSChat
python3 -m http.server 8000 --bind 127.0.0.1
```

1. Open <http://localhost:8000> to view the Agent Hub.
2. Choose **Add New Agent** → **Copilot Studio Agent (Direct Line)**.
3. Enter a name and your Agent's DirectLine secret, then **Save Agent**.
4. Open the saved Agent card to connect and chat.

Use HTTP, not a double-clicked `file://` page: the frontend uses ES Modules.
Viewing the hub needs no Agent credentials; a live conversation does.
AI Companion model keys are not required for an Agent conversation.
See the [quick start](docs/en/setup/quick-start.md) for prerequisites, D2E, and troubleshooting.

## What to reuse

| Concern | Source | Boundary |
|---------|--------|----------|
| DirectLine communication | [DirectLineService](src/components/directline/DirectLineService.js) | Connection and message events; requires the DirectLine browser SDK |
| Browser D2E communication | [DirectEngineConnector](src/components/directline/DirectEngineConnector.js) | Interactive Entra sign-in and SSE; requires MSAL |
| DirectLine stream state | [StreamAssembler](src/components/directline/StreamAssembler.js) | Normalizes chunks/finals without rendering DOM |
| Activity normalization | [streamingActivity](src/utils/streamingActivity.js) | Shared streaming and New Agent activity helpers |
| Small conversation view | [ConversationView](examples/agent-ux/ConversationView.js) | Left/right bubbles, sanitized Agent Markdown, and unboxed streaming/progress display; uses local marked + DOMPurify |
| Complete UX composition | [application](src/core/application.js) | Showcase reference, not a drop-in chat component |

Read the [reuse guide](docs/en/development/reuse-guide.md) for dependencies,
event handling, incomplete component entry points, and production boundaries.

## Optional showcase capabilities

Multi-Agent management, Adaptive Cards, conversation history, AI Companion analysis,
model registration, speech, Knowledge Hub, and appearance controls demonstrate richer UX.
Configure only the capabilities you want to try. They are optional to use, but the
current showcase does **not** yet isolate every capability from its startup dependencies.

## Streaming diagnostics

The Agent Hub's **Test tools** links open in a new tab:

- [DirectLine streaming test](examples/directline-streaming-test.html): your own DirectLine credentials; includes logs and benchmark controls.
- [D2E streaming test](examples/d2e-streaming-test.html): includes preset tenant/Agent configuration; adapt it before testing your own environment.
- [Router streaming test](http://localhost:8090/prototype): first start the [local Router](gateway/QUICKSTART.md). Open `/prototype` through that service, not the underlying static HTML.

These are debugging tools with different prerequisites, not three mandatory setup steps.

## Before adapting this for production

Browser-entered secrets and locally stored model keys are conveniences for controlled
development, not a production credential boundary. Do not embed long-lived secrets in
distributed frontend code. Plan server-side credential handling and scoped client
tokens where supported. The DirectLine service accepts an explicitly selected secret
or conversation token; the small example can obtain a token from your channel/token-broker URL.

The optional Router is a **loopback-only delegated-user prototype**, not a production
internet gateway or an app-only/S2S implementation.

## Documentation and contribution

- [Documentation home](docs/README.md): recommended English/Chinese reading paths.
- [Communication component reference](src/components/directline/README.md): current transport files and event contracts.
- [Maintainer tracker](docs/iterations/TODO.md): development plans and history; not required reading for reuse.
- [Changelog](CHANGELOG.md) · [Issues](https://github.com/illusion615/MCSChat/issues) · [MIT license](LICENSE)

For contributions, keep the frontend browser-native, preserve transport/UI boundaries,
and validate the affected path. See the reuse guide before choosing a component to extend.
