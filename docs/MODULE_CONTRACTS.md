# MCSChat 模块与接口契约（详细设计）

本文档定义 MCSChat 当前生效的核心模块职责、跨组件调用契约、浏览器持久化结构与异常降级语义。

## 领域数据结构与持久化 Schema

浏览器侧状态分别存放于加密键值库与普通本地键值库，网关侧状态存放于本机原子状态目录：

| 存储位置 | 键名或路径 | 结构契约与用途 |
|---|---|---|
| 浏览器加密存储 | `agents` / `{provider}ApiKey` | 保存四类智能体配置字典（DirectLine 通道凭据、直连四元组与 `runtimeMode` 经典/新一代运行模式、本地路由网关 `baseUrl`/`apiKey`/`agentId`、嵌入网页地址及初始化参数列表）与各评测模型访问密钥。 |
| 浏览器本地存储 | `homeCardOrder` / `agentStats_{id}` | 记录智能体主页卡片自定义排序数组，以及单智能体的累计会话数、消息数、总交互时长与最近活跃时间戳。 |
| 浏览器本地存储 | `selectedColorTheme` / `agentChatFontSize` / `companionChatFontSize` | 保存当前激活的主题标识、智能体与伴侣消息字号数值，以及用户消息显隐、指标显隐、侧栏自动折叠和界面语种。 |
| 浏览器本地存储 | `enableLLM` / `speechVoiceInput` / `speechAutoSpeak` | `enableLLM` 与 `speechVoiceInput` 控制启动阶段是否按需加载伴侣分析或语音输入控制器；`speechAutoSpeak` 由轻量语音队列与主消息渲染器直接消费，无需拉取伴侣模块。 |
| 浏览器本地存储 | `aiCompanion_registeredModels` / `knowledgeHub_documents` | 分别记录已注册大模型元数据列表（含连接测速指标）与本地知识库文档分页解析缓存。 |
| 本机网关状态目录 | `gateway/.local-state/` | 以认证加密文件保存委派令牌缓存，以原子写文件维护外部会话映射，并按自然日追加脱敏事件流审计记录。 |

标准流式消息条目在连接器与主消息渲染器之间共享统一字段结构：包含稳定消息标识 `id`、发送方描述 `from`、累计文本 `text`、附件列表 `attachments`、建议操作 `suggestedActions` 以及标记是否经历原生流式分块的 `meta.wasStreamed`。

## 只读与写入接口边界

### 1. 工作台编排器与子域控制器（`src/core/`）

主控制器 `Application` 仅保留核心生命周期、连接器事件编排、会话路由与分析标签页切换，其余交互子域通过显式组合直接调用 `this.homeController`、`this.appearanceController` 与 `this.fileUploadController`（不保留无外部调用者的单行透传包装方法），并对可选重型服务执行缓存式动态导入：

- **`Application.ensureAICompanion()` / `Application.ensureKnowledgeHub()`**：唯一合法的可选能力按需加载入口，内部缓存同一个异步加载承诺，确保并发点击设置面板、开启伴侣开关或打开知识库弹窗时只触发一次模块下载与初始化。
- **`HomeController`（`src/core/homeController.js`）与统一壳层导航分发（`src/main.js` · `Application.attachNavigationActionListeners`）**：`HomeController` 独占读写 `#homePage`、`#agentSplashOverlay` 与 `#agentEditOverlay` 视图状态，负责卡片统计聚合、默认可见且具备双语无障碍标签与键盘激活能力的卡片编辑/删除操作按钮、拖拽排序写入、网页型智能体沙箱内嵌、连接握手过渡动画及跨终端同步的返回主页确认流（`requestBackToHome`）。`src/main.js` 通过 `NAV_ACTION_ICONS` 一次性为桌面侧栏、窄屏主页工具条与移动端会话顶栏的 `[data-nav-action]` 按钮注入图标，主控制器与外观控制器按 `data-nav-action` 统一绑定返回主页、外观、文档、知识库和设置动作，并在打开浮层面板前由 `MobileUtils.forceCloseDrawers()` 收起移动端抽屉；样式层通过 `--shell-sidebar-offset` 与 `--z-home-page` / `--z-appearance-panel` / `--z-modal` 层级令牌统一约束各断点边距与面板叠放次序。
- **`AppearanceController`（`src/core/appearanceController.js`）**：集中管理 `#appearanceSidePanel` 全部控件事件、跨壳层 `[data-nav-action="appearance"]` 激活态同步与 `Escape` 关闭交互、八套主题预设（通过 `THEME_PRESETS` 与 `resolveThemePreset` 同步 `--theme-background` 及 `data-theme-tone` 亮/暗表面前景色契约）、主页自定义头图与文案、字号样式变量同步以及中英文切换后的视图重绘。
- **`FileUploadController`（`src/core/fileUploadController.js`）**：封装附件选择、聊天窗拖拽投放、剪贴板图像提取、单文件 4 MB 体积门禁、待发预览列表及带进度回调的多部分表单上传。

