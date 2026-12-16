# CLI Deck Launch v2 验收报告 · 终端启动与任务编排

日期：2026-12-17（Asia/Shanghai）  
工作区：`C:\development\workspace\tools`  
分支：`feature/orchestrator`  
HEAD：`fe5e2df9cb59b271792ff50533bbae387b0676fc`  
独立证据目录：`docs/acceptance/evidence-launch-v2/`  
旧报告与旧证据：`docs/acceptance/cli-deck-workbench.md`、`docs/acceptance/evidence/`（保留未改）

## 1. 基线与现场保护

- 开工时工作区已有上一轮大量未提交修改与未跟踪实现（`src/renderer/renderer.js`、`workflow-view.js`、`styles.css`、`i18n.js`、主进程工作流与测试夹具等）。本轮在现状上增量实现，**未执行 reset / clean / stash / 覆盖还原 / 格式化 / commit / push / 发布**。
- `git diff --cached --stat` 为空；HEAD 与分支保持 `fe5e2df` / `feature/orchestrator`。
- `cls-local-zstd/`、`docs/design-20261216/`、旧 `docs/acceptance/evidence/` 与旧 `docs/acceptance/cli-deck-workbench.md` 未改动；旧 `dist/` 未改动（`dist/builder-debug.yml` 2026-06-09、`dist/win-unpacked/CLI Deck.exe` 2026-06-06 时间戳与大小保持）。
- 所有测试使用隔离临时 `CLI_DECK_USER_DATA`、临时 Git 仓库、临时项目目录、本地回显/假 CLI；未使用个人模型账户，未调用外部 AI 或网络。
- 本轮目录构建输出到全新临时目录 `C:\Users\Administrator\AppData\Local\Temp\cli-deck-build-Tf7Uuu\win-unpacked\`，未写入工作区 `dist/`。

## 2. 本次增量

### 终端启动（L01–L05 / M1–M3）

- `src/renderer/renderer.js`、`index.html`、`styles.css`、`i18n.js`
  - 零会话首屏改为内联任务式启动表单：完整目录 + 更换入口/最近项目、单组 CLI 选择（4 内置 + 用户预设 + 自定义链接）、可折叠高级区（名称/命令/结构化参数）、项目记忆开关、唯一「启动 {CLI}」主按钮，以及次级「编排任务」入口；移除教学双按钮、重复新建按钮、空态输入目标和会话计数。
  - 新增唯一 `resolveLaunchContext` 目录解析入口，覆盖空态草稿、选中会话、记忆详情、记忆当前/历史、复制/重启/历史重开、工作流新建/复用，不写全局 `defaultCwd`；空 cwd 在渲染层与主进程两端拒绝，不再静默回退 home。
  - 终端草稿：每选项独立保存 `command`/`args` 数组；重复点击幂等；自动名随 CLI/预设更新，手填名跨切换保留、清空回自动；预设按命令+参数+名称精确去重，保留同名不同参数/路径预设；结构化 argv 不拼接拆分。
  - 共享 CLI 探测服务：渲染层与工作流共用同一次请求，去重进行中请求、强制刷新按序号丢弃迟到旧结果；区分探测中/可用/未找到/探测异常；缺失 CLI 不可启动并给出重新检测与自定义命令入口，探测异常允许明确提示后尝试启动；自定义预设不探测、不自动执行。
  - 最近项目缓存：仅读取已有项目记忆，按 `lastSeen` 倒序、排除当前、去重、最多 5 项；展示完整可区分路径与时间；点击只换 cwd，保留 CLI 与记忆选择；删除/清理/退出更新后刷新。
  - 追加会话弹窗与首屏共用同一表单控制器，默认来源为当前选中会话 `session.cwd`，记忆默认继承该会话（关闭记忆会话追加默认关闭，可手动开启）；复制/重启保留源命令、参数、目录与自定义名；历史缺失目录显示缺失提示并要求重选。
  - 记忆项目详情新增「新建会话」入口，使用 `detail.cwd` 且不重放历史命令。
  - 终端会话菜单新增「在此项目编排任务」，只传被操作会话的启动目录。

### 任务编排（O01–O05 / F1–F3）

- `src/renderer/workflow-view.js`、`renderer.js`、`styles.css`、`i18n.js`
  - 新增显式 `page = compose | detail` 与仅驻窗口内存的单一 `draft`；无运行时主区直接渲染全页编辑器并聚焦目标，移除空态教程卡、长弹窗与重复新建入口；有运行时保留既有详情，顶栏显示「新任务」。
  - 全页编辑器：目标框（示例只在空时直接插入、已有内容确认追加，Enter 换行不启动）、执行项目卡（路径/分支/HEAD/未提交/可隔离标记、详情展开、更换项目内联面板/粘贴/浏览/最近项目、非 Git/无 HEAD/失效目录原地解释与下一步）、分工带（规划/实现/评审/测试，模板「开发并评审 / 仅实现 / 自定义」、默认探测后推荐可用组合、模板直接切换与撤销、手工或复用差异确认、单一工具提示、不可用角色保留并给明确替代按钮）、运行方式（独立工作树/直接写入，切换项目恢复隔离并清空授权）、固定底栏（执行位置/评审/测试/阻断原因/定位问题/核对执行计划）。
  - 探测、项目检查、预览与启动共用有效快照：核对页只读，基于 `draftId/revision/cwd/mode/objective/roles/轮数/testCommand/previewId` 生成不可变快照；修改任何字段、模板/项目/角色变化或有效可用性变化即丢弃旧确认与授权；核对前刷新 workspace 检查，迟到检查与旧探测结果按请求序号/规范目录丢弃；直接模式每次核对重新勾选授权。
  - 启动仅由最终确认按钮触发：防重复点击/提交中关闭；主进程最终校验保留；`PREVIEW_STALE`/`DIRECT_CONFIRM_REQUIRED`/异常错误保留草稿并在原地显示错误；仅在拿到真实 `runId` 后清理对应草稿并转既有详情；未知异常先刷新状态不擅自重复创建。
  - 草稿隔离：切换终端/记忆/详情/主题/语言/后台事件不销毁编辑状态与选区；草稿只存在渲染进程内存；新建/复用/从终端项目进入遇到已编辑草稿先列明确认（继续编辑/替换/取消）；重开窗口不恢复草稿。
  - 侧栏拆分为「当前草稿」与「最近运行」；运行列表、角标、详情页签、滚动位置按运行隔离；保留原运行详情、事件流、停止、差异、测试、补丁预检与人工应用流程。

### 共享与主进程边界

- `src/shared/session-utils.js`：Windows 结构化 PTY 启动解析 `PATH`/`PATHEXT`，支持 `.cmd/.bat` shim 通过 `cmd.exe` 启动并保留其余结构化 argv 语义；修复标准 CLI 卡通过 PATH shim 启动真实 PTY 的路径。
- `src/main.js`、`src/main/pty-sessions.js`：`terminal:create` 与 PTY 管理器在空 cwd 时明确拒绝。
- `src/main/gateway/agent-gateway.js`：探测超时可注入测试值。
- 仅测试环境变量钩子（未设置时不影响正常行为）：`CLI_DECK_TEST_PREVIEW_TTL_MS`、`CLI_DECK_TEST_PROBE_TIMEOUT_MS`、`CLI_DECK_TEST_PROBE_DELAY_FIRST_MS`、`CLI_DECK_TEST_INSPECT_DELAY_FIRST_MS`、`CLI_DECK_TEST_CANCEL_DIRECTORY`。

### 测试与夹具

- `scripts/e2e-tests.js`：更新 `openNewSessionDialog`/`fillSessionDialog`/`clickDialogPrimary`/`openNewWorkflow`/`fillWorkflowForm` 等辅助层；迁移 C01、C05、D03、E01、E02 旧断言到新界面与新交互；新增 U01–U11、OX01–OX12 共 23 组真实 Electron 场景。
- `scripts/e2e-fake-cli.js`：新增本地假 Claude `stream-json` 协议支持，使默认多工具分工（Claude 规划/评审 + Codex 实现）可在真实隔离工作流中执行；仍完全离线、仅操作测试临时目录。
- `scripts/e2e-echo-cli.js`、`scripts/e2e-tests.js` 继续使用真实 `node-pty` 与本地回显进程。

## 3. 执行命令与结果

| 命令 | 退出码 | 实际结果 | 日志 |
| --- | --- | --- | --- |
| `npm test` | 0 | `smoke-tests-ok (16 tests)` | `evidence-launch-v2/logs/smoke.log` |
| `npm run test:i18n` | 0 | `i18n-check-ok (1109 keys in en + zh)` | `evidence-launch-v2/logs/i18n.log` |
| `npm run test:memory` | 0 | `memory-tests-ok (13 tests)` | `evidence-launch-v2/logs/memory.log` |
| `npm run test:workflow` | 0 | `workflow-tests-ok (30 tests)` | `evidence-launch-v2/logs/workflow.log` |
| `E2E_EVIDENCE_DIR=docs/acceptance/evidence-launch-v2 node scripts/e2e-tests.js` | 0 | `e2e-tests-ok (38 tests)`（C01–C06/C02b、D01–D06、E01–E02 回归 15 组 + U01–U11、OX01–OX12 新增 23 组） | `evidence-launch-v2/logs/e2e.log` |
| `node --check` 扫描 `src`+`scripts` 26 个 JS 文件 | 0 | 全部语法通过 | `evidence-launch-v2/logs/syntax.log` |
| `git diff --check` | 0 | 无空白错误（仅既有 CRLF 提示） | `evidence-launch-v2/logs/git-diff-check.log` |
| `electron-builder --win dir --config.directories.output=<临时目录>` | 0 | 全新临时输出目录构建成功，生成 `CLI Deck.exe` | `evidence-launch-v2/logs/build-dir.log` |
| 构建产物冒烟（隔离 userData，U01/U04/U10） | 0 | `built-smoke-ok U01,U04,U10`，截图与 `built-smoke.json` | `evidence-launch-v2/logs/built-smoke.log`、`evidence-launch-v2/built/` |

失败原因：最终完整运行无失败；开发过程中发现并修复了 D05 旧断言暴露的结构化对话框隐藏 legacy textarea、missing cwd 警告提示缺失、Windows 结构化启动 `.cmd` shim 解析、模板 undo 手动状态恢复、空测试提示显示条件等问题，最终全量回归通过。

## 4. 测试能力与未验证边界

- **真实 Electron**：所有 E2E 均由 `node_modules/electron/dist/electron.exe` 启动（隔离 `CLI_DECK_USER_DATA`，独立远程调试端口）；构建产物冒烟由临时构建出的 `CLI Deck.exe` 启动。
- **真实 PTY**：终端启动/追加/复制/重启/退出/记忆关闭等使用 `@lydell/node-pty` 启动本地回显进程或本地假 CLI，验证 PID 存活/更替、实际 `process.cwd()`、`FAKE_CLI_ARGV_REPORT` 与界面会话状态一致。
- **临时 Git**：工作流运行、子项目、修复循环、测试、应用保护等全部在临时 Git 仓库/工作树中完成，`snapshotRepo` 校验原仓库 HEAD/索引/文件未变。
- **模拟 CLI**：`scripts/e2e-fake-cli.js` 仅模拟 Codex JSONL 与 Claude stream-json 输出，不接触真实模型/网络；`scripts/e2e-echo-cli.js` 为本地回显/失败/长流/argv 报告程序。工作流测试命令为真实本地 `node` 测试进程。
- **外部能力未验证**：未登录或调用真实 Claude Code / Codex / Kimi Code / OpenCode 账号与服务，未验证实际模型认证、余额、可用性与真实输出质量；未做物理输入法/读屏软件人工验证（使用 CDP 合成 IME 与无障碍名称扫描）；未点击真实系统目录选择器（取消路径通过测试环境钩子返回 null 模拟）；未生成 NSIS/portable 安装包（按计划仅做临时目录 `dir` 构建与启动复查）。

## 5. 终端启动 U01–U11 验收

所有行均为真实 Electron 窗口场景；操作命令统一为 `E2E_EVIDENCE_DIR=docs/acceptance/evidence-launch-v2 node scripts/e2e-tests.js`（日志行见 `logs/e2e.log`）。

| ID | 实际操作与输入 | 实际结果（含截图/证据） | 状态 |
| --- | --- | --- | --- |
| U01 | 默认目录 A，选 B 启动本地回显 PTY 会话；点顶栏「新建会话」不改 cwd，填写第二个回显进程 | 首屏/追加弹窗草稿、IPC 请求、两个真实进程 cwd 均为 B（`FAKE_CLI_ARGV_REPORT` 与 READY 输出 `CWD=B`）；第一进程 PID 未变，设置 `defaultCwd` 仍为 A；`u01-append-same-cwd.png` | PASS |
| U02 | 当前 B，记忆详情 C 新建；失效目录历史；同 basename 的 B/C；复制/重启 B；系统选择器取消 | 记忆详情新建取 C 且不重放旧命令；失效目录保留路径并要求重选、不落 home；历史/最近列表展示完整可区分路径；复制/重启取 B 并继承记忆；取消选择器保持 B；截图 `u02` 场景见 `logs/e2e.log` | PASS |
| U03 | 终端空态选 B 无工作流记录进入编排；再复用历史 C | 无记录时顶栏、底栏、`#wf-cwd` 与核对页目录均为 B，核对前无运行/工作树；复用 C 展示 C、恢复工作树隔离与来源提示；`u03-workflow-default-b.png`、`u03-reuse-history-c.png` | PASS |
| U04 | Codex 卡→Claude 卡→Claude 预设；手填「交叉评审」切换；清空名称；追加弹窗重复验证 | 命令、自动名、启动按钮随选项同步；预设参数与名称正确；手填名跨切换保留并成为会话标题（tile 另显示真实 CLI `Claude Code`）；清空后恢复自动名并随 CLI 更新；`u04-manual-name-session.png` | PASS |
| U05 | 自定义预设含空串、空格、中文、引号；重复点击；切走再切回；启动真实进程 | 相同点击无副作用且焦点留在参数输入；切走不串参数，切回还原原数组；会话 args 与会话子进程 argv 逐项一致（`FAKE_CLI_ARGV_REPORT`）；预设选择前零进程执行；`u05-exact-argv.png` | PASS |
| U06 | 缺失 Kimi、Kimi 版本超时、重写夹具后重试、首探测延迟且强制刷新、自定义命令路径 | 缺失卡显示未找到且启动禁用，提供重新检测/自定义命令；超时显示探测异常而非未找到，允许明确尝试；重试后可用且用户选择 Kimi 未被改写；迟到首探测不覆盖后续选择；自定义路径启动真实回显且选择阶段不执行；`u06-missing-and-custom-path.png`、`u06-timeout-retry.png`、`u06-late-probe-kept-selection.png` | PASS |
| U07 | 冷启动无历史/多项目/同名目录/删除记录/无效目录/关闭最后一个终端 | 空历史不渲染空表且仅一个启动主按钮；最近项目倒序排除当前并最多 5 项，同名展示可区分路径；选择只换 cwd 保留 CLI/记忆不运行；删除后刷新纳入下一项；无效目录保留并提示重选；关闭最后一个会话恢复空态且草稿回默认 A、设置 A 未改写；`u07-empty-restored.png` | PASS |
| U08 | B 关闭记忆后追加/复制/重启并实际输入退出；检查文件；再从关闭记忆会话显式开启记忆 | 继承关闭的追加/复制/重启草稿勾选均关闭；实际输入/退出后 memory 目录文件快照零变化、项目计数与最近列表不变、无额外路径；显式开启的新会话产生日志/摘要且项目计数仅 +1；`u08-memory-on-off.png` | PASS |
| U09 | 无效目录、同步双点启动+重复 submit、提交中再次 submit、PTY 立即非零退出 | 无效目录不创建且保留草稿可更正；双点/重复 submit 最多创建 1 个进程；立即失败进程保留真实退出码 3 与退出条，旧会话与 PID 不受影响，不显示「AI 已连接」，重启弹窗保留原配置；`u09-fail-and-double-submit.png` | PASS |
| U10 | 900×560、1240×780、1440×900，中英/深浅，长路径，键盘 Tab；追加弹窗小窗 | 实际视口 900/1240/1440：`scrollHeight == clientHeight`（900：483/483；1240：691/691；1440：804/804）无横向溢出；CLI 窄窗两列/宽窗四列；目录/CLI/记忆/启动按钮均在视口内；路径全文可查看/复制；Tab 覆盖可交互项并有焦点环；主题/语言切换保留草稿；900×560 追加弹窗完整可见且无滚动（dialog 61–499，body 379/379）；`u10-metrics.json`、`u10-*.png` | PASS |
| U11 | 编辑中迟到探测、系统深浅切主题、切换记忆/编排/终端视图、另一终端退出与强制探测 | 迟到探测与主题重建保留输入值、配置和参数输入焦点；多面板切换保留终端草稿；追加弹窗编辑时另一终端退出+后台探测刷新不丢名称/参数/焦点；既有 PTY 未重启/PID 不变且输入不串台；`u11-draft-preserved.png` | PASS |

