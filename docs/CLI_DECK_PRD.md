# CLI Deck 功能设计 PRD 与架构设计

## 1. 产品定位

CLI Deck 是一个桌面端 AI CLI 工作台，用于在一个窗口内同时启动、平铺、管理多个 CLI 会话，例如 Codex、Claude Code、OpenCode、Kimi Code 或自定义命令；同时通过统一的 Agent Gateway 驱动多 CLI 协作工作流（计划 → 实现 → 评审/修复循环 → 测试）。

产品目标不是替代终端，而是给多 AI CLI 并行工作提供更清晰的可视化工作区、会话控制、可编排的多 CLI 工作流和本地项目记忆。

## 2. 目标用户

- 经常同时运行多个 AI CLI 任务的开发者。
- 希望把不同项目目录的 CLI 会话历史保留下来的用户。
- 需要快速回看某个项目最近命令、失败原因和 raw log 的用户。

## 3. 核心场景

### 3.1 并行启动多个 AI CLI

用户可以从 preset 或 New Session 表单启动多个 CLI，会话自动平铺，便于同时观察输出。

### 3.2 按项目查看历史记忆

用户选择某个 session 后，Memory 面板展示当前 working directory 的项目记忆；没有活动 session 时展示 History。

### 3.3 临时敏感会话不入库

创建 session 时可以关闭 `Record this session in Memory`。关闭后该 session 仍可正常运行和交互，但不会写 raw log、不会生成 summary、不会更新 project memory。

### 3.4 从历史恢复工作

History 中可以搜索项目、命令、失败信息，进入项目详情后可以打开 cwd、打开 raw log、导出 memory，或从该目录重新启动会话。

### 3.5 多 CLI 协作完成开发目标

用户在 Workflows 视图输入目标，选择 Planner / Implementer / Reviewer 对应的 CLI（可混搭，例如 Claude Code 规划、Codex 实现、OpenCode 评审），可选测试命令和最大修复轮数。Workflow Engine 在隔离的 git worktree 中驱动各 agent 完成计划、实现、评审、修复循环和测试，并产出可审阅的 diff、阶段输出和日志，用户确认后通过「预检 → 一次性确认」应用回原仓库（支持冲突、人工核对、记录待确认等安全状态）。

## 4. 功能范围

### 4.1 Session 工作台

- New Session 表单字段：
  - Name
  - Command
  - Arguments
  - Working directory
  - Record this session in Memory
- Session 标题自动追加路径尾部：
  - 例：`Codex — workspace/tools`
  - 长路径只取最后两段目录
- 支持操作：
  - Restart
  - Duplicate
  - Rename
  - Copy command
  - Open CWD
  - Close
  - Close stopped
- Memory 关闭的 session 在列表和 tile header 中显示 `Memory off` / `MEMORY OFF` 标记。

### 4.2 Presets 与 Settings

- 默认 presets：
  - Codex
  - Claude Code
  - OpenCode
  - Kimi Code
- Settings 支持：
  - 编辑 presets
  - 默认 working directory
  - raw logs 开关
  - max log MB
  - raw log retention days
  - failed raw log retention days

### 4.3 Memory

Memory 是本地规则摘要，不调用云端 AI API。

记录内容：

- raw terminal log
- session summary JSON
- project memory JSON

Project memory 聚合字段：

- cwd
- firstSeen / lastSeen
- sessionCount
- toolUsage
- frequentCommands
- knownFailures
- recentSessions
- recentSummaries

History 支持：

- query 搜索
- tool 筛选
- status 筛选
- failureCategory 筛选
- 项目详情
- 打开 raw log
- 导出 JSON / Markdown
- 删除 project memory
- 清理过期 raw logs

### 4.4 Agent Gateway 与 Workflows

统一 Agent Gateway 提供与会话形式无关的接口：`createSession({ agentId, cwd, onEvent, permissionMode, model }) -> { prompt, cancel, close, sessionId }`，向上层输出统一事件：`session_started`、`message_delta`、`thought_delta`、`tool_call`、`tool_call_update`、`plan`、`usage`、`permission`、`turn_completed`、`error`、`session_closed`。

| Agent | 协议 | 适配方式 |
| --- | --- | --- |
| Claude Code | `stream-json` | 常驻 `claude -p --input-format stream-json --output-format stream-json --verbose --permission-mode bypassPermissions`，stdin 写入 user 消息，stdout 解析 JSONL |
| Codex | `exec --json` | 每轮 `codex exec --json ... -`；首轮从 `thread.started` 获取 thread id，后续 `codex exec resume <id> --json ... -` |
| Kimi Code | ACP (`kimi acp`) | stdio JSON-RPC v1：`initialize` → `session/new` → `session/prompt`，处理 `session/update` 与 `session/request_permission` |
| OpenCode | ACP (`opencode acp`) | 同 Kimi Code |

