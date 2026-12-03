# Reuse the Custom Agent UX patterns

[中文](../../zh/development/reuse-guide.md) · [Quick start](../setup/quick-start.md) · [Project home](../../../README.md)

Start from the concern you need. You do not need to copy the entire Companion,
configure an analysis model, or run the local Router to reuse streaming logic.

Start with the [four harness × transport examples](../../../examples/agent-ux/README.md):
shared text-only UX, real connection forms, and field-level parameter/getting-started help.
The left pane owns conversation/history/composer; the right sidebar owns all
profile configuration. Their scrolling is independent on desktop.

## Choose a reuse boundary

| You want | Start with | What is still your responsibility |
|----------|------------|-----------------------------------|
| Normalize activity payloads | [streamingActivity](../../../src/utils/streamingActivity.js) | Feed activities from your transport; choose what to display |
| Assemble DirectLine streams | [StreamAssembler](../../../src/components/directline/StreamAssembler.js) | Consume its actions in your own renderer |
| Render a small conversation | [ConversationView](../../../examples/agent-ux/ConversationView.js) | Supply normalized events and load local marked/DOMPurify; it owns safe Agent Markdown, bubbles, unboxed progress, and scrolling, not authentication |
| Embed a standalone Web Component | [UnifiedChat](../../../src/components/chat/index.js) | Importing registers `<unified-chat>` with Shadow DOM styles, streaming safe Markdown bubbles, suggested actions, and `attachTransport` connector wiring without bundling auth |
| Connect through DirectLine | [DirectLineService](../../../src/components/directline/DirectLineService.js) | Load the DirectLine SDK, supply development credentials, and wire your UI |
| Connect through browser D2E | [DirectEngineConnector](../../../src/components/directline/DirectEngineConnector.js) | Load MSAL, configure Entra/Agent access, and wire your UI |
| Study the complete UX | [application](../../../src/core/application.js) and [messageRenderer](../../../src/ui/messageRenderer.js) | Treat these as showcase composition, not isolated reusable components |

## Copy the dependency set, not just one file

- `streamingActivity.js` has no imports and no DOM dependency.
- `StreamAssembler.js` imports `streamingActivity.js`; it manages state, not DOM.
- `DirectLineService.js` imports both above and expects the global DirectLine browser SDK.
- `DirectEngineConnector.js` imports activity helpers and `MessageEntry` from
  `DirectLineService.js`, which also brings that module's imports and singleton
  initialization. D2E uses MSAL, not the DirectLine SDK, for its transport.
- The showcase loads pinned browser libraries in [the main HTML](../../../index.html).
  Use those versions as the current reference; review licensing and upgrade compatibility for your application.

Preserve relative paths or update every import when copying modules. No bundler is
required. These source modules are not a published, versioned SDK with a compatibility guarantee.

## Own the UX, subscribe to the transport

The connectors expose `on(event, handler)` and `off(event, handler)`.
See the [component reference](../../../src/components/directline/README.md) for APIs and events.

1. Register status, error, message, and stream handlers before connecting.
2. Drive the connected state from transport events; a DirectLine `connect()` result
   means startup was accepted, not that the network is already online.
3. Update an existing answer on `messageChunk`; its text is the accumulated result,
   not a fragment to blindly append. Reconcile the final `message` with that answer.
4. Keep waiting/progress UI separate from the answer. D2E can additionally emit
   `reasoning` and `toolCall`; whether to display those is your UX decision.
5. Handle `streamCancelled`, errors, and greeting timeout explicitly.
6. Remove your subscriptions and disconnect when your view is disposed.

Keep transport/authentication, stream state, and rendering separate. Render text
safely; if you choose Markdown or Adaptive Cards, add and validate their rendering
dependencies rather than importing the whole showcase.

Do not assume the connectors have identical feature support: D2E file upload is
explicitly unsupported. New Agent D2E requires `runtimeFamily: 'agentic3p'`; the
main Agent form currently does not expose that option.

## Entries not recommended as a starter

- [The full application](../../../src/core/application.js) coordinates multi-agent sessions and shell panels while lazy-loading AI Companion and Knowledge Hub on demand; start from the standalone transport modules above if you only need minimal connectivity.
- [The primary renderer](../../../src/ui/messageRenderer.js) owns streaming Markdown, LaTeX, Adaptive Cards, and side-browser citations for the showcase rather than acting as a zero-dependency SDK; use `ConversationView` for a minimal conversation UI or [`src/components/chat/index.js`](../../../src/components/chat/index.js) for a drop-in `<unified-chat>` custom element.
- [Streaming diagnostics](../../../examples/) include logs, benchmarks, and
  environment-specific configuration. They are useful references, not minimal templates.
- [Archived Figma mockups](../../design-archive/figma-mockup/) are static design references stored outside `src/`,
  not the browser application's runtime or a requirement to adopt React/Vite.

The [lightweight examples](../../../examples/agent-ux/README.md) run independently
of the showcase and connect your own Agent. GHCP/DL requests streaming by default and
compatibly handles both incremental delivery (when enabled on the backend) and complete
one-shot replies; GHCP/DtE remains experimental. Synthetic fixtures are test-only,
not a public mode or proof of live channel support.

## Production boundaries

The DirectLine service defaults to a secret. Use
`new DirectLineService({ credentialType: 'token' })` for a conversation token, and
`enableStreaming: false` for complete-only requests. The lightweight example can
obtain a token from a user-supplied channel/token-broker URL; the service itself
does not operate a token broker. Keep privileged credentials on a trusted server,
use scoped client tokens, and do not substitute an Entra token for a DirectLine token.

Encrypted browser storage is not a server-side secret boundary: this application
stores its encryption key in the same browser storage. Do not distribute provider
keys, commit secrets, or put credentials into shareable URLs.

Browser D2E uses delegated interactive sign-in. The [local Router](../../../gateway/README.md)
is also delegated-user based and loopback-only; it is not production internet
hosting or app-only/S2S support.

## Validate the part you adopt

- With fixtures, exercise first chunks without IDs, cumulative updates, final
  reconciliation, duplicate/late activities, errors, and reset.
- Check keyboard input, waiting state, send availability, and narrow-screen layout.
- Separate deterministic replay checks from live-Agent checks requiring credentials.
- The [example tests](../../../examples/agent-ux/agent-ux.test.mjs) cover deterministic
  replay and profile boundaries. [Gateway tests](../../../gateway/test/) cover the
  separate Router; neither proves your extracted browser UI or live tenant integration.
- Record the files, browser libraries, configuration, and authentication assumptions
  your integration needs. A fork should not need internal iteration history to run.
