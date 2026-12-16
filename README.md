# CLI Deck

[中文](README.md) | [English](README_EN.md)

CLI Deck 是一个用于同时运行和管理多个 AI CLI 会话的 Electron 桌面工作台。它把 Codex、Claude Code、OpenCode、Kimi Code 或任意自定义 CLI 放在同一个平铺窗口里，通过统一的 Agent Gateway 驱动多 CLI 工作流（计划 → 实现 → 评审/修复循环 → 测试），并为每个工作目录保存本地项目记忆。

## 功能特性

- 在应用内启动真实 PTY 终端会话，不依赖抓取外部终端窗口。
- 多 session 自动平铺展示，适合同时跑多个 Codex / Claude / OpenCode / Kimi 任务。
- Agent Gateway 与 Workflows 视图：
  - 统一 Gateway 对接 Claude Code（stream-json）、Codex（exec JSONL + resume）、Kimi Code 与 OpenCode（ACP over stdio）。
  - 在 Workflows 中选择 Planner / Implementer / Reviewer、测试命令和最大修复轮数，自动执行计划、实现、评审、修复循环和测试。
  - 默认创建 git worktree 隔离运行（分支 `cli-deck/<runId>`），不污染当前工作树；完成后可预览 diff 并确认 Apply 回原仓库。
  - 实时事件流、阶段输出、diff、测试日志、历史运行记录和 agent 可用性探测。
- 支持自定义 command、arguments、working directory。
- 创建 session 时可选择是否记录到 Memory，适合临时或敏感会话。
- session 标题会自动追加当前路径尾部信息，例如 `Codex — workspace/tools`，长路径只取最后两段。
- 支持 restart、duplicate、rename、copy command、open cwd、close stopped。
- 本地 memory 层：
  - raw terminal log
  - session summary JSON
  - project memory JSON
  - 历史搜索和筛选
  - 项目详情、打开日志、导出 JSON/Markdown、删除项目记忆、清理过期 raw logs
- 完整的中英文双语界面：左下角可一键切换 中文 / EN，Settings 中可选择 Auto / 中文 / English（Auto 跟随系统语言），切换即时生效，包括运行状态、错误提示、工作流事件与记忆摘要。
- 界面采用类似 Codex / ChatGPT 桌面端的克制中性风格，同时保留多终端平铺布局：左侧固定「新建会话」主按钮，终端、工作流与记忆统一为深/浅两套设计变量。
- 支持外观主题 Auto / Light / Dark：左下角可一键切换深浅色，Settings 中可选择跟随系统；切换即时生效，终端配色同步更新。
- Settings 面板可配置语言、外观、presets、默认工作目录、raw log 开关、日志大小和保留天数。

## 支持平台

当前主要开发和验证环境是 Windows。代码已经支持 macOS / Linux 使用系统 shell 启动 CLI：

- Windows: 使用 `powershell.exe`
- macOS: 使用 `$SHELL`，默认 `/bin/zsh`
- Linux: 使用 `$SHELL`，默认 `/bin/sh`

macOS 上建议先按源码方式运行。打包脚本已提供 `build:mac` 的目录构建目标，但 macOS 打包需要在 macOS 机器上执行。

## 本地运行

### Windows

```powershell
npm.cmd install
npm.cmd start
```

如果 Electron 无法写入默认 `AppData` 目录，可以把运行数据放到项目内：

```powershell
$env:CLI_DECK_PORTABLE_DATA='1'; npm.cmd start
```

### macOS

先安装 Node.js 20+，然后执行：

```bash
npm install
npm start
```

如果 Codex、Claude Code、OpenCode 或 Kimi Code 不在默认 PATH 中，请先确认在普通终端里能直接运行：

```bash
codex --version
claude --version
opencode --version
kimi --version
```

CLI Deck 在 macOS 创建 session 时会通过 `$SHELL -lc "<command>"` 启动命令，因此会读取你的 shell 登录环境。常见 CLI 路径可放在 `~/.zshrc`、`~/.zprofile` 或你实际使用 shell 的配置文件中。

### Linux

```bash
npm install
npm start
```

Linux 使用 `$SHELL -lc "<command>"` 启动 CLI。请先确认目标 CLI 在普通终端中可直接运行。

## 构建

### Windows 目录版

```powershell
npm.cmd run build:dir
```

输出目录：

```text
dist/win-unpacked/CLI Deck.exe
```

### Windows portable / installer

```powershell
npm.cmd run build
```

