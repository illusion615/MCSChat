# 复用 Custom Agent UX 模式

[English](../../en/development/reuse-guide.md) · [快速开始](../setup/quick-start.md) · [项目主页](../../../README.md)

先选择需要复用的职责，不必复制整套 Companion、配置分析模型或运行 Router，才能使用流式处理逻辑。

可先从[四类 harness × 传输方式示例](../../../examples/agent-ux/README.md)开始：
共享纯文本 UX、真实连接表单，以及各参数的含义和获取方式说明。
左侧负责消息、历史和输入，右侧统一配置各类型 Agent；桌面两侧独立滚动。

## 选择复用边界

| 目标 | 推荐入口 | 仍需自己负责 |
|------|----------|--------------|
| 规范化 Activity 数据 | [streamingActivity](../../../src/utils/streamingActivity.js) | 从传输层提供 Activity，并决定展示内容 |
| 归并 DirectLine 流 | [StreamAssembler](../../../src/components/directline/StreamAssembler.js) | 在自己的渲染器中消费归并动作 |
| 渲染轻量对话 | [ConversationView](../../../examples/agent-ux/ConversationView.js) | 提供规范化事件并加载本地 marked/DOMPurify；负责安全 Markdown、左右气泡、无气泡进度与滚动，不负责认证 |
| 嵌入独立 Web Component 聊天框 | [UnifiedChat](../../../src/components/chat/index.js) | 导入后自动注册 `<unified-chat>` 自定义元素，内置 Shadow DOM 样式、流式安全 Markdown 气泡、建议按钮与 `attachTransport` 连接器绑定，不内置凭据管理 |
| 通过 DirectLine 连接 | [DirectLineService](../../../src/components/directline/DirectLineService.js) | 加载 DirectLine SDK、提供开发凭据、连接自己的 UI |
| 浏览器 D2E 连接 | [DirectEngineConnector](../../../src/components/directline/DirectEngineConnector.js) | 加载 MSAL，配置 Entra/Agent 访问权限并连接 UI |
| 学习完整交互组合 | [application](../../../src/core/application.js) 和 [messageRenderer](../../../src/ui/messageRenderer.js) | 当作 showcase 组合参考，不当作已独立解耦的组件 |

## 复制依赖集合，而非只复制一个文件

- `streamingActivity.js` 没有 import，也不依赖 DOM。
- `StreamAssembler.js` 导入 `streamingActivity.js`，管理状态，不操作 DOM。
- `DirectLineService.js` 导入上述两个模块，并依赖全局 DirectLine 浏览器 SDK。
- `DirectEngineConnector.js` 导入 Activity 工具和 `DirectLineService.js` 内的
  `MessageEntry`，因此也会加载该模块的依赖并触发其单例初始化；D2E 传输本身使用 MSAL，而非 DirectLine SDK。
- [主 HTML](../../../index.html) 中固定版本的浏览器库可作为当前参考；
  实际采用时需检查许可证和升级兼容性。

复制时保留相对目录，或同步更新所有 import。不需要 bundler，
但这些源码不是已经发布、承诺版本兼容的 SDK。

## UI 自己掌控，通过事件订阅传输层

连接器提供 `on(event, handler)` 和 `off(event, handler)`。
具体 API、事件见[组件参考](../../../src/components/directline/README.md)。

1. 连接前注册状态、错误、消息和流式事件。
2. 以传输层事件驱动连接状态；DirectLine 的 `connect()` 返回成功代表启动请求被接受，不等于网络已连接。
3. `messageChunk` 更新已有答案，文本是累计结果，不应当作片段直接追加；最终 `message` 需与已有答案归并。
4. 等待/进度区域与答案区域分离。D2E 还可发出 `reasoning`、`toolCall`，是否展示由自己的 UX 决定。
5. 明确处理 `streamCancelled`、错误和欢迎消息超时。
6. 页面组件销毁时移除自己的订阅并断开连接。

传输/认证、流状态和渲染应保持职责分离。安全展示文本；
如需 Markdown 或 Adaptive Cards，单独接入并验证对应渲染依赖，而非导入完整 showcase。

不要假定两个连接器的能力完全相同：D2E 明确不支持文件上传。
New Agent D2E 需要 `runtimeFamily: 'agentic3p'`，主页 Agent 表单尚未暴露该配置。

## 暂不推荐作为起点的入口

- [完整应用](../../../src/core/application.js)在启用智能体配置、会话管理与侧栏壳层的同时，按需动态加载 AI Companion 与知识库子系统；若仅需最小通信或渲染逻辑，仍应优先采用上方独立模块。
- [主消息渲染器](../../../src/ui/messageRenderer.js)承担完整展示界面的流式 Markdown、LaTeX、Adaptive Cards 与引用侧栏渲染，并非零依赖的独立 SDK；轻量纯文本场景请参考 `ConversationView`，独立 Shadow DOM 自定义元素嵌入请使用 [`src/components/chat/index.js`](../../../src/components/chat/index.js)。
- [流式测试页](../../../examples/)包含日志、benchmark 和特定环境配置，适合诊断，不是最小模板。
- [Figma 设计稿归档](../../design-archive/figma-mockup/)是静态设计参考资料，已迁出运行源码目录，不是主应用运行依赖，
  也不代表复用项目必须采用 React/Vite。

[轻量示例](../../../examples/agent-ux/README.md)独立于 showcase 运行，连接自己的真实 Agent。
GHCP/DL 默认请求流式输出，同时兼容后端开启增量流式与返回完整一次性回复两种情况；GHCP/DtE 为实验性接入。合成 fixture 仅用于测试，
不是公开模式，也不代表已验证真实通道支持。

## 生产边界

DirectLine 服务默认使用 secret；会话 token 应通过
`new DirectLineService({ credentialType: 'token' })` 显式选择，
`enableStreaming: false` 用于不请求流式输出。轻量示例可从用户提供的通道/token-broker URL
获取会话 token，但服务自身不是 token broker。公开部署仍需在可信服务端管理特权凭据，
使用有范围限制的客户端 token；不能将 Entra access token 当作 DirectLine token。

浏览器加密存储不是服务端密钥边界：应用的加密密钥也保存在同一浏览器存储中。
不要向用户分发服务商密钥、提交 secret，或将凭据放入可分享 URL。

浏览器 D2E 使用委派用户交互式登录。[本地 Router](../../../gateway/README.md)
同样基于委派用户且只面向 loopback，不代表支持生产互联网托管或 app-only/S2S。

## 验证自己采用的部分

- 用 fixture 覆盖首块无 ID、累计更新、最终结果归并、重复/迟到 Activity、错误和重置。
- 检查键盘输入、等待状态、发送按钮可用性及窄屏布局。
- 将确定性的回放检查与需要凭据的真实 Agent 检查分开。
- [示例测试](../../../examples/agent-ux/agent-ux.test.mjs)覆盖确定性回放与 profile 边界；
  [Gateway tests](../../../gateway/test/)覆盖独立 Router，二者都不能代替自己的浏览器 UI 或真实租户验证。
- 列清需要的文件、浏览器库、配置和认证假设，让 fork 的用户不必先读内部迭代记录。