### 2. 单一主消息渲染器与流式进度/额度视图子模块（`src/ui/`）

历史过渡期的多套兼容渲染器与迁移桥接层已全部退役，`MessageRenderer` 单例协同高内聚子模块 `TurnWorkPanel` 与 `CreditBreakdownModal` 构成工作台消息视图出口：

- **`renderCompleteMessage(activity)` / `recordFirstContentToken()`**：按序入队渲染完整智能体或用户消息，统一完成公式占位保护、Markdown 解析、安全清洗、自适应卡片挂载、内联引用高亮及响应耗时徽标展示；首字响应时间（TTFT）忽略空内容 `typing` 与进度帧，仅在首个非空正文分块或完整正文到达时记录真实延迟。
- **`handleStreamingMessageDirect(entry)` / `finalizeStreamingMessage(activity)`**：消费连接器发出的累计流式分块并复用同一气泡节点，终态到达时原位补齐附件、建议操作、真实 TTFT 与单轮额度预估徽标，杜绝流式转终态重复生成气泡。
- **`TurnWorkPanel`（`src/ui/turnWorkPanel.js`）**：按对话轮次在回复气泡正上方挂载 `<details class="turn-work-panel">`，直接复用 `streamingActivity.js` 的 `mergeReasoningText` 增量归并思考推理摘要，按工具调用标识去重聚合阶段状态与秒级耗时，全程以 `textContent` 安全写入并在首个非空正文到达或轮次收尾时自动折叠归档。
- **`CreditBreakdownModal`（`src/ui/creditBreakdownModal.js`）**：直接复用 `estimateTurnCredits`、`summarizeConversationCredits`、`buildCreditExplanationMarkdown` 与 `buildConversationCreditExplanationMarkdown` 唯一真源，在单轮消息元信息栏与会话顶栏同步渲染实时额度徽章（区分 `M2-Harness` 完整轨迹与 `M1-Standard` 客户端可观测下界）及当前委派身份胶囊；点击徽章打开包含彩色要素占比条、`DOMPurify` 清洗 Markdown 与 `KaTeX` 数学公式排版的明细弹窗，并提供防连点的一键复制明细按钮。
- **`renderCompanionMessage(sender, content, options)`**：供伴侣分析、知识基准对比与自动质检报告直接调用的标准渲染入口，自动注入伴侣身份标识与来源徽标，无需额外维护独立聊天渲染管线。
- **无伴侣依赖的消息朗读直连（`_ensureSpeechEngine` / `startSpeechWithCompleteContent`）**：消息气泡旁的标准/进度条朗读按钮与流式自动播报直接动态导入 `speechEngine` 与 `speechQueueManager` 执行播报与中断回收，彻底移除对 `aiCompanion.js` 的反向导入。
- **独立自定义聊天组件（`src/components/chat/index.js`）**：面向外部页面嵌入场景注册 `<unified-chat>` Web Component（`UnifiedChat` + `ui/MessageRenderer.js` + `styles/component.css`）。内部复用与轻量会话视图一致的 `markdownSnapshot` 未闭合代码块快照规则、安全协议白名单（流式阶段禁用未完成链接、终态外链强制追加 `rel="noopener noreferrer"`）、`marked` + `DOMPurify` 清洗管线及零依赖实体转义回退；对外提供 `beginAssistantStream` 流式控制器、`attachTransport(connector)` 归一化事件绑定以及 `user:send`、`ui:suggestionClicked`、`ui:copy`、`ui:speak`、`ui:search` 穿透 Shadow DOM 的标准自定义事件。