## 6. 任务编排 OX01–OX12 验收

| ID | 实际操作与输入 | 实际结果（含截图/证据） | 状态 |
| --- | --- | --- | --- |
| OX01 | 全新隔离环境打开任务编排，直接输入目标，核对后启动 | 无教程页/重复新建，目标框自动聚焦，仅一个输入起点；默认推荐可用 Claude/Codex/Claude；输入后仅「核对执行计划→确认启动」两次动作产生运行；核对前 0 运行/无工作树；`ox01-compose.png`、`ox01-review.png` | PASS |
| OX02 | 终端 A/B 会话从 B 菜单进入；空态选 C 进入；复用历史 D；模拟取消/替换 | B 菜单只传 B 启动目录并显示「开始执行后会保存工作流记录」，未带入终端输入/会话/参数；空态 C 同样；已有 C 草稿时复用 D 弹出确认，继续编辑保留 C，显式替换后取 D；`ox02-history-reuse.png` | PASS |
| OX03 | 非 Git、无 HEAD、失效路径；直接模式显式选择；首检查 A 延迟而 B 先返回 | 原位解释原因与下一步并提供选择项目/明确直接写入；不自动降级；失效路径不可直接；核对页使用 B 的路径与 HEAD，A 迟到检查未覆盖 B 且未产生运行；`ox03-late-inspect-kept-b.png` | PASS |
| OX04 | 仅 Codex、仅 Claude、无 CLI、Kimi 版本超时、用户选 OpenCode 后移除夹具 | 仅 Codex 三角色均为 Codex 并真实跑通 plan/implement/review/test；仅 Claude 预览三角色均为 Claude；无 CLI 可编辑不可预览；超时工具标记不可用且不静默选中；已选 OpenCode 在可用性变化后保持并显示替代按钮，未自动替换；`ox04-only-codex.png`、`ox04-only-claude.png`、`ox04-no-cli.png`、`ox04-timeout.png`、`ox04-role-later-unavailable.png` | PASS |
| OX05 | 默认切仅实现并撤销；手改规划/评审后切模板，待确认时尝试预览，取消/确认；最终核对并启动 | 默认模板直接生效可撤销且恢复 manual 状态；手改后切模板列差异并禁用预览，取消保持原分工，确认后保留目标/目录/测试；核对摘要与实际运行 roles/maxFixRounds/testCommand 完全一致；`ox05-review.png` | PASS |
| OX06 | 跳过规划、关闭评审、轮数 0/5、测试留空/配置；观察阶段与判定 | 跳过规划/评审无对应阶段，测试留空无测试阶段且核对页提示未配置测试/未启用评审/人工核对且不伪造通过；轮数 0 仍执行 1 次初审进入 needs_review 且无 fix；轮数 5 生效并运行测试；`ox06-rounds-tests.png` | PASS |
| OX07 | 编辑后 Esc、主题/语言、多视图切换、看历史返回、后台任务事件、新建/复用替换取消；关闭重开 | 所有开关保留目标/测试/分工与选区焦点；后台任务完成不覆盖草稿；替换确认可取消保留旧草稿；localStorage/sessionStorage/config/run.json 未写入草稿；重开窗口为全新空草稿；`ox07-draft-memory-only.png` | PASS |
| OX08 | 核对返回、改目标重核对、Esc 关浮层、直接模式勾选后 Esc 再开、双击启动、过期票据 | 返回/修改后旧确认失效并展示新目标；直接授权 Esc 后重置且再次核对未勾选不可启动；同步双击只创建 1 个运行且载荷与确认一致；TTL 过期票据返回错误、0 运行、保留草稿不可重复提交并可返回编辑；`ox08-direct-reconfirm.png`、`ox08-expired-ticket.png` | PASS |
| OX09 | 真实临时 Git 子项目 `packages/app` + 本地 `node test.js`；模拟 Codex 驱动 PASS、FAIL→fix、测试失败、取消 | 确认后才创建运行/工作树；PASS 阶段 implement/review/test 完成 decision=ready 且未自动应用；FAIL→fix 阶段为 review FAIL→fix→review PASS；测试失败退出码 2、不可应用且主进程拒绝伪造应用；长流任务取消为 cancelled；原仓库快照全程未变；`ox09-pass-result.png` | PASS |
| OX10 | 1440×900/1240×780/900×560，中/英、深/浅，超长目标/路径，Tab 导航，Enter 换行 | 1240/1440 首屏完整可见目标/项目/分工/测试/底栏且无滚动；900 底栏可见不遮挡内容、内容区可滚动（scrollHeight 481/clientHeight 431）；无横向溢出；Tab 触及目标/项目输入/三角色/测试/预览并有焦点环；Enter 只换行不启动；`ox10-metrics.json`、`ox10-*.png` | PASS |
| OX11 | 运行长任务 A 时新开草稿 B；另一任务 C 完成；查看 C 详情再返回草稿继续并启动 | 后台 C 完成不覆盖 B 草稿与焦点；草稿标题/角标不计入真实运行计数；C 详情手动页签在后台事件中保持；返回草稿恢复内容/配置/选区；启动 B 只清理其草稿并保留其他运行；`ox11-isolated-draft.png` | PASS |
| OX12 | 复用已删除目录、失效 CLI、旧直接运行+长测试命令历史 | 删除目录保留预填并要求重选不回落；失效 Kimi 角色保持显示原因与明确替换，模板确认后修复；旧直接历史恢复工作树隔离、长命令完整预填并可展开编辑、核对页显示独立工作树且无旧直接授权；新运行使用新 runId、工作树隔离且原仓库不变；`ox12-deleted-dir-fixed.png`、`ox12-invalid-cli-fixed.png`、`ox12-reuse-direct-worktree.png` | PASS |

