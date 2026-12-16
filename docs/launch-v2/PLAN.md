# CLI Deck 终端启动与任务编排第二轮实施计划

**计划已合并。** 同步执行 [任务编排实施计划](orchestrator/PLAN.md)。M0 一并复现 F0，M1 与 F1 共用目录和草稿来源，M2 保住终端草稿，M3 同步落地 F2 的全页编排，F3 校验与启动完成后再做 M4/F4。最终需覆盖 U01–U11 与 OX01–OX12 共 23 组。若多人协作，renderer.js、index.html、样式、i18n 与 E2E 由明确的单一负责人集成。

目标是让用户可靠地在指定项目启动第一个和第二个 CLI。按 [PRD](PRD.md) 的 L01–L05 执行。本轮增量以当前未提交实现为起点。第一轮交接包与验收报告只供回归参考。

## M0 · 建立基线，先把漏测行为写成测试

1. 在 C:\development\workspace\tools 核实分支、HEAD、工作区、暂存区和未跟踪文件。交接时 feature/orchestrator，HEAD fe5e2df。保护现有 src、scripts、package.json、docs/acceptance 和未跟踪的 apply-service.js、decision.js、全部测试夹具。不能只基于 HEAD 开发。不得碰 cls-local-zstd、个人配置与日志、旧 dist、第一轮设计或本轮设计依据。
2. 先查看现状截图、原型和当前应用。测试使用全新 CLI_DECK_USER_DATA、独立 E2E_EVIDENCE_DIR、临时 Git 和本地回显 CLI。不要对真实项目执行工作流或连接外部 AI。现有 e2e-tests.js 在未指定证据目录时会覆盖上一轮 evidence，必须改用新目录。
3. 扩展现有脚本的 setupTestEnvironment、launchElectron、openNewSessionDialog、fillSessionDialog、sessions、shot 等辅助函数。先验证 U01、U03、U04、U06 的失败基线。测追加默认目录时，提交前不得替测试对象重新填入正确 cwd。

## M1 · 启动目录统一（P0，L02）

