# pi-ledger-memory（Pi Coding Agent 项目台账记忆扩展）

面向 **Pi Coding Agent** 的零依赖、自包含原生 TypeScript 扩展，100% 兼容跨平台 V4 中立协议（`.ledger-memory.json` + `ledger-fp-*`）与 DSH V3/V2 协议（`.dsh-ledger.json` + `dsh-fp-*`）。

## 核心能力
- **原生工具与命令**：注册核心项目台账工具（`ledger_status` / `ledger_read` / `ledger_write` / `ledger_init` / `ledger_log_write` / `ledger_search` / `ledger_migrate` / `ledger_propose_principle`）及 `/ledger` 斜杠命令。
- **生命周期防线**：挂载 `session_start` / `tool_call`（`PRINCIPLES.md` 物理拦截）/ `agent_end`。
- **纯解耦离线可用**：内置打包版核心引擎，无论「记忆枢纽」桌面控制台或后台 Daemon 是否启动，均可 100% 独立稳定运行；Daemon 在线时自动异步记录工具流水。
- **按平台独立配置**：读取 `~/.ledger-memory/settings/pi.json` 与 `~/.pi/agent/ledger-memory.json` 启停开关。

## 安装与更新

```bash
# 国内高速镜像（推荐）
npm install -g pi-ledger-memory --registry=https://registry.npmmirror.com
pi-ledger-memory

# 或 npm 官方源
npm install -g pi-ledger-memory
pi-ledger-memory
```

## 桌面控制台与同系列生态
- **「记忆枢纽（Ledger Core）」独立桌面控制台**：[GitHub Releases](https://github.com/18477514055/ledger-memory/releases)
- **跨平台主仓库**：[github.com/18477514055/ledger-memory](https://github.com/18477514055/ledger-memory)

## License
MIT