## 7. 与原型/设计稿的差异

- 生产界面不包含原型中的「演示环境」切换、固定 billing/demo 项目/历史、模拟提交说明与假终端；全部目录、项目记忆、最近项目、角色可用性、运行记录和补丁详情来自真实产品状态。
- 保留原型的布局、语言和状态语义，并补齐生产必需状态：探测中/异常/缺失说明与重试、自定义路径、缺失目录警告、直接写入二次授权、模板差异确认与撤销、替换草稿确认、项目详情展开、长测试命令展开、后台运行/角标与完整运行详情/应用流程。
- 内置 CLI 顺序按原型为 Codex/Claude Code/OpenCode/Kimi Code；自定义命令作为 CLIs 区的独立入口，预设以卡片并入同一组选项；与默认内置完全相同的预设去重，不同名称/参数/命令路径的预设保留。
- 核对页在核对前不创建运行或工作树；启动请求字段与核对摘要来自同一份不可变快照；直接写入每次核对重新确认。

## 8. 构建产物复查

- 临时构建目录：`C:\Users\Administrator\AppData\Local\Temp\cli-deck-build-Tf7Uuu\win-unpacked\CLI Deck.exe`（`electron-builder --win dir`）。
- 独立临时 userData 下由构建产物复查：
  - **U01**：在 `project-b` 启动首会话并追加第二会话，草稿/请求/两个实际进程 cwd 均为 B，`defaultCwd` 仍为 A；`built/built-u01-append.png`、`built/built-smoke.json`。
  - **U04**：Claude 卡/Codex 卡/Claude 预设切换、手填名保留、清空回自动名；`built/built-u04-switch.png`。
  - **U10**：900×560、1240×780、1440×900 实际内容尺寸下目录/CLI/记忆/启动可见且无默认滚动（900 为 2 列，1240/1440 为 4 列），中英深浅截图；`built/built-u10-*.png`、`built/built-smoke.json`。

## 9. 剩余问题与复验说明

- 未验证真实外部模型/账户能力（认证、余额、真实模型质量）；工作流引擎与界面链路仅由本地假 Codex/Claude 协议与真实本地测试命令验证。
- 未做物理输入法/读屏软件人工测试；未点击真实系统目录选择器（取消保持原值由测试环境钩子验证）。
- 未构建 NSIS/portable 安装包；旧 `dist/` 保持不变，仅按计划验证全新临时输出目录构建与启动。
- 复验命令：
  ```powershell
  $env:E2E_EVIDENCE_DIR = Join-Path $env:TEMP ("deck-launch-" + [guid]::NewGuid().ToString('N'))
  $env:E2E_TEST_FILTER = ''
  npm.cmd test
  npm.cmd run test:i18n
  npm.cmd run test:memory
  npm.cmd run test:workflow
  npm.cmd run test:e2e
  git diff --check
  ```
- 复验现场保留：工作区增量未提交；旧 `docs/acceptance/evidence/`、旧报告、`docs/design-20261216/`、`cls-local-zstd/`、旧 `dist/` 均未动；新证据在 `docs/acceptance/evidence-launch-v2/`。