Gateway 支持：
- `probeAgents()`：探测四个 CLI 是否存在及版本，返回协议、路径、可用性。
- Windows 命令解析优先选择 `.exe` 而非 `.cmd` shim；`.cmd/.bat` 通过 `cmd.exe /d /s /c` 启动，退出/取消使用进程树终止。
- Claude Code 子进程会移除 `CLAUDECODE` 环境变量，并在 Windows 自动探测 git-bash 设置 `CLAUDE_CODE_GIT_BASH_PATH`。
- ACP 客户端能力保持为空，agent 使用自身内部工具；权限请求根据策略自动选择 allow/reject 选项。

Workflow Engine 阶段：

```text
prepare workspace
  -> Plan (planner != none)
  -> Implement (implementer)
  -> capture diff (git add -A -N + git diff HEAD)
  -> Review loop (reviewer != none)
       VERDICT: PASS  -> continue
       VERDICT: FAIL  -> Fix (implementer, maxFixRounds) -> capture diff -> review again
       missing verdict / rounds exhausted -> needs_review
  -> Test (optional shell command, 10 min timeout)
  -> completed / failed / cancelled
```

- 运行状态：`running | completed | needs_review | failed | cancelled`。
- 工作区：git 仓库且 `useWorktree=true`（默认）时创建 `<userData>/workflows/worktrees/<runId>` 与分支 `cli-deck/<runId>`；非 git 仓库或关闭 worktree 时直接在项目目录运行（`isolation=none`）。
- 运行产物：`plan.md`、`implement.md`、`review-N.md`、`fix-N.md`、`diff.patch`、`test.log`、`run.json`，保存在 `<userData>/workflows/runs/<runId>/`。
- `prepareApply(runId)` / `apply({ runId, ticket, acks, confirmText })`：先预检目标工作区、补丁与运行终态并返回 decision（ready / manual / blocked / uncertain / applied 等）和一次性票据；确认后复核目标并写入，记录 writing/applied 结果。旧签名 `apply(runId)` 直接调用会被拒绝。冲突、缺失评审、测试失败、人工修改、补丁超限或记录保存异常均不会静默写入。
- 重启恢复：启动时加载历史运行；上次状态仍为 `running` 的运行标记为 `failed`（`Interrupted by app restart.`）。
- 应用退出时取消所有活动会话和测试子进程。

## 5. 非目标

- 不 attach 已经运行的外部终端窗口。
- 不调用云端 AI API 生成摘要。
- 不执行用户自定义 hook 脚本。
- 不扫描整个源码仓库自动学习代码。
- Workflows 默认在独立 git worktree 中运行，不自动改写原项目工作树；只有用户阅读预检结果并明确确认后才执行写入（非 worktree 直接模式需额外确认且不可 Apply）。
- 不把 project memory 变成完整日志仓库。

## 6. 架构设计

### 6.1 总体结构

```text
Renderer UI
  ├─ Session form / tiled terminals
  ├─ Memory current/history panel
  └─ Settings dialog

Preload bridge
  └─ window.cliDeck safe IPC API

Main process
  ├─ src/main.js (Electron glue + IPC)
  ├─ src/main/pty-sessions.js (PTY session manager)
  ├─ src/main/memory.js (Memory recorder + project memory)
  ├─ src/main/gateway/ (Agent Gateway: process, ACP client, Claude/Codex adapters)
  ├─ src/main/workflow/ (Workflow engine, git helpers, run store)
  ├─ src/shared/ (session-utils.js)
  ├─ Settings store
  └─ File/path operations

Renderer UI
  ├─ renderer.js (sessions, memory, settings)
  └─ workflow-view.js (Workflows view)

Electron userData
  ├─ workflows/
  │   ├─ runs/<runId>/run.json + artifacts
  │   └─ worktrees/<runId>/
  ├─ memory/
  │   ├─ projects/
  │   ├─ sessions/
  │   └─ exports/
```

### 6.2 进程边界

Renderer 不直接访问 Node.js、文件系统或 `electron-store`。

所有写入都在 main process 内完成：

