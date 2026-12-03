# Connect your own Agent: harness × transport examples

Four entry URLs share a small conversation UI with Markdown Agent replies. Every public example connects a real
Agent using your configuration. There is no simulation mode or generated fallback.

| Example | Entry | Response behavior |
|---------|-------|-------------------|
| Standard / DirectLine | [index.html](index.html) (`?example=standard-dl`) | Streaming requested; actual delivery depends on Agent/channel |
| Standard / Direct-to-Engine | [index.html](index.html) (`?example=standard-dte`) | Existing delegated `dataverse-backed` integration |
| GHCP / DirectLine | [index.html](index.html) (`?example=ghcp-dl`) | Requests streaming; handles both incremental streaming (when the feature flag is enabled) and complete one-shot replies |
| GHCP / Direct-to-Engine | [index.html](index.html) (`?example=ghcp-dte`) | Experimental delegated `agenticruntime/3p` integration |

GHCP means the Copilot Studio GitHub Copilot harness, not the GitHub Copilot service.
Availability and permissions still depend on your Agent, tenant, and channel.
The earlier blanket GHCP/DL restriction has been removed; the example now connects
through DL and compatibly handles both streaming (when the backend flag is enabled) and complete one-shot replies.

## Run / 运行

From the repository root:

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Open <http://localhost:8000/examples/agent-ux/>, choose an entry, fill your values,
then **Connect to my Agent**. Wait for the greeting or its timeout, then send.
On desktop, chat stays on the left and all profile switches, configuration,
help, Connect, and disconnect controls are in the right sidebar. Both panes
scroll independently; the composer stays visible. On narrow screens the panes
stack, and **Configure Agent** jumps to the configuration panel.
Compact typography uses 14px main/form text, 20/16px headings, and 13px helper
text at the default browser font size; controls retain 44px minimum height.
No build, npm install, Gateway, or analysis model is required.
Connection SDKs load from a CDN only when you connect.

四个入口都用于连接真实 Agent，不提供模拟模式。界面在参数旁说明含义、获取位置和注意事项。
GHCP+DL 同时兼容产品组开启流式开关（增量流式 + thoughts/tools）与未开启（完整一次性回复）两种情况。表单不会保存配置；MSAL 可使用 session storage 缓存登录令牌。
Agent 正文支持 Markdown；用户消息和 thoughts 保持纯文本，不执行其中的 HTML。
本示例不包含 Adaptive Cards、文件、语音或 Companion 分析，也不自动加载图片等媒体。
桌面左侧聊天、右侧统一配置；消息区与配置说明独立滚动，输入区保持可见。
窄屏上下排列，可通过 **Configure Agent** 跳到配置区。查看旧消息时不会被新回复强行拉回底部。
默认字号下，正文与表单为 14px，标题为 20/16px，辅助说明为 13px；控件保留至少 44px 的点击高度。

## DirectLine parameters / DL 参数

Choose one credential source; do not confuse DirectLine credentials with Entra credentials.

| Source / 参数 | Meaning | How to obtain it |
|---------------|---------|------------------|
| Agent token endpoint (recommended) | URL returning a conversation token as `{ "token": "..." }` | Agent > Channels > Mobile app > Token Endpoint > Copy, or obtain the appropriate channel/token-broker URL from the Agent owner if that UI is not exposed |
| Conversation token | Short-lived, conversation-scoped DL token, not an Entra access token | GET your Agent token endpoint or use a trusted server-side token broker |
| Channel secret (local development only) | Long-lived DL channel key, not an Entra client secret | Agent > Settings > Security > Web channel security > Secret 1 or Secret 2 |

The sample makes a GET request to the token endpoint with no ambient cookies.
Copy its whole URL including query parameters; it is **not** the DirectLine
`tokens/generate` URL. The endpoint must allow this page's origin through CORS and
return a non-empty token. Use HTTPS, except local HTTP development endpoints.
Use a fresh token for a new conversation; this example does not operate a token broker.
The DirectLine service uses the global Bot Framework endpoint.

Channel credentials grant channel access, not end-user identity. Production clients
should use scoped tokens from a trusted service, not expose a long-lived secret.
If your harness/channel does not expose the documented menu, obtain the equivalent
connection information from its owner rather than inventing an endpoint.

## Direct-to-Engine parameters / DtE 参数

| Field | Meaning | How to obtain it |
|-------|---------|------------------|
| App Client ID | Public SPA application's ID | Microsoft Entra > App registrations > your app > Overview > Application (client) ID |
| Tenant ID | Directory hosting the application and Agent environment | The same Overview > Directory (tenant) ID |
| Environment ID | Power Platform environment hosting the Agent | Agent > Settings > Advanced > Metadata, or Power Platform admin center > Environments > Details |
| Agent schema name | Internal Agent identifier, including its publisher prefix | Agent > Settings > Advanced > Metadata > Schema name; not the Agent display name |

1. In Entra app Authentication, add the **Single-page application** platform and
   register the exact origin shown in the UI, such as `http://localhost:8000`.
   This connector uses the origin, not the example's full path.
