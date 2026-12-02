# MCSChat documentation / 文档导航

MCSChat is a Custom Agent UX reference with a complete Companion showcase.
Start with a task, not the repository's iteration history.

MCSChat 面向希望复用代码的 Custom Agent UX 开发者，同时保留完整 Companion 展示。
请按目标选择入口，无需先阅读内部迭代记录。

## Start here / 从这里开始

| Goal / 目标 | English | 中文 |
|-------------|---------|------|
| Connect your own Agent / 连接自己的 Agent | [Four harness/transport examples](../examples/agent-ux/README.md) | [四类示例与参数获取说明](../examples/agent-ux/README.md) |
| Run the showcase / 运行完整展示 | [Quick start](en/setup/quick-start.md) | [快速开始](zh/setup/quick-start.md) |
| Reuse source modules / 提取复用模块 | [Reuse guide](en/development/reuse-guide.md) | [复用指南](zh/development/reuse-guide.md) |
| Browse language-specific guidance / 按语言阅读 | [English index](en/README.md) | [中文索引](zh/README.md) |

All four lightweight examples accept your Agent configuration; no simulation mode
is exposed. GHCP/DL requests streaming by default and handles both incremental
delivery (when enabled on the channel) and complete one-shot replies, while
GHCP/DtE remains experimental. The repository root still runs the full showcase.

四个轻量示例都可填写自己的 Agent 配置，不提供模拟模式。
GHCP/DL 默认请求流式输出，同时兼容通道开启增量流式与返回完整一次性回复两种情况；GHCP/DtE 为实验性接入。仓库根入口仍运行完整展示。

## Reference / 按需参考

- [Current communication components / 当前通信组件](../src/components/directline/README.md)
- [Local D2E Router / 本地可选 Router](../gateway/README.md): loopback-only prototype, not a frontend dependency / 仅限本地的原型，不是前端运行前提。
- [Release notes / 版本记录](../CHANGELOG.md)
- [Project home / 项目主页](../README.md)

## Maintainer and historical material / 维护与历史资料

- [Iteration tracker / 迭代追踪](iterations/TODO.md): plans, implementation checklists, and acceptance status.
- [English technical archive](en/): existing feature, architecture, troubleshooting, and migration notes.
- [中文技术资料](zh/): 已有功能、架构、排障与迁移说明。

Documents outside the recommended reading paths may describe earlier UI or architecture.
Use the reuse guides and current source for today's integration boundaries; historical
completion reports are not installation prerequisites or guarantees of current support.

推荐阅读路径之外的文档可能描述旧界面或旧架构。当前集成边界以复用指南和源码为准，
历史完成报告不代表当前支持范围，也不是安装步骤。本批次保留历史路径，不批量迁移或删除文件。