- 创建 PTY
- 关闭 PTY
- 写 raw log
- 写 session summary
- 更新 project memory
- 导出 memory
- 删除 memory
- 打开路径
- 保存 settings
- 启动/取消 workflow，写入 workflow 运行状态与产物
- 创建 worktree、采集 diff、应用 patch
- 探测 agent 可用性

Preload 只暴露白名单 API，避免 renderer 获得任意文件写权限。

### 6.3 Session 生命周期

```text
renderer startSession(config)
  -> ipc terminal:create(config)
  -> main spawnSession(config)
    -> normalize cwd
    -> build session title
    -> choose platform shell
    -> if memoryEnabled: create recorder
    -> pty.spawn(...)
    -> return session metadata

pty onData
  -> if recorder exists: record output
  -> send terminal:data to renderer

renderer terminal input
  -> ipc terminal:input
  -> if recorder exists: record input
  -> proc.write(data)

pty onExit
  -> if recorder exists:
       build summary
       write session JSON
       update project memory
       emit memory:updated
  -> emit terminal:exit
```

### 6.4 Memory 开关设计

`terminal:create(config)` 接收：

```json
{
  "command": "codex",
  "args": [],
  "cwd": "C:/project",
  "memoryEnabled": true
}
```

规则：

- `memoryEnabled !== false` 时默认开启。
- 关闭时 main process 不创建 recorder。
- recorder 为 `null` 时：
  - `recordOutput` 不执行
  - `recordInput` 不执行
  - `finalizeSessionRecorder` 返回 `null`
  - 不发送 `memory:updated`
  - 不创建 raw log 或 summary JSON
- UI 仍保留 terminal scrollback；关闭 memory 不影响终端交互。

### 6.5 跨平台启动层

Windows：

```text
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command <quoted command>
```

macOS：

```text
$SHELL -lc <quoted command>
fallback: /bin/zsh
```

Linux：

```text
$SHELL -lc <quoted command>
fallback: /bin/sh
```

命令和参数通过 shell quote 组合，避免空格和单引号破坏启动命令。

### 6.6 存储设计

所有 memory 数据写入 Electron `userData`：