2. API permissions > Add a permission > APIs my organization uses > Power Platform API >
   Delegated permissions > CopilotStudio > `CopilotStudio.Copilots.Invoke`.
   Follow your organization's consent requirements. The requested scope is
   `https://api.powerplatform.com/.default`.
3. Use a work account with permission to invoke the Agent in that environment.
   Application consent alone does not grant environment access. Allow the sign-in popup.
   Do not put an Entra client secret in this browser page.

The profile chooses the runtime route; you do not type endpoint internals.
GHCP DtE remains an experimental integration, not a production API support claim.

## Troubleshooting / 排错

- Token URL fails: check the full channel URL, CORS, network policy, and JSON token response.
- Expired DL token: obtain a fresh conversation token; do not substitute an Entra token.
- Redirect mismatch: register the exact origin, including port; `localhost` and `127.0.0.1` differ.
- 401/403: check channel credentials or delegated account, consent, and Agent access.
- 404: check environment ID, exact schema name, publication, and selected harness.
- If GHCP/DL streaming is not enabled on the backend, it returns complete Agent messages without intermediate chunks.
- New conversation clears the view and disconnects. Existing DtE disconnect does
  not guarantee cancellation of an already-running upstream request.

## Source boundaries and tests / 源码与测试

The public UI uses [app.js](app.js), [ConversationView.js](ConversationView.js), [profiles.js](profiles.js), [liveTransport.js](liveTransport.js),
[index.html](index.html), and [styles.css](styles.css). Copy the relevant
[DirectLine service](../../src/components/directline/DirectLineService.js),
[DtE connector](../../src/components/directline/DirectEngineConnector.js),
[assembler](../../src/components/directline/StreamAssembler.js), and
[activity helpers](../../src/utils/streamingActivity.js), preserving or updating imports.
No full application controller or Companion is imported.

[ConversationView.js](ConversationView.js) owns only message/progress DOM:
`beginTurn(text)`, `handle(event, value)`, `interrupt()`, and `clear()`.
It renders user bubbles on the right and Agent bubbles on the left. Actual chunk
events safely re-render Markdown in the same answer; the receiving cursor/status disappear on completion.
Thought fragments are merged, tool IDs update one row, and progress stays above
the answer as unboxed compact muted text. It collapses once at the first non-empty
body, even if expanded beforehand; later manual disclosure is preserved.
The displayed progress duration is client-observed time until the first answer,
not a backend CPU-time or model-reasoning measurement. No thoughts are invented.
Do not treat a completed response as proof that every reported tool succeeded.

消息采用用户右侧、Agent 左侧的紧凑气泡。真实流式事件安全渲染同一答案的 Markdown，
thoughts 与工具进度位于气泡外，使用紧凑浅色文字，可展开查看；正文首次出现后自动收起。
之后手动展开不会被后续分块反复关闭。失败保留未完成的部分文本。
客户端观察到的耗时不是模型内部计算耗时。
含渲染逻辑的 JavaScript 更新需刷新并重新连接，不能仅通过替换 CSS 应用新逻辑。

Markdown uses the existing local [marked](../../lib/marked.min.js) and
[DOMPurify](../../lib/purify.min.js) scripts loaded before the app. Copy both when
extracting this example. Headings, emphasis, lists, quotes, code, tables, and links
are supported; automatic media, raw styles/forms, and executable HTML are excluded.
Every cumulative/final snapshot is sanitized. Links are inactive until completion,
then safe destinations open with `noopener noreferrer`. Missing libraries and
rendering errors are surfaced rather than silently bypassing sanitization.
For an unfinished fenced code block, only the parser's temporary snapshot is
closed so code remains code while streaming; the original Agent text is unchanged.

[replayTransport.js](replayTransport.js) is **test-only fixture code**, not an
end-user mode and not imported by the public app. It can be omitted when copying the example.

```bash
node --experimental-default-type=module --test examples/agent-ux/agent-ux.test.mjs
```

Node.js 22+ is needed for tests only. Automated fixture/mock checks do not establish
real tenant authentication, permissions, or channel availability.

DOM regression checks use the browser itself without installing a test framework.
In the local example page's developer console:

```javascript
const { runConversationViewChecks } = await import('./ConversationView.browserChecks.js');
runConversationViewChecks(document);
```

These checks use a detached test container, not the current conversation, and
exercise thought merging, keyed tools, final-ID aliases, disclosure, interruption,
late cancelled chunks, safe text, and reset. They do not connect to an Agent or
create a public simulation mode.

References: [DL security and credentials](https://learn.microsoft.com/microsoft-copilot-studio/configure-web-security),
[DL token endpoint](https://learn.microsoft.com/microsoft-copilot-studio/publication-connect-bot-to-custom-application),
[Standard harness metadata and DtE permissions](https://learn.microsoft.com/microsoft-copilot-studio/publication-integrate-web-or-native-app-m365-agents-sdk).

[English reuse guide](../../docs/en/development/reuse-guide.md) · [中文复用指南](../../docs/zh/development/reuse-guide.md)
