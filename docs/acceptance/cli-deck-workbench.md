# CLI Deck Workbench 升级验收报告

日期：2026-12-16  
工作区：`C:\development\workspace\tools`  
分支：`feature/orchestrator`

## 基线 / 最终 HEAD / 协作方式

- **基线**：交接包 `PLAN.md` 记录交接时 HEAD 为 `cd4be8f4e3808bee61bc03975b0628ef78209ef9`；本实施开工时工作区实际 HEAD 已为 `fe5e2df9cb59b271792ff50533bbae387b0676fc`（`Redesign workspace UI, add i18n and workflow view`）。交接验收文档记录的开发前基线结果为：`smoke-tests-ok (15 tests)`、`i18n-check-ok (384 keys in en + zh)`、`src`/`scripts` 18 个 JS 语法通过（本实施开工现场以基线快照、哈希与仓库状态复核；最终数值见下文实际结果）。基线快照保存在任务临时目录 `C:\Users\Administrator\AppData\Local\Temp\cli-deck-baseline\`（20 个源码/脚本文件的哈希和副本，不含真实用户日志或凭据）。
- **最终 HEAD**：`fe5e2df9cb59b271792ff50533bbae387b0676fc`，与基线相同。本实施**未执行任何 git commit、push 或发布**；`git diff --cached --stat` 为空。
- **实际协作方式**：**单实例执行**。本运行环境没有提供原生 Claude Code Agent Teams / TeamCreate 工具，无法按建议角色分派并行代理；因此由同一 Claude Code 实例按 PLAN 顺序完成集成、工作流核心、工作流视图、终端与记忆、测试与文档工作。最终重验在全部编辑停止后由同一实例执行，不是第二个独立人员或独立代理的交叉验收。

## 本次增量 / 保留的已有改动

### 保留的已有改动与现场保护

- 保留开工时工作区全部未提交/未跟踪代码，未使用 `reset`、`clean`、`stash`、`checkout` 覆盖或无关格式化；`cls-local-zstd/` 未触碰；`docs/design-20261216/` 只读未改动；既有 `dist/` 未改动（`dist/builder-debug.yml` 仍为 2026-06-09 00:53:01、800 bytes，`dist/win-unpacked/CLI Deck.exe` 仍为 2026-06-06 21:12:14、180849664 bytes；本次目录构建输出到临时目录）。
- 所有测试使用 `CLI_DECK_USER_DATA` 隔离的临时 userData、临时 Git 仓库、临时夹具与本地回显/假 CLI；未运行真实 AI 推理、未使用个人账号、未向真实项目记忆/仓库写入。
- 开工时已有未提交改动（`scripts/smoke-tests.js`、`src/main.js`、`src/preload.js`、`src/renderer/index.html`、`renderer.js`、`styles.css`、`README.md`、`README_EN.md`、`docs/CLI_DECK_PRD.md` 及未跟踪功能代码）均已保留并在其上小步修改。

### 对照基线快照的最终增量

与 `cli-deck-baseline` 快照相比，本实施涉及以下文件（基线中 gateway 5 个文件与 `scripts/check-i18n.js` 内容未变）：

- 修改（15 个）：`package.json`、`scripts/smoke-tests.js`、`src/main.js`、`src/preload.js`、`src/main/memory.js`、`src/main/pty-sessions.js`、`src/main/workflow/engine.js`、`src/main/workflow/git.js`、`src/main/workflow/store.js`、`src/renderer/i18n.js`、`src/renderer/index.html`、`src/renderer/renderer.js`、`src/renderer/styles.css`、`src/renderer/workflow-view.js`、`src/shared/session-utils.js`；另更新文档 `README.md`、`README_EN.md`、`docs/CLI_DECK_PRD.md`（`git diff --stat` 为 19 个已跟踪文件、16888 insertions / 7442 deletions；PRD 仅 13 行新增 / 11 行删除的有效内容改动）。
- 新增源码（2 个）：`src/main/workflow/apply-service.js`（预检/一次性确认/并发锁/目标复核/应用记录）、`src/main/workflow/decision.js`（是否可应用、缺失证据与人工确认项判定）。
- 新增测试与夹具（5 个）：`scripts/workflow-tests.js`、`scripts/memory-tests.js`、`scripts/e2e-tests.js`、`scripts/e2e-fake-cli.js`、`scripts/e2e-echo-cli.js`。
- 新增验收产物：`docs/acceptance/evidence/`（27 张唯一 E01 截图 + `e01-metrics.json` 中 28 条截图记录 + 其他 C/D/E 截图与最终日志）与本报告；不修改交接包。
- 主要功能增量：
  - **W01 隔离**：`inspectWorkspace`/预览与模式选择、目录/HEAD/模式/角色/轮数校验、隔离失败拒绝、直接模式显式确认与只读参考差异（不污染 Git 索引）、取消准备。
  - **W02/W03 评审证据与安全应用**：最终综述与 test/评审证据判定（缺失/跳过/截断/失败/超时/信号/启动失败/最后一轮 diff 变化）、预检票据与 ACK、并发锁、目标复核（分支/HEAD/补丁/相关文件/索引）、冲突/空/丢失/损坏/超大补丁拒绝、二进制与特殊路径支持、writing/uncertain/applied 持久化与重启恢复、旧 `apply(runId)` 签名拒绝；`preload` 新增 `getWorkflowDiffInfo`、`prepareWorkflowApply`、`applyWorkflow` 等白名单接口。
  - **W04/W05/U01/W06 工作流 UI**：侧栏/顶栏/视图栏外壳、深/浅主题、双语、新建表单（探测/预览/校验/草稿保留/防重复提交）、两套内置模板（Implement & review / Implement only，只回填表单、替换前确认、不自动运行）、运行列表与历史、阶段卡片、事件流合并与滚动跟随、手动 tab/阶段保留、延迟 diff/过期快照防护、按 decision 渲染待应用/人工/冲突/已应用/不确定对话框、可访问焦点与纯文本外部内容渲染。
  - **T01 终端**：真实 PTY 多会话平铺/聚焦/恢复、同名目录不串台、后台输出与尺寸恢复、会话菜单目标安全、Ctrl/Cmd+C 选中复制、rename 同步与冷启动渲染修复。
  - **H01 项目记忆**：当前/历史切换、搜索与工具/状态/失败因素筛选/重置、项目详情、JSON/Markdown 导出、删除默认保留 raw logs、过期日志清理、legacy 启动参数人工确认与目录缺失处理、错误项目/会话组合隔离、同一 cwd 的 20 条上限与 stopped/failed 状态。
  - **前端细节**：侧栏记忆卡片记录数不再竖排折行；终端深色主题滚动条配色；设置保留语言/主题/预设/默认目录/raw log 开关/大小/保留天数。

### 测试专用环境钩子

`src/main.js` 中存在两个仅在设置环境变量时生效的确定性测试钩子（未设置时完全惰性，不影响正常功能）：

- `CLI_DECK_TEST_REPLAY_STALE_STATE=1`：在运行快照 revision 前进后 250ms 重放上一份快照，用于验证 C02b 过期快照防护。
- `CLI_DECK_TEST_FIRST_DIFF_DELAY_MS=<ms>`：将首次 `workflow:getDiffInfo` 返回延迟指定毫秒（保留延迟前捕获的旧信息），用于验证 C02b 延迟旧 diff 不覆盖当前选择。

## 需求 ID 覆盖

| 需求 | 范围 | 主要验收 | 状态 |
| --- | --- | --- | --- |
| W01 | 隔离与启动预览 | A01–A05、C01、C05 | PASS |
| W02 | 评审与补丁资格 | B03–B07、C03、C06 | PASS |
| W03 | 预检、确认与写入 | B01–B10、C04、C06 | PASS |
| W04 | 新建与复用工作流 | C01、C05、E01 | PASS |
| W05 | 进度、失败、验收 | C02、C02b、C03、C04、C06 | PASS |
| W06 | 两个内置模板 | C05、E01 | PASS |
| T01 | 多终端 | D01–D03、D05、E01、E02 | PASS |
| H01 | 项目记忆 | D04、D06、E01 | PASS（E03 的独立 UI openPath 分支见未验项） |
| U01 | 外观、双语、可访问性 | E01、E02 | PASS（实际 IME/读屏未测，见未验项） |

## A · 启动与隔离

| ID | 实际输入 | 实际结果 | 证据路径 | 状态 |
| --- | --- | --- | --- | --- |
| A01 | 含未提交已暂存/未暂存/未跟踪内容的临时 Git 仓库；已提交的含空格与中文子目录；勾选隔离并预览/启动 | 预览列出真实根、子目录与基线；新 worktree 不含原未提交内容；implementer 与测试 cwd 为工作树目录；原仓库文件与暂存区哈希不变 | `docs/acceptance/evidence/logs/workflow.log`（`A01: worktree isolation from a dirty repo subdirectory (spaces + Chinese)`） | PASS |
| A02 | 非 Git 目录、Git 探测抛错、无 HEAD 仓库、worktree 创建失败分别请求隔离；主进程直调与 UI | 错误原因可区分（非仓库 / 探测失败 / `NO_HEAD` / 准备工作树失败）；零 createSession、零测试进程；哨兵文件未变；不派发角色或测试 | `docs/acceptance/evidence/logs/workflow.log`（4 条 A02 用例） | PASS |
| A03 | 非 Git 目录显式直接运行：省略确认再确认；测试脚本退出 3；另在 Git 原目录验证直接模式生成参考差异 | 未确认被拒绝；确认后真实退出 3、日志可见、不产生 apply 入口；Git 直接模式参考 diff 为 `EMPTY`/`OK` 且不改变索引 | `docs/acceptance/evidence/logs/workflow.log`（2 条 A03 用例） | PASS |
| A04 | 切换目录 A→B 后让 A 晚返回；预览后改变 HEAD；重复提交同一预览；重启重放；注入时钟验证 TTL；直接模式重复确认 | B 信息不被覆盖；过期输入/重复提交被拒绝；最多启动一次；直接模式需再次确认；重启后重放不自动执行 | `docs/acceptance/evidence/logs/workflow.log`（4 条 A04 用例） | PASS |
| A05 | 子目录仅存在于本地未跟踪文件；工作树路径越界；准备阶段取消；CLI 未安装/探测失败 | 不回退仓库根或原目录；越界被验证拦截；取消后不再派发后续阶段；不可用角色保留原因，重选后才可继续 | `docs/acceptance/evidence/logs/workflow.log`（5 条 A05 用例） | PASS |

## B · 应用与数据一致性

所有 B 用例均在仅属于测试的临时 Git 仓库中执行，记录工作区内容哈希、暂存条目、HEAD、分支与写入调用次数；拒绝用例同时覆盖主进程/真实 IPC，而非仅隐藏按钮。

| ID | 实际输入 | 实际结果 | 证据路径 | 状态 |
| --- | --- | --- | --- | --- |
| B01 | 规划 → 实现 → 初审 FAIL → 修复 → 复审 PASS → 测试 0 → 预检 → 取消 → 重新预检并确认 → 重启 | 预检/取消零写入；最终目标只出现确认差异，无关暂存/未暂存/未跟踪内容与暂存区不变，不新增提交；重启后 `appliedAt` 与已应用事实保留 | `docs/acceptance/evidence/logs/workflow.log`（`B01`） | PASS |
| B02 | 同一份可干净应用补丁配 running、failed、cancelled、needs_review、未知终态、直接运行；旧 `apply(runId)`、伪造路径、客户端 `canApply=true` | 全部拒绝写入；旧签名和客户端字段无效；主进程按真实状态/服务端 decision 判定 | `docs/acceptance/evidence/logs/workflow.log`（`B02`） | PASS |
| B03 | 0 轮初审 FAIL、超限、无结论、正文提及 PASS 但末行无结论、初审 PASS 后新增修复；正文提及 FAIL 但末行规范 PASS | 无合格最终评审时不可应用；正文中 FAIL 而最终规范 PASS 的有效情形仍通过 | `docs/acceptance/evidence/logs/workflow.log`（`B03`） | PASS |
| B04 | 测试配置非空但缺测试阶段、退出非零、超时、信号退出、进程启动失败；最后一轮 diff 改变 | 不当作跳过或成功；缺失/变化证据不能被确认勾选绕过 | `docs/acceptance/evidence/logs/workflow.log`（`B04`） | PASS |
| B05 | 分别明确跳过评审、测试、两者；仅跳过规划；评审输入差异被截断；不确认或 ACK 不匹配 | 缺失/截断原因逐项显示；不确认/不匹配拒绝写入；明确匹配 ACK 后才可写入；仅跳过规划不拦截 | `docs/acceptance/evidence/logs/workflow.log`（`B05`） | PASS |
| B06 | 预检后更换分支、移动 HEAD、更换补丁、编辑涉及文件但 Git 状态字母不变、改变相关索引内容；跨运行票据 | 旧票据一律拒绝并要求重新核对；跨运行票据不可用；无关 WIP 未被清理 | `docs/acceptance/evidence/logs/workflow.log`（`B06`） | PASS |
| B07 | 实际冲突、空补丁、丢失、输出超限、二进制补丁、损坏补丁；含空格/中文路径、新增/删除/改名 | 冲突/空/丢失/损坏/超限明确区分且禁止部分写入；含空格中文/新增/删除/改名精确应用；**二进制补丁被明确捕获、以二进制标识展示并逐字节应用**（支持能力高于“视为不支持拒绝”，见偏差说明） | `docs/acceptance/evidence/logs/workflow.log`（4 条 B07 用例） | PASS |
| B08 | 同运行并发双击同票据；不同任务同目标并发；注入时钟下票据过期、窗口绑定与重放 | 同一意图最多一次写入；竞争者在目标锁处拒绝/重新核对；过期/重放/跨窗口票据拒绝 | `docs/acceptance/evidence/logs/workflow.log`（3 条 B08 用例） | PASS |
| B09 | 注入 writing 记录保存失败；Git 执行中断；Git 成功但结果保存失败；重启 | 写前失败零写入且可重新预检；中断/保存失败进入 `uncertain`，不自动再次应用；重启可见真实状态并人工核对 | `docs/acceptance/evidence/logs/workflow.log`（3 条 B09 用例） | PASS |
| B10 | 旧版本运行、已有 `appliedAt`、损坏 JSON、重启时仍 running、旧产物无可靠 hash | 其他任务仍可加载；既有成功事实保留；打断状态如实显示；缺证据只读；历史配置可复用 | `docs/acceptance/evidence/logs/workflow.log`（`B10`） | PASS |

## C · 工作流页面与原生桥接

| ID | 实际输入 | 实际结果 | 证据路径 | 状态 |
| --- | --- | --- | --- | --- |
| C01 | 真实 Electron 打开 Workflows/新建：空表单到启动、切换角色、0/5 轮、无效值、切目录、模拟 Gateway | 字段/权限/预览一致；错误保留草稿不丢；提交只创建一次；启动成功与运行成功分离；截图见 `c01-new-dialog.png`、`c01-preview.png` | `docs/acceptance/evidence/logs/e2e.log`、`c01-new-dialog.png`、`c01-preview.png` | PASS |
| C02 | 两个交错任务推送；滚离尾部、查看旧阶段、切换任务；延迟旧 diff 与旧快照；多轮顺序/耗时 | 不串运行、不丢手动选择、不跳回底部；回到最新有效；多轮顺序与耗时正确；截图 `c02-events-paused.png`、`c02-multi-round.png`、`c02-run-b-diff.png` | `docs/acceptance/evidence/logs/e2e.log`、对应截图 | PASS |
| C02b | 设置 `CLI_DECK_TEST_FIRST_DIFF_DELAY_MS=1200`、`CLI_DECK_TEST_REPLAY_STALE_STATE=1`；B 延迟期间切 A 并加载 A diff，等待旧响应/旧快照到达 | 旧 B diff 响应被丢弃，A 标题/文件/加载态不受影响；重放旧快照被 revision 防护忽略；切回 B 显示真实 feature.txt | `docs/acceptance/evidence/logs/e2e.log`（`C02b`） | PASS |
| C03 | 失败历史冷启动，依次含准备失败、测试失败、评审缺失、成功有差异、无差异 | 首屏分别出现原因、日志、评审、差异、摘要；无事件历史不伪造消息也不默认落空页；截图 `c03-cold-nodiff-summary.png` | `docs/acceptance/evidence/logs/e2e.log`、`c03-cold-nodiff-summary.png` | PASS |
| C04 | 测试与智能体运行时分别停止（先取消确认再确认）；关闭重开；后台长流任务继续；PID 检查 | 正在停止到真实 `cancelled`，无新阶段，受控残余测试/代理进程均已退出；后台任务未被误停并最终自然 completed；重启后状态如实保持；截图 `c04-stop-confirm.png`。说明：全量回归首次因测试夹具后台流仅 9.75s 在慢机负载下先完成而导致断言过严，已将夹具改为 300×100ms（约 30s）与 40s 等待后通过；产品行为是后台任务自然完成、未被误停 | `docs/acceptance/evidence/logs/e2e.log`、`c04-stop-confirm.png` | PASS |
| C05 | 复用旧直接模式与缺少角色历史；切两个模板，手工更改，再启动 | 原目标与目录保留、原命令可核对；新任务默认隔离且不使用旧 run ID；角色缺失明示；模板不执行、不自动覆盖未确认内容；截图 `c05-reuse-missing-role.png` | `docs/acceptance/evidence/logs/e2e.log`、`c05-reuse-missing-role.png` | PASS |
| C06 | 真实页面完成 B01、B05、B07 对话框流程；极长路径、含 HTML 符号的错误和模型输出 | 与 05/09/10 稿一致：预检未完成不可写入；确认项默认未勾选且不符不可提交；外部内容按文本展示无 HTML 注入；冲突/人工确认状态与结束后工作区一致；截图 `c06-apply-confirm.png`、`c06-apply-success.png`、`c06-conflict.png`、`c06-long-html-confirm.png`、`c06-manual-confirm.png` | `docs/acceptance/evidence/logs/e2e.log`、对应截图 | PASS |

## D · 终端与记忆

| ID | 实际输入 | 实际结果 | 证据路径 | 状态 |
| --- | --- | --- | --- | --- |
| D01 | 真实 PTY 启动 4 个带唯一前缀的本地回显进程，同名目录，按 A→B→A 快切并发送不同文本 | 输入只到目标进程，无串输入；光标/边框/侧栏/状态输入目标一致；无重复监听或重复粘贴；截图 `d01-four-sessions.png` | `docs/acceptance/evidence/logs/e2e.log`、`d01-four-sessions.png` | PASS |
| D02 | 进入聚焦，后台 tick 持续输出；切工作流再切回、缩放、恢复平铺；打开菜单后切会话 | 后台输出可查、PID 不变、尺寸恢复；菜单只作用于原目标；已消失目标安全失效 | `docs/acceptance/evidence/logs/e2e.log`、`d02-focus.png` | PASS |
| D03 | 复制、重命名、复制命令、重启、退出、清理已退出、关闭最后一个、快速启动、自定义预设 | 对象与确认一致；清理不影响存活进程；空态可继续新建；退出后不再发输入；重命名与重启配置一致 | `docs/acceptance/evidence/logs/e2e.log`（`D03`） | PASS |
| D04 | memory-off 会话实际输入、退出、复制和重启；`rawLogsEnabled=false` 且单次记录开启：实际输入/退出后检查文件流与项目记忆 | 关闭记忆组无新 raw log、无 summary、无项目记忆更新；全局 raw log 关闭组保留 summary 与项目记忆，raw log 仅有头部/不含输入输出（与 UI 警示一致）；截图 `d04-rawlogs-warning.png` | `docs/acceptance/evidence/logs/e2e.log`、`d04-rawlogs-warning.png` | PASS |
| D05 | 含空格/中文的 node 回显程序路径、空参数、中文、嵌套引号、尾随反斜杠等；移走 summary；旧格式与缺失目录 | 通过 `FAKE_CLI_ARGV_REPORT` 验证实际 argv 逐项相同；旧格式必须人工确认；缺失目录可更换；重开前不自动启动；截图 `d05-legacy-dialog.png` | `docs/acceptance/evidence/logs/e2e.log`、`d05-legacy-dialog.png` | PASS |
| D06 | 混合多项目夹具（A 22 次会话含 build fail/timeout/stopped，B 2 次含 custom mytool 与 secret 参数，C 1 次）；启动与手动清理、筛选、重置、导出、删除、错误组合 | 启动清理过期 log 保留 meta；手动清理仅删过期 log；当前/历史切换与工具/状态/失败因素筛选、重置符合范围；导出 Markdown/JSON 内容正确且仅含项目 A，20 条上限；默认删除保留 raw logs，带文件删除移除日志；错误 projectKey/sessionId 组合拒绝且不泄露其他项目；删除后查询为 null/不可搜索 | `docs/acceptance/evidence/logs/e2e.log`（`D06`） | PASS |

## E · 设计、兼容与发布证据

| ID | 覆盖 | 实际结果 | 证据路径 | 状态 |
| --- | --- | --- | --- | --- |
| E01 | 1440×900、1240×780、900×560；中文/英文；深/浅主题；系统跟随；Windows 实际内容区 | 实际窗口：outer 1240×781、内容 1226×743 CSS（DPR 1.25，物理约 1533×929），屏幕 1536×864、可用 1536×816；另通过 CDP Emulation `deviceScaleFactor=1` 在 1440×900、1240×780、900×560 复现三种视口。生成 27 张唯一截图（`e01-metrics.json` 记录 28 条，其中 `e01-zh-light-1440-workflows.png` 覆盖采集两次；覆盖 zh-light、en-dark 三主视图/新建会话/新建工作流/应用确认/人工确认/冲突/记忆历史与详情，zh-auto 系统深/浅）与 `e01-metrics.json`；所有布局检查 `docOverflowX=0`、`bodyOverflowX=0`、关键控件无越界/无重叠、对话框完整且底部控件可见；系统跟随通过 `Emulation.setEmulatedMedia prefs-color-scheme dark/light` 验证 dataset.theme 切换（未修改真实 Windows 系统主题）。视觉对照 01/02/04/05/06/09/10 稿检查了侧栏/顶栏/终端/工作流/记忆/对话框；最后 UI 检查修复了侧栏记忆记录数竖排折行与终端深色滚动条 | `docs/acceptance/evidence/e01-*.png`、`docs/acceptance/evidence/e01-metrics.json`、`docs/acceptance/evidence/logs/e2e.log` | PASS |
| E02 | 键盘导航、焦点返回、菜单 Esc、中文输入、选中复制、减少动态效果、无障碍名称 | 真实 Electron 中扫描可见交互控件均具可访问名称；Tab 14 次覆盖导航并出现 >=1.5px solid 焦点环；鼠标点击打开会话对话框、检查 `aria-labelledby` 与按钮名称、Esc 关闭并恢复焦点到触发按钮；会话菜单打开首项获焦、Esc 关闭并恢复焦点；通过 CDP `Input.imeSetComposition` + `Input.insertText` 在目标输入框验证中文组合输入与单次提交（合成 IME 事件，非物理输入法）；终端真实鼠标拖选后 Ctrl+C 复制内容等于 `term.getSelection()` 且含 READY（结束后恢复剪贴板）；`prefers-reduced-motion: reduce` 下动画/过渡计算值 <=1ms；工作流对话框扫描通过 | `docs/acceptance/evidence/logs/e2e.log`；未生成静态截图替代输入法/读屏声明 | PASS（实际中文输入法/读屏未测，见未验项） |
| E03 | smoke、i18n、语法、最终增量审查、Windows 目录构建与临时数据启动 | smoke 16 tests、workflow 30 tests、memory 13 tests、e2e 15 tests 通过；`check-i18n.js` 输出 `i18n-check-ok (940 keys in en + zh)`；`src`+`scripts` 共 26 个 JS 文件 `node --check` 通过；`git diff --check` 通过；目录构建与临时 userData 启动见“Windows 目录构建与启动”一节 | `docs/acceptance/evidence/logs/*.log`、`docs/acceptance/evidence/logs/built-app-launch.json`、`docs/acceptance/evidence/e03-win-dir-launch.png` | PASS |
| E04 | 最终现场对照 | 见“最终现场（E04）”一节：分支/HEAD 未变、无暂存改动、无提交/推送；保留 `cls-local-zstd/`、设计包只读、`dist/` 时间戳不变；所有验收证据来自最终工作区 | 本报告、`docs/acceptance/evidence/` | PASS |

## 离线逻辑与模拟 Gateway

- 所有 AI 交互均由本地假 CLI（`scripts/e2e-fake-cli.js`、`scripts/e2e-echo-cli.js`）和测试内 fixture Gateway 驱动；未登录或调用真实 Claude Code / Codex / Kimi / OpenCode 账号，不产生外部费用。
- `scripts/smoke-tests.js`（16 tests）：session utils、记忆服务、进程工具、PTY 目录拒绝、Gateway ACP/Claude/Codex 协议与取消/多轮复用、Workflow Engine 全流程/超限/取消/直接模式/非法输入。
- `scripts/workflow-tests.js`（30 tests）：A01–A05、B01–B10 全部离线逻辑与真实临时 Git 组合。
- `scripts/memory-tests.js`（13 tests）：结构化 argv 保留、recorder raw/summary/项目记忆策略、rawLogsEnabled 全局关闭、日志大小截断、signal stopped、20 条上限与项目隔离、搜索筛选、legacy 启动配置、导出/默认保留 raw logs 删除、过期清理、带空格程序路径 PTY 精确 argv、并发四终端路由。

## 真实临时 Git 与文件副作用

- 工作流 A/B 测试与 C01–C06/E01 夹具全部创建于系统临时目录，内含带空格/中文路径、脏工作区、子目录、无 HEAD、非 Git、损坏 JSON、旧格式 run 等；每个写入测试记录工作区/索引哈希、HEAD、分支和写入次数，并在断言后清理临时目录。
- 应用写入仅发生在测试专用临时目标仓库；未对 `C:\development\workspace\tools` 或 `cls-local-zstd/` 执行任何测试补丁、worktree 或提交。真实仓库的 `git status` 在最终现场保留原始未提交状态。

## 真实 Electron / preload / PTY

- `scripts/e2e-tests.js` 启动真实 Electron 31.7.7（源码入口，经 `CLI_DECK_USER_DATA` 隔离 userData、临时配置文件预置语言/主题/默认目录），通过 CDP 连接真实 renderer、`window.cliDeck` preload 白名单和真实 `node-pty` 回显/假 CLI 子进程。
- 15 个 E2E 用例：C01、C02、C02b、C03、C04、C05、C06、D01–D06、E01、E02。全量运行的最终结果与耗时见 `docs/acceptance/evidence/logs/e2e.log`（本次最终全量日志以文件末尾 `e2e-tests-ok (15 tests)` 为准）。

## 双语与视觉对照

- `i18n-check.js` 校验 en/zh 词条 940 keys 一致；E01 展示中文浅色、英文深色、中文 auto 系统深浅模式，E02 验证中文组合输入与焦点文案；语言/主题即时切换在 E01/E02/C/D 用例中贯穿运行状态、错误、工作流事件与记忆摘要。
- 视觉对照按设计交接包主稿与补图：1440/1240/900 三档无水平溢出、无关键按钮遮挡/重叠、对话框可完整操作；长 CJK 路径、长运行目标与错误在窄窗截断/滚动；最终修复后的侧栏记忆卡片计数与终端深色滚动条截图已重新生成。

## Windows 目录构建与启动

- **命令**（Windows 目录构建，输出覆盖到全新临时目录，未指向既有 `dist/`）：
  ```powershell
  npm.cmd run build:dir -- "--config.directories.output=C:/Users/Administrator/AppData/Local/Temp/cli-deck-build-20261216171631"
  ```
- **结果**：退出码 0；electron-builder 24.13.3 / Electron 31.7.7 / win32 x64；输出目录 `C:\Users\Administrator\AppData\Local\Temp\cli-deck-build-20261216171631`，包含 `win-unpacked\CLI Deck.exe`、`resources\app.asar`（5569909 bytes，2026-12-16 17:16）与 `resources\app.asar.unpacked\`；完整输出见 `docs/acceptance/evidence/logs/build-win-dir.log`。既有 `dist/` 时间戳/大小保持不变（见 E04 最终现场）。
- **临时数据启动验证**：使用独立临时 `CLI_DECK_USER_DATA=C:/Users/Administrator/AppData/Local/Temp/cli-deck-build-userdata-20261216171658` 直接启动打包后的 `CLI Deck.exe`，通过 CDP 连接确认应用**真实启动并渲染**：`ok=true`、`ready=true`、`document.readyState=complete`、`#app-shell` 存在、`window.cliDeck` preload 键 32 个、`getWorkflowState` 为函数、标题 `CLI Deck`、URL 指向打包 `app.asar/src/renderer/index.html`、默认视图 `terminals` 且中文界面正文可见。实际窗口尺寸 outer 1240×781、内容区 1226×743 CSS、DPR 1.25（物理截图 1533×929）；隔离 userData 中生成了测试配置 `config.json` 与缓存文件。完整结果 `docs/acceptance/evidence/logs/built-app-launch.json`，实时打包应用截图 `docs/acceptance/evidence/e03-win-dir-launch.png`。验证进程已关闭，无残留测试进程。

## 外部服务与其他平台未验项

- **真实 AI 推理/登录**：未验证任何真实 Claude Code、Codex、Kimi Code、OpenCode 的登录态、真实模型输出、用量/计费或真实网络故障；只验证了协议适配器在模拟进程/夹具 Gateway 下的行为。
- **真实系统主题与输入法/读屏**：系统跟随通过 CDP `prefers-color-scheme` 仿真验证，未修改 Windows 个人化主题；中文输入通过 CDP IME 组合/提交事件验证，未在物理输入法与真实屏幕阅读器（NVDA/Narrator 等）中测试；未测触屏/高对比度系统模式。
- **未运行/打开外部应用的动作**：`openPath` 打开工作区、日志、外部编辑器/资源管理器的真实系统弹窗未在自动测试中真实拉起（避免副作用）；导出 Markdown/JSON 的核心 IPC 已验证真实文件内容与 UI toast，打开导出文件的外部动作在测试中仅在允许覆盖 preload spy 时验证目标路径（contextBridge 不可覆写时该可选分支跳过）。
- **其他平台**：未在 macOS/Linux 构建或运行；`build:mac` 未执行。Windows NSIS installer / portable 目标未打包（只执行 `build:dir` 目录构建，避免网络/NSIS 缓存与改动既有 `dist/`）。
- **真实用户数据**：未使用或迁移真实 `userData`、真实项目记忆、个人日志或凭据；旧版本兼容数据均为测试夹具。

## 缺陷、阻断和复现步骤

- **最终验收范围内未发现未解决的阻塞缺陷**；以下为实施/验证过程中发现并已修复的问题：
  1. 终端冷启动首屏未渲染终端视图、重命名未同步 `sourceConfig`（导致重复/重启回退）、会话菜单在目标消失后可能作用于旧目标：均在 `renderer.js` 修复并由 D01–D03 回归覆盖。
  2. 终端选中复制缺少 Ctrl/Cmd+C 处理（原先仅右键菜单）：在 xterm 自定义按键处理器中补全，无选中时 Ctrl+C 仍透传 CLI；E02 用真实鼠标拖选 + 剪贴板验证。
  3. 侧栏记忆卡片记录数在长路径下竖排折行、深色终端滚动条颜色不匹配：在 `styles.css` 修复，E01 重新生成截图并通过布局检查。
  4. C04 全量回归首次失败：后台长流夹具默认时长不足，慢负载下后台运行在停止测试检查前已自然完成（并非被误停）；已加长夹具到约 30s 并调整等待，C04 单跑与全量均通过。复现旧失败方式：移除 `CLI_DECK_TEST_*` 之外仅靠 130×75ms 夹具在满载全量 E2E 下运行 C04；当前测试代码已修正。
- **已知偏差/限制**：
  1. B07 对二进制补丁采取**明确支持并逐字节应用**（高于验收文字中“二进制不受支持”的保守预期）；其余损坏/空/丢失/冲突/超限仍拒绝且不部分写入。
  2. 直接运行模式（非隔离）不可应用，仅产生只读参考差异，符合 W01/P0 约束。
  3. `rawLogsEnabled=false` 时保留 summary 与 project memory，raw log 仅创建头部元信息而**不记录输入输出**；该策略与 UI 警示一致并由 D04 验证。
  4. 系统跟随主题使用 CDP 仿真而非真实 OS 设置变更；目标视口截图使用 CDP 设备参数仿真（实际窗口尺寸另存于 `e01-metrics.json`）。
  5. 单实例执行与同一实例最终重验的限制见开头“实际协作方式”；本报告不将其表述为独立第二方验收。

## 最终现场（E04）

- **分支 / HEAD**：`feature/orchestrator...origin/feature/orchestrator`，`git rev-parse HEAD` = `fe5e2df9cb59b271792ff50533bbae387b0676fc`（与开工时相同）。未执行 commit、push 或发布；`git diff --cached --stat` 为空（无暂存改动）。
- **已跟踪修改（19 个）**：`README.md`、`README_EN.md`、`docs/CLI_DECK_PRD.md`、`package.json`、`scripts/smoke-tests.js`、`src/main.js`、`src/main/memory.js`、`src/main/pty-sessions.js`、`src/main/workflow/engine.js`、`src/main/workflow/error.js`、`src/main/workflow/git.js`、`src/main/workflow/store.js`、`src/preload.js`、`src/renderer/i18n.js`、`src/renderer/index.html`、`src/renderer/renderer.js`、`src/renderer/styles.css`、`src/renderer/workflow-view.js`、`src/shared/session-utils.js`；`git diff --stat` 为 16888 insertions / 7442 deletions。
- **未跟踪新增/保留项**：新增 `src/main/workflow/apply-service.js`、`src/main/workflow/decision.js`、`scripts/e2e-tests.js`、`scripts/e2e-fake-cli.js`、`scripts/e2e-echo-cli.js`、`scripts/memory-tests.js`、`scripts/workflow-tests.js`、`docs/acceptance/`（本报告 + 45 张 PNG + `e01-metrics.json` + `logs/` 下 7 个日志/JSON 文件；evidence 下共 53 个验收文件，含报告共 54 个文件）；保留既有未跟踪目录 `cls-local-zstd/`（状态仍为 `??`）。
- **既有并发/初始改动保留**：开工前的 Gateway、工作流、记忆、双语与界面未提交代码均保留并继续演化；`docs/design-20261216/` 在工作区无 git 改动（只读交接包未修改）；`docs/CLI_DECK_PRD.md` 仅 13 行新增 / 11 行删除的有效内容变化且 `git diff --check` 通过（exit 0）。
- **保护项复核**：既有 `dist/builder-debug.yml`（2026-06-09 00:53:01，800 bytes）与 `dist/win-unpacked/CLI Deck.exe`（2026-06-06 21:12:14，180849664 bytes）时间戳/大小与开工前一致；未触碰真实 userData、真实项目记忆、个人日志或凭据；未安装全局工具；未连接付费 AI 服务。
- **最终检查**：`i18n-check-ok (940 keys in en + zh)`、`src`+`scripts` 26 个 JS `node --check` 全部通过、`git diff --check` exit 0；`npm.cmd test` -> `smoke-tests-ok (16 tests)`；`node scripts/workflow-tests.js` -> `workflow-tests-ok (30 tests)`；`node scripts/memory-tests.js` -> `memory-tests-ok (13 tests)`；`node scripts/e2e-tests.js` 全量 -> `e2e-tests-ok (15 tests)`（C01/C02/C02b/C03/C04/C05/C06/D01–D06/E01/E02 全部通过）。日志位于 `docs/acceptance/evidence/logs/`。
- **进程清理**：最终检查 PowerShell 查询 `node.exe` / `electron.exe` / `CLI Deck.exe` 中匹配测试/构建/临时夹具的进程，无输出（无残留测试或打包启动进程）。
- **已知偏差与未验证项**：见“外部服务与其他平台未验项”与“缺陷、阻断和复现步骤”；无未解决的 FAIL/BLOCKED 验收项。