# DirectLine 连接器历史指南（已归档）

> 状态说明（2026-03-15）：本文件已归档为历史跳转页，早期独立的连接器脚本已随第 3 批次通信架构收敛下线，请勿在任何新接入代码中引用该历史文件。
> 历史与复用入口：提取独立流式通信模块或四象限轻量连接示例时，请以 [通信组件参考](../src/components/directline/README.md) 及开发目录中的复用指南（`docs/en/development/reuse-guide.md`、`docs/zh/development/reuse-guide.md`）为准。

<a id="概述"></a>
<a id="安装和引用"></a>
<a id="基本使用"></a>
<a id="迁移指南"></a>

MCSChat 现行浏览器端通信层将网络传输、流式状态归并与界面渲染解耦为独立原生模块，不再维护早期三组件包装结构。无论是提取轻量对话界面，还是扩展完整展示工作台，均应直接接入下表列出的现行模块。

## 现行通信组件与阅读入口

| 接入目标 | 推荐阅读入口 | 对应源码模块 | 职责边界 |
| :--- | :--- | :--- | :--- |
| 查阅双通道公共接口与事件 | [通信组件参考](../src/components/directline/README.md) | [index.js](../src/components/directline/index.js) | 汇总组件导出项、构造参数、标准事件契约与历史演进边界 |
| 建立 DirectLine 密钥或令牌会话 | [DirectLineService 架构说明](en/architecture/directline-service.md) | [DirectLineService.js](../src/components/directline/DirectLineService.js) | 管理连接生命周期、用户回显过滤与统一消息模型 `MessageEntry` |
| 建立浏览器端受控身份流式直连 | [英文文档索引](en/README.md) · [中文文档索引](zh/README.md) | [DirectEngineConnector.js](../src/components/directline/DirectEngineConnector.js) | 基于浏览器交互式登录与服务端事件流接入智能体运行时 |
| 处理流式分片乱序与终态归并 | [文档总索引](README.md) | [StreamAssembler.js](../src/components/directline/StreamAssembler.js) · [streamingActivity.js](../src/utils/streamingActivity.js) | 纯状态机归一化无标识首包、累积增量文本、思考片段与工具调用 |
| 通过本机守护网关代理流式会话 | [本机网关文档导航](GATEWAY_DOCS_INDEX.md) · [应用集成指南](gateway-integration.md) | [gateway/README.md](../gateway/README.md) | 仅监听本机回环地址，由受控企业身份代理上游令牌与流式轮次 |
| 快速运行展示工作台 | [英文快速开始](en/setup/quick-start.md) · [中文快速开始](zh/setup/quick-start.md) | [application.js](../src/core/application.js) | 启动本地静态服务、配置智能体连接凭据并验证端到端问答 |

## 旧版接口到现行实现的迁移对照

早期版本把连接建立、消息队列与界面挂载耦合在已下线的旧版连接器与渲染包装器中；现行架构通过发布订阅事件单向传递标准化的 `MessageEntry` 实例，调用方自行掌控视图更新与销毁时机。

1. **连接初始化**：使用 `DirectLineService`（支持密钥或会话令牌模式，可通过 `enableStreaming` 控制流式请求）或 `DirectEngineConnector`，替代已移除的旧版连接器构造函数及认证包装方法。
2. **事件订阅与解绑**：统一调用 `on(event, handler)` 与 `off(event, handler)` 监听 `statusChange`、`connected`、`messageChunk`、`message`、`streamCancelled`、`greeting`、`greetingTimeout` 与 `error`，替代早期单槽位回调注册接口。
3. **流式渲染职责分离**：传输组件不再提供 `renderWebChat` 等界面挂载函数；`messageChunk` 携带当前轮次的累积文本而非裸增量片段，上层视图按消息唯一标识就地刷新并在 `message` 到达时完成终态对齐。

## 历史演进与批次记录

如需追溯早期三组件拆分方案下线的完整上下文与验收结论，请查阅结构化导航清单 [navigation.json](navigation.json) 中的归档章节，或直接阅读以下记录：

- [历史文档回顾与反向同步记录](iterations/HISTORY_REVIEW_2026-03-15.md)
- [第 2 批次模块系统清理设计](iterations/batch-2-module-cleanup/design.md)
- [第 3 批次通信组件重构设计（完成回顾版）](iterations/batch-3-directline-refactor/design.md)
- [迭代任务总追踪表](iterations/TODO.md)