### 3. 伴侣分析、语音控制与基础工具底座（`src/ai/`、`src/services/`、`src/utils/`）

- **`AICompanion`（`src/ai/aiCompanion.js`）**：收敛为轻量协调门面（含面板状态同步、统一多厂商请求配置 `_buildProviderConfig`、流式消费 `_consumeSSEChatStream`、通知管理、会话标题提炼与精简控制台兼容入口 `window.aiCompanionDebug`），不再保留转发至子模块的无调用透传空壳；构造函数不在模块导入阶段抢跑语音初始化，`initialize()` 通过幂等守卫完成面板与语音就绪。
- **`CompanionThinkingController`（`src/ai/companionThinkingController.js`）与 `CompanionKPIService`（`src/ai/companionKPIService.js`）**：前者独占等待期上下文思考提示生成、主画布单一思考气泡挂载（`_ensureMainChatThinkingContainer`）、流式收尾结论合成及低价值泛化短答过滤；后者独占双阶段启发式与大模型节流评分、响应耗时效率计算、基准对比流式评测（`_streamEvaluationPrompt`）及评分详情弹窗渲染。两者统一复用 `Utils.escapeHtml` 转义不可信文本。
- **`SpeechEngine`（`src/services/speechEngine.js`）、`CompanionSpeechController`（`src/ai/companionSpeechController.js`）与 `Utils` 纯函数底座（`src/utils/helpers.js`）**：`SpeechEngine.initialize()` 具备幂等承诺缓存并自动合并持久化语音配置，直接支撑主画布无伴侣朗读；`CompanionSpeechController` 聚焦设置面板语音控件绑定与麦克风语音输入；`Utils.cleanTextForSpeech(text, { stripHtmlTags })` 与 `Utils.escapeHtml(unsafe)` 作为全仓唯一权威纯函数供各层共享。
- **`BaseLoggingManager` 与 `LoggingManager`（`src/services/simpleLoggingManager.js`）**：作为工作台唯一运行态日志管理器，统一承载日志级别与分类归一化、环形缓冲区截断、浏览器本地存储读写、错误序列化、状态自检与日志导出，已清退零引用的平行高级日志脚本与空壳日志视图。
- **`LocalStorageProtection`（`src/utils/localStorageProtection.js`）**：作为应用启动期唯一本地存储防损坏守卫，在 `src/main.js` 初始化阶段一次性清扫 `[object Object]`、`undefined` 及伴侣/知识库/语音命名空间下的损坏键值，拦截运行期非法字符串写入，并与按需读取端的 `Utils.safeParseLocalStorage` 协同消除多套重复存储校验脚本。
- **`ModelRegistry` 与 `AutoQAEngine`**：分别管理多厂商评测模型的增删改查、词元计量，以及多性格多维度自动质检轮次状态机。

### 4. 三通道同构浏览器连接器与分层共享原语（`src/components/directline/` · `gateway/src/shared/` · `src/components/svg-icon-manager/`）