```text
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

项目 key：

- 使用 normalized cwd
- 小写后 SHA-256
- 取前 20 位 hex

Retention：

- raw log 默认 30 天
- failed raw log 默认 60 天
- 单 session raw log 默认 20 MB
- session JSON 和 project memory 默认保留

### 6.7 IPC 设计

Renderer -> Main：

- `app:getConfig`
- `app:saveConfig(config)`
- `app:selectDirectory`
- `app:openPath(path)`
- `memory:getProject(cwd)`
- `memory:getProjectByKey(projectKey)`
- `memory:listProjects(limit)`
- `memory:searchProjects(options)`
- `memory:exportProject({ projectKey, format })`
- `memory:deleteProject({ projectKey, deleteSessionFiles })`
- `memory:cleanupRawLogs`
- `terminal:create(config)`
- `terminal:input`
- `terminal:resize`
- `terminal:close`
- `workflow:probeAgents`
- `workflow:getState`
- `workflow:start(input)`
- `workflow:cancel(runId)`
- `workflow:getDiff(runId)`
- `workflow:getDiffInfo(runId)`
- `workflow:prepareApply({ runId })`
- `workflow:apply({ runId, ticket, acks, confirmText })`

Main -> Renderer：

- `terminal:data`
- `terminal:exit`
- `memory:updated`
- `workflow:state(run)`（运行快照，含阶段、diff stat、产物名）
- `workflow:event({ runId, stageId, stageKind, agent, event })`（agent 流式事件与工作流系统事件）

## 7. UI 设计

### 7.1 主布局

- 左侧 sidebar：
  - New Session
  - Settings
  - Sessions
  - Presets
- 右侧 workspace：
  - 顶部视图标签：Terminals / Workflows / Memory
  - 终端工具栏（Duplicate / Open CWD / Close Stopped / Restart / Close）
  - Terminals 视图：tiled terminal panes
  - Workflows 视图：新建工作流表单 + 运行列表 + 运行详情
  - Memory 视图：Current / History 项目记忆

### 7.2 New Session

Memory 开关放在 working directory 下面。默认开启，用户显式关闭后只影响当前创建的 session。

### 7.3 Memory 面板

Current：

- 当前 session 对应 cwd 的 project memory
- 显示 common commands、recent summaries、known failures

History：

- 搜索和筛选历史项目
- 点击项目进入详情
- 支持导出、打开日志、重新启动项目 session

### 7.4 Workflows 面板

顶部显示四个 agent 的探测胶囊（名称 + 版本 / not found）。

左侧：
- New Workflow 表单：内置模板（Implement & review / Implement only，仅回填表单，不自动启动、不覆盖已有目标）、Objective、Project directory（Browse）、Planner（含 None）、Implementer、Reviewer（含 None）、Test command（可选）、Max fix rounds（0–5）、Isolate in git worktree（默认勾选）、Start Workflow；启动前展示目录探测、角色/轮数校验与工作区模式预览。
- Runs 列表：按时间倒序显示历史/当前运行，带状态、隔离模式、角色链、时间；运行中数量显示在 Workflows 标签 badge 上。

右侧运行详情：
- 标题区：状态、runId、Objective、元信息 chips（workspace 路径、worktree 分支、角色链、修复轮数、测试命令、耗时、diff stat）。
- 操作：Stop（仅 running）、Open Workspace、Open Repo（仅 worktree）、Apply Diff（仅 worktree + 非运行 + 有 diff + 未 apply；需先预检并在对话框中确认，按 decision 显示 ready / manual / blocked / conflict / uncertain / applied）。
- 阶段卡片：Plan / Implement / Review N / Fix N / Test，显示状态、agent、verdict、耗时、产物名、摘要；点击查看阶段输出。
- Tabs：
  - Events：实时事件流，合并连续 message/thought delta，工具调用状态更新，权限决策、阶段开始/完成/失败、diff 更新、运行结束与 apply 事件。
  - Stage Output：选中阶段的 prompt（折叠）与完整输出；运行中可回退显示事件流中的实时文本。
  - Diff：按需读取 `diff.patch` 并着色显示 +/-/hunk。
  - Test Log：测试命令、退出码、输出。

## 8. 安全与隐私

- 默认本地存储，不联网。
- 不上传 raw log。
- 不在 renderer 中直接写文件。
- Memory 开关允许用户在敏感 session 中禁用持久化。
- raw log 有大小上限和过期清理。
- 删除 project memory 不默认删除 raw session files，避免误删排障材料。
- Workflow agent 运行在自动批准权限模式（ACP 自动 allow、Claude bypassPermissions、Codex workspace-write），因此默认在独立 git worktree 中执行，避免直接影响原项目工作树。
- Apply Diff 会修改原仓库工作树，主进程执行预检、一次性票据、并发保护、目标复核与操作记录；UI 在确认前展示诊断与必勾确认项，冲突、补丁异常或状态不确定时不写入。
- 渲染进程不直接执行命令或读写运行目录，全部通过 preload 白名单 IPC 完成。

## 9. 验收标准

- 创建 session 时默认开启 Memory。
- 关闭 Memory 创建 session 后：
  - session 能正常运行
  - UI 显示 Memory off
  - 不创建 raw log
  - 不创建 session summary JSON
  - 不更新 project memory
- 开启 Memory 创建 session 后：
  - 继续写 raw log
  - 退出后写 summary
  - 更新 project memory
  - renderer 收到 `memory:updated`
- Windows `npm.cmd run build:dir` 成功。
- Gateway：
  - `probeAgents()` 返回四个 agent 的可用性和版本。
  - ACP、Claude stream-json、Codex exec JSONL 适配器在 smoke tests 中覆盖流式事件、权限、取消与多轮复用。
- Workflow：
  - 在真实 git 临时仓库中完成 plan -> implement -> review FAIL -> fix -> review PASS -> test -> prepareApply -> apply 全流程，生成 worktree/分支/产物/diff，重启后历史运行可加载。
  - 超过 maxFixRounds 以 needs_review 结束；取消后运行与阶段为 cancelled；非法输入被拒绝。
  - 隔离、直接模式确认、最终评审/证据、预检与一次性写入由独立工作流测试覆盖；Workflows UI 可启动运行、展示事件/阶段输出/diff/测试日志，并在预检确认后 Apply 变更到原仓库。
  - `npm.cmd test` 成功（smoke tests），另有 `test:workflow`、`test:memory`、`test:e2e`、`test:i18n` 回归入口。
- `node --check` 对 main/preload/renderer/scripts 成功。

## 10. 后续规划

- 项目详情增加完整 session JSON 查看。
- macOS 正式分发：图标、签名、公证、arm64/x64 验证。
- Linux 打包目标验证。
- 可选 hook 系统，但必须保持默认关闭和本地可控。
- Workflow 历史清理、worktree/分支删除与保留策略设置。
- 更多 ACP client capability（fs/terminal）与图像/附件 prompt 支持。
- 运行中追加指令与自定义 reviewer verdict 规则。