这个目标会使用 NSIS。如果网络无法访问 GitHub，请使用 `build:dir`，或提前准备 electron-builder 的 NSIS 缓存。

### macOS 目录版

需要在 macOS 上执行：

```bash
npm run build:mac
```

输出在 `dist/mac*` 相关目录中。当前配置是目录构建，适合本地验证；正式分发还需要补充签名、公证和图标配置。

## 存储位置（Memory 与 Workflows）

CLI Deck 把会话记忆和工作流运行产物写在 Electron `userData` 下，不写入你的源码仓库：

```text
<userData>/workflows/
  runs/<runId>/run.json + artifacts
  worktrees/<runId>/            (git worktree, 保留以便查看/Apply)

<userData>/memory/
  projects/
    <cwd-hash>.json
  sessions/
    <YYYY-MM-DD>/
      <session-id>.log
      <session-id>.json
  exports/
    <project-name>-<hash>.md
    <project-name>-<hash>.json
```

默认策略：

- 单 session raw log 上限 20 MB。
- 普通 raw log 保留 30 天。
- failed session raw log 保留 60 天。
- session JSON summary 和 project memory 会保留。
- 可在 Settings 中调整 raw log 开关、大小和保留天数。

## Agent Gateway 与 Workflows

CLI Deck 尽量使用各 CLI 原生协议，而不是模拟终端文本：

| Agent | 协议 | 说明 |
| --- | --- | --- |
| Claude Code | `stream-json` | `claude -p --input-format stream-json --output-format stream-json --permission-mode bypassPermissions` 常驻进程，多轮 prompt 复用同一 session |
| Codex | `exec --json` | 每轮执行 `codex exec --json`，后续轮用 `codex exec resume <threadId> --json` 续接 |
| Kimi Code | ACP (stdio JSON-RPC) | `kimi acp` + `initialize` / `session/new` / `session/prompt` |
| OpenCode | ACP (stdio JSON-RPC) | `opencode acp` + `initialize` / `session/new` / `session/prompt` |

Workflow 阶段：

```text
Plan（可选） → Implement → Review（可选，VERDICT: PASS/FAIL） → Fix（最多 maxFixRounds 轮） → Test（可选 shell 命令）
```

- 角色可按能力混搭，例如 Planner = Claude Code、Implementer = Codex、Reviewer = OpenCode。
- Reviewer 必须以 `VERDICT: PASS` 或 `VERDICT: FAIL` 结束；没有 verdict 或超过最大修复轮数时运行进入 `needs_review`。
- 工作区准备：原目录是 git 仓库且勾选 worktree 时，创建 `<userData>/workflows/worktrees/<runId>` 和 `cli-deck/<runId>` 分支；否则直接在项目目录运行。
- 运行产物保存在 `<userData>/workflows/runs/<runId>/`：`plan.md`、`implement.md`、`review-N.md`、`fix-N.md`、`diff.patch`、`test.log`、`run.json`。
- Workflows 视图支持实时事件流（消息、思考、工具调用、权限决策）、阶段输出、diff 预览、测试日志、取消运行，以及将 worktree 中的 `diff.patch` 通过 `git apply` 应用到原仓库（需确认）。
- Workflows 运行默认以自动批准权限运行（ACP 自动选择 allow 选项，Claude Code 使用 bypassPermissions，Codex 使用 workspace-write），因此建议保持 worktree 隔离。

## 不做什么

当前版本刻意保持本地、确定性和可控：

- 不调用云端 AI API 生成摘要。
- 不执行用户自定义 hook 脚本。
- 不扫描整个源码仓库来自动学习代码。
- 不修改自身源码。
- 不 attach 已经运行的外部终端窗口。

## 开发命令

```bash
npm test
npm start
```

Windows 构建：

```powershell
npm.cmd run build:dir
```

macOS 目录构建：

```bash
npm run build:mac
```

## 项目文档

- [功能设计 PRD 与架构设计](docs/CLI_DECK_PRD.md)
- [Memory Layer PRD](docs/CLI_DECK_MEMORY_PRD.md)

## 仓库内容说明

应该提交到 GitHub：

- `src/`
- `docs/`
- `scripts/`
- `README.md`
- `README_EN.md`
- `LICENSE`
- `package.json`
- `package-lock.json`
- `.gitignore`

不应该提交：

- `node_modules/`
- `dist/`
- `.electron-cache/`
- `.electron-builder-cache/`
- `.localappdata/`
- `.npm-cache/`
- `.home/`
- `.env*`
- 日志和临时文件

## 许可证

Apache-2.0