`DirectLineService` 导出共享 `EventEmitter` 基类与 `MessageEntry` 模型，`DirectEngineConnector` 与 `LocalRouterConnector`（`src/components/directline/LocalRouterConnector.js`）均直接继承 `EventEmitter` 并复用 `_emitActivityMetadataEvents(activity, stream)` 与 `_dispatchNonStreamingActivity(activity)`，对外暴露完全同构的无 DOM 事件订阅契约（`statusChange`、`identityChange`、`activity`、`typing`、`informative`、`reasoning`、`toolCall`、`messageChunk`、`streamCancelled`、`message`、`greeting`、`greetingTimeout`、`error`）：

- **`DirectEngineConnector`**：根据 `runtimeMode: 'classic' | 'new'` 自动切换 `dataverse-backed`（`2022-03-01-preview`）与 `agenticruntime/3p/dataverse-backed`（`api-version=1`）端点，MSAL 缓存落于同源 `localStorage` 并优先通过 `ssoSilent` / `acquireTokenSilent` 免弹窗复用登录态，向顶栏同步当前登录用户身份。
- **`LocalRouterConnector`**：对接本机路由网关 `/v1/conversations` 与 `/v1/conversations/:id/turns` SSE 流（支持 `Bearer` 访问凭据或同源回环 `/local/bootstrap` 会话），将网关输出的 `stage`、`answer`、`final` 归约事件无损映射为统一 `MessageEntry` 流式分片与工具阶段信号，并在断开连接时主动发送 `DELETE /v1/conversations/:id` 回收会话。
- **无分支统一路由**：上层控制器通过 `getConnectorForAgent(agent)` 按智能体配置选取对应连接器实例，主聊天编排与渲染管线不写通道特判补丁。

为保障公共基础层在独立部署与按需复用时的单向边界清晰，共享与底座模块遵守严格无反向依赖契约：

- **`gateway/src/shared/streamingActivity.js`**：作为本机路由网关内部自包含的纯函数解析底座，仅向 `D2ETurnReducer` 导出无副作用的流元数据提取（`getStreamInfo`）、推理与工具事件提取（`getThoughtTexts`、`getToolCallEvents`）及累计快照合并（`mergeAgenticSnapshot`），不跨进程边界导入浏览器侧 `src/utils/`。
- **`src/components/svg-icon-manager/lib/IconLibrary.js`**：纯内存图标仓储与变体索引底座，不直接导入上层 `icons/SVGIconCollection.js`；内置图标集与分类器由门面层 `unified-index.js` 在初始化阶段通过 `seedCollection(collection, categoryResolver)` 单向注入。

### 5. 本地开发静态服务与受控代理（`chat-server.js` / `ollama-proxy.js`）

- **回环绑定与共享本地源白名单**：`chat-server.js`、`ollama-proxy.js` 与模拟路由脚本统一默认绑定 `127.0.0.1`；两者共享 `applyLocalCorsHeaders` 单一真源校验器，仅向 `localhost`、`127.0.0.1` 与 `[::1]` 来源回写精确的 `Access-Control-Allow-Origin` 头，拒绝任意外部站点跨域读取。
- **根目录路径归一化与隐藏资产隔离**：`resolveSafeStaticPath` 在 URL 规范化折叠前拦截 `..`、反斜杠、空字节及双重编码片段，禁止读取 `.env*`、`.git` 等点前缀路径，并通过 `fs.realpathSync` 校验真实目标位于静态根目录内，阻断符号链接逃逸。
- **公网目标解析绑定与重定向复核**：`/api/proxy` 经由 `resolvePublicTarget` 与 `fetchPublicPage` 校验目标主机与全部 DNS 解析记录，拒绝回环、RFC1918 私网、CGNAT、`169.254.0.0/16` 链路本地与云元数据、IPv6 本地及 IPv4 映射内网地址，将验证通过的公网 IP 绑定至底层套接字防止 DNS 重绑定，并对最多 3 跳重定向逐跳复验；`ollama-proxy.js` 同时将转发路径收敛至 `/api/*`。

## 异常与错误语义