- 代码入口为 [openSessionDialog](../../src/renderer/renderer.js#L1863)、[顶栏](../../src/renderer/renderer.js#L2763)、[底栏](../../src/renderer/renderer.js#L2890)、[工作流 defaultCwd](../../src/renderer/workflow-view.js#L4069)。目前新建草稿及 preset 分支读取 state.defaultCwd，工作流默认先取 active.cwd，工作流无记录的面包屑却取设置值。
- 建议提取唯一纯函数 resolveLaunchContext。输入为 intent、显式来源记录、当前记忆项目、选中会话、空态草稿和设置默认值。输出 {cwd, source, memoryEnabled, needsDirectory}。按 PRD 的来源表覆盖新建、重启、复制、复用和只读详情。空字符串、丢失目录不得由底层悄悄替换成 home。
- 通过现有 window.cliDeckUI 提供窄方法给工作流。明确区分「当前查看的运行」和「即将创建的任务」。获取一次打开时快照，用户编辑后的值优先。目录更换、取消或刚启动时刷新相应面包屑和状态栏。所有入口只读用户设置，不写 defaultCwd。
- [PTY 启动入口](../../src/main/pty-sessions.js#L17)已有校验、结构化命令和 recorder 开关，保留主进程最后校验。测试同时检查显示、IPC、回显进程的 process.cwd()，用真实目录比对。完成 U01–U03。

## M2 · 草稿切换与参数（P0，L03）

- 检查 [selectCli / applyPreset](../../src/renderer/renderer.js#L2064) 及 [submit](../../src/renderer/renderer.js#L2134)。当前会无条件清空参数，名称仅在空白时填入。建议把进入首屏、新建弹窗和预设切换接到同一草稿逻辑，启动只保留一个提交函数。
- 共享字段为 cwd、memoryEnabled、nameMode、customName、selectedKey、pending；按选项缓存 Map<key,{command,args}>。区分默认 CLI、用户预设和自定义；同类不同参数的预设不可共用 key。只在本次草稿生命周期保留，不写本地存储。切换前保存，重复选择直接返回。
- nameMode 为 auto 时用选项标题派生显示名，用户主动修改后切到 manual，清空回到 auto。启动标签根据实际可执行配置显示，标题与真实 CLI 身份分别表达。历史/复制有自定义名的保留。提交前复制 args 数组，不通过展示字符串重新拆分。
- 防重复提交，失败继续编辑，成功再关闭。原有重启路径继续保证替代进程创建失败时不先关旧进程。完成 U04–U05。

## M3 · 首屏、追加窗口与可用状态（P1，L01/L04/L05）

- [index.html 终端区域](../../src/renderer/index.html#L117)、[renderQuickStart](../../src/renderer/renderer.js#L1740)、[现有双重选择控件](../../src/renderer/renderer.js#L2201)、[样式](../../src/renderer/styles.css#L1625) 和 [翻译](../../src/renderer/i18n.js) 是主要改动面。首屏与弹窗共用真实控件逻辑。保留用户预设和高级命令编辑，移除仅空态下重复的按钮与无效状态。
- 复用 [preload 白名单](../../src/preload.js) 的 selectDirectory、listProjectMemories、probeAgents 和 createTerminal。项目列表取 [memory.js](../../src/main/memory.js#L397) 已有 cwd、lastSeen 等最小展示字段，避免把摘要、参数和输入渲染到首屏。禁用记忆不产生新最近项目。异步列表返回不得覆盖当前草稿。
- 与 [工作流探测](../../src/renderer/workflow-view.js#L5434) 共享请求和最近结果，去重正在执行的请求，手动刷新有序更新。区分命令缺失与探测失败，使用稳定字段并支持重试。严禁因首屏加载执行用户自定义 CLI。调用现有工作流探测时不得削弱 original role 校验。无需引入新后端或更换框架。
- DOM 更新用现有安全节点构造与 i18n，切换语言、主题、目录状态或异步探测时不丢焦点和草稿。若拆出渲染层 JS，更新 index.html 加载次序和 scripts/check-i18n.js 覆盖。小窗口验证实际 Electron 内容区，不能只截大图缩小。完成 U06–U11。

## M4 · 集成与独立验证

现有 [D03 空态测试](../../scripts/e2e-tests.js#L3084) 检查固定卡片数、空态文案、点击弹窗等旧结构。迁移为用户行为验证。保留关闭最后一个、可选定制预设、可核对实际参数、点击选择不自动执行等语义。同步审查 D01–D06、E01/E02 里用顶栏按钮或第一个 input 猜命令的辅助函数，为目标和控件增加稳定的测试属性，不为通过测试保留重复的隐藏表单。

| 用例 | 操作 | 验收结果 |
| --- | --- | --- |
| U01 | 默认 A，在 B 启动真实回显 PTY，普通新建第二会话，不改 cwd | 草稿、请求、实际第二进程均为 B。第一进程 PID 未变，设置仍为 A |
| U02 | 当前 B，记忆查看 C；复制或重启 B；历史路径失效；同名目录；切换目录后取消 | 新建采用 C，复制或重启仍用 B，来源缺失要求人工更换，取消不修改原值 |
| U03 | 空态选 B 或有活动 B，无工作流记录。新建工作流，复用另一条历史 C | 无记录时顶栏、底栏、表单、预览指向 B。复用展示 C，独立隔离及确认逻辑不变 |
| U04 | Codex 卡→Claude CLI；再测 Codex 卡→Claude 预设；手填交叉评审再切换；清空名称 | 自动名随 CLI 更新，手填名保留，清空恢复自动名。实际命令和标题吻合 |
| U05 | 自定义预设带空串、空格、中文与引号；重复选择，再切别的选项并返回 | 相同选择无副作用，不串参数，返回原数组，真实 argv 逐项一致 |
| U06 | 故意不提供 kimi，版本超时、重试、延迟旧结果、用户自定义路径 | 缺失不冒充可用，异常不误判未安装，支持替代路径。不会自动执行自定义命令或改用户选择 |
| U07 | 冷启动、无历史、多项目、删除记录、无效目录、同名项目、最后一个终端关闭 | 空态一个启动主动作；最近项目准确，选择不运行；默认 A 不被改写。失效目录可更换 |
| U08 | B 关闭记忆，继续在 B 追加、复制、重启，实际输入后退出。另测手动开启 | 继承关闭时无新增日志、摘要、项目记录或额外最近路径。显式开启仅作用于选定会话 |
| U09 | 目录无效、连点、提交中按 Enter、真实进程立刻非零退出 | 最多一次创建。失败保留可纠正配置或明确退出码；不丢旧会话 |
| U10 | 900×560、1240×780、1440×900，中文/英文、深浅色、长路径、键盘导航 | 基础状态无须滚动即可确认目录、CLI、记录与启动；焦点明确，无按钮遮挡。提交截图及实际内容尺寸 |
| U11 | 其他终端退出、后台探测或主题变化时正在编辑草稿；多面板切换 | 输入、目录、记录与焦点不被异步覆盖，既有 PTY 不重启、不串台 |

建议运行以下 PowerShell 命令，按实际结果报告，不得在失败后宣称整套通过。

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

逐项保存退出码与摘要。仅在全新临时输出目录做 Windows 目录构建。用隔离 userData 启动构建产物复查 U01、U04、U10。报告放 docs/acceptance/cli-deck-launch-v2.md 和独立证据目录，保留旧报告。按 PASS/FAIL/BLOCKED/NOT RUN 列 U01–U11，附实际输入、输出、截图、测试命令与环境。区分假 CLI、真实 PTY、临时 Git、外部模型及打包证据。无需调用真实外部模型。