1. **流式传输中断与撤回**：当连接器在长回答生成中途发生网络断开时，发送承诺显式拒绝并触发主控制器清理等待指示器与思考模拟状态，向用户展示可重试提示；当上游返回空终态撤回流式草稿时，触发 `streamCancelled` 立即移除对应临时气泡。
2. **可选子系统加载隔离**：伴侣分析或知识库动态加载失败时会清空缓存承诺以允许后续重试，错误仅局限于对应弹窗或分析面板，不阻断主聊天窗口的智能体收发。
3. **附件与存储防御及可观测降级**：超过 4 MB 的文件或剪贴板大图在本地校验阶段直接拦截并提示文件名，不发起无效上传请求；本地存储守卫（`Utils.safeParseLocalStorage` 与主页排序/统计恢复）自动清扫损坏键值并记录告警，网关验证透传观察器、进程排空回调、伴侣引用解析与流式评估均输出结构化诊断日志并显式上抛服务端流错误，严禁空异常块静默掩盖故障。

## 兼容迁移与测试矩阵

| 验证层级 | 测试入口与目标模块 | 覆盖契约不变量 |
|---|---|---|
| 编排与伴侣子域解耦门禁 | `node --test src/core/workbenchOrchestrator.test.mjs src/ai/companionSubdomains.test.mjs` | 校验主控制器子域拆分与透传空壳清退、伴侣思考与评分双子域独立行为、消息朗读直连语音服务零伴侣加载及控制台兼容入口可用性。 |
| 网关接入、思考面板与额度明细同构单测 | `node --test src/core/streamingHubParity.test.mjs` | 校验 `LocalRouterConnector` 事件同构与会话回收、直连新一代模式与同源静默 SSO、`TurnWorkPanel` 推理归并与自动折叠、`CreditBreakdownModal` 公式排版与复制、真实首字耗时口径及三个独立流式测试页零改动。 |
| 主页外观与响应式导航壳层单测 | `node --test src/core/homeAppearance.test.mjs` | 校验主页卡片无障碍操作按钮、浅色主题前景对比度契约、窄屏全宽贴边与层级防透底、窄桌面侧栏偏移对齐，以及跨终端 `data-nav-action` 统一动作分发与抽屉互斥关闭。 |
| 独立自定义聊天组件单测 | `node --test src/components/chat/ui/UnifiedChat.test.mjs` | 校验 `<unified-chat>` 模块入口无断裂导入、流式与终态安全 Markdown 清洗、建议按钮与复制朗读交互事件，以及传输连接器流式归并契约。 |
| 跨模块单真源去重与工作区净室单测 | `node --test tests/deduplicationConvergence.test.mjs tests/workspaceDeadCodeHygiene.test.mjs` | 校验共享连接器事件派发、朗读文本清洗纯函数、实体转义单真源、单一运行态日志与本地存储防损坏守卫，并断言 `src/` 目录零空壳文件、零废弃平行队列且非运行态设计稿已归档至 `docs/design-archive/figma-mockup/`。 |
| 异常可观测与容错单测 | `node --test tests/silentErrorsResilience.test.mjs` | 校验伴侣 Ollama 评估流跨分块拼装与流错误上抛、引用括号预过滤、主页损坏存储清理及网页提取诊断记录。 |
| 流式归并与连接器单测 | `node --test examples/agent-ux/agent-ux.test.mjs` | 覆盖四象限连接档案校验、乱序分片丢弃、终态分叉保护、空终态撤回、令牌绑定身份回显过滤及多段流式回复。 |
| 本机网关与分层安全回归 | `node --test gateway/test/*.test.js` | 验证加密令牌信封、会话级并发互斥锁、上游事件流归约器、管理控制台排空生命周期、公共基础层零反向导入契约，以及本地开发静态服务路径防穿越、回环同源白名单与外发私网拦截边界。 |
| 浏览器实机多视口核验 | 主工作台 `:5000` 桌面宽屏、窄屏与双语切换 | 验证主页卡片交互、外观侧栏实时生效、设置弹窗按需唤醒伴侣模块及窄屏无横向截断。 |
