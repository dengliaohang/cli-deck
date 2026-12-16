# CLI Deck 实施计划 · Claude Code 执行

工作目录 `C:\development\workspace\tools`。以启动时现场文件为准。此计划对应 [PRD](PRD.md)、[架构](ARCHITECTURE.md)、[设计规范](DESIGN.md) 和 [验收用例](ACCEPTANCE.md)。各阶段可连续推进，不需要每步等待用户确认。

## 0. 基线与协作

交接时分支 `feature/orchestrator`，HEAD `cd4be8f4e3808bee61bc03975b0628ef78209ef9`。大量当前功能只在本地未提交文件中，单独从 HEAD 新开干净目录会丢失现有 Gateway、工作流、翻译和终端改造。

| 交接时状态 | 内容 |
| --- | --- |
| 已跟踪且有改动 | README.md、README_EN.md、docs/CLI_DECK_PRD.md、scripts/smoke-tests.js、src/main.js、src/preload.js、src/renderer/index.html、renderer.js、styles.css（后两项同属 src/renderer） |
| 未跟踪的功能代码 | scripts/check-i18n.js、src/main/、src/shared/、src/renderer/i18n.js、src/renderer/workflow-view.js |
| 只读与范围外 | docs/design-20261216/ 设计交接包；cls-local-zstd/ 独立目录；用户数据、缓存、既有构建产物 |

**保护现场。** 记录分支、HEAD、git status --short --branch、git diff --stat、git diff --cached --stat、相关未跟踪文件清单。把相关源码与测试的初始副本或哈希保存在任务临时目录，方便区分本次增量，避免复制用户日志与凭据。已有改动上小步编辑。禁止 reset、clean、stash、checkout 覆盖、无关格式化、自动提交、推送或发布。出现并发改动先重新读取、合并，再继续互不冲突的任务。只在专门生成的临时测试仓库中执行测试需要的提交、工作树与补丁写入。

推荐一个负责人统一集成。原生 Claude Code Agent Teams 可用时按下面边界分工，单实例时按同样的顺序串行完成。不要用丢失现场文件的隔离副本，也不要多人同时改一个文件。

| 负责人 | 独占修改面 | 输出 |
| --- | --- | --- |
| Lead / 集成 | src/main.js、src/preload.js、共享契约、index.html、styles.css、i18n.js、模块加载顺序、最终文档与集成 | 跨层调用一致、外观完成、最终测试证据 |
| 工作流负责人 | src/main/workflow/，必要的 gateway/process.js 局部变更 | 隔离、差异、证据、预检、写入与恢复 |
| 工作流视图负责人 | src/renderer/workflow-view.js 与专属视图模块 | 运行导航、表单、阶段、差异、预检界面 |
| 终端与记忆负责人 | src/renderer/renderer.js、src/main/pty-sessions.js、src/main/memory.js、src/shared/session-utils.js | 多会话、记忆搜索与可靠重开 |
| 测试负责人 | scripts/smoke-tests.js、scripts/check-i18n.js、专属测试文件 | 临时夹具、恶劣路径、渲染/Electron 验证与证据 |

角色可合并。各负责人先向 Lead 提交需要的 DOM、IPC、文案和测试接口清单。共享文件由 Lead 合并；必要时明确移交唯一编辑权。

## 1. 工作顺序与完成条件

```mermaid
flowchart LR
 M0["M0 现场与契约"] --> M1["M1 隔离和预览"]
 M1 --> M2["M2 证据与应用"]
 M0 --> M3["M3 外壳与组件"]
 M2 --> M4["M4 工作流闭环"]
 M3 --> M4
 M3 --> M5["M5 终端与记忆"]
 M4 --> M6["M6 模板与全量验收"]
 M5 --> M6
```

### M0 · 查清现场和冻结接口

- [ ] 阅读本目录全部文件，打开父目录原型并查看主稿和补图。复核现有模块、目录指令和工作树状态。
- [ ] 在未改动时运行下文基线命令。明确 pre-existing failures 和本次新增问题。
- [ ] 在临时目录准备隔离 userData、带空格和中文路径的 Git 仓库、子项目、无 HEAD 仓库、非 Git 目录、旧 run.json 和记忆样本。禁止以真实工作区或真实项目记忆为试验对象。
- [ ] 确定 inspectWorkspace、start、prepareApply、apply、getMemoryLaunchConfig 契约及错误码。准备模拟 Gateway 和可控的存储失败点。先补能复现现状的失败断言。

完成证据为现场清单、测试基线、调用方列表与复现结果。

### M1 · W01 隔离与启动预览

- [ ] 分离目录探测、模式选择、创建工作树和实际命令目录。主进程拒绝请求隔离却无法隔离的情况。确认后目录、模式或 HEAD 改变必须重新预览。
- [ ] 复核角色与轮数，支持取消准备，禁止探测失败后执行。直接模式明确确认且不为生成差异污染原索引。
- [ ] **拆分旧断言**。[smoke-tests.js](../../../scripts/smoke-tests.js#L762) 的 direct mode 用例当前传 useWorktree:true，在非仓库中实际执行了退出码 3 的命令。改成显式 false、有效预览和直接确认，保留失败日志、退出码及不可应用断言。新增 true 场景验证零会话、零测试和无文件改动。同步迁移取消用例与其他 start 入口。
- [ ] 在终态检查历史记录和错误文案。通过 A01–A05 后继续。

### M2 · W02/W03 评审与写入保护

- [ ] 完整捕获差异、检查绑定与终态判定。覆盖最后一次评审、修复后重取差异、未配置与执行失败的区别。对旧数据保持只读兼容。
- [ ] 主进程新增预检、一次性确认、并发保护、目标复核与操作记录。补丁大于采集上限、丢失、冲突、人工修改、记录保存异常时有明确处理。
- [ ] 迁移 [smoke-tests.js 的成功路径](../../../scripts/smoke-tests.js#L567)，原 engine.apply(id) 改为预检和确认两步。保留真实临时 Git、代码变化、重启后已应用、重复拒绝断言，新增旧签名直调拒绝测试。
- [ ] 全部 B 组通过。到此必须从主进程直接验证，不能依赖隐藏按钮。

### M3 · U01 外壳与设计系统

- [ ] 在现有主题变量上建立浅深配色、侧栏、视图栏、底部状态、按钮、标签、菜单、对话框与焦点样式。保留设置、预设、切换语言和跟随系统入口。
- [ ] 以外壳和占位容器先行合并，保留已有绑定 ID 或同步迁移所有引用。拆分脚本后更新加载及双语扫描。避免对同一 DOM 重复绑定。
- [ ] 初检 1440 × 900、1240 × 780、900 × 560，保留前后对照，确认小窗可操作后进入页面联调。

### M4 · W04/W05 工作流闭环

- [ ] 新建表单 → 目录及角色探测 → 有效配置预览 → 启动 → 当前阶段 → 取消或完成。复用配置重走同一路径。
- [ ] 多轮节点、运行列表、实时流与历史阶段、自动定位、用户手动选择、差异、测试日志、打开相关目录。实现过期响应防护。
- [ ] 按 decision 渲染待应用、人工核对、冲突、已应用、结果待确认等状态。确认动作只走新 IPC。真实可点击路径对应主稿 01、03–05 与补图 07–10。
- [ ] 以 C 组及 B 组的 UI 路径通过为完成条件。特别复查重启打开历史、切换运行、重复点击、切换目标分支。

### M5 · T01/H01 终端与项目记忆

- [ ] 真实 PTY 平铺、聚焦、恢复、会话菜单、输入目标、退出与空态。验证同名目录、后台输出和快速切换不串台。
- [ ] 项目筛选与跨项目历史、结构化命令回填与人工降级、关闭记录继承。保留旧导出、删除和设置行为。通过 D 组。
- [ ] 对照主稿 02 和 06，交付真实应用截图与 PTY 输入输出证据。

### M6 · W06 与最终集成

- [ ] 在 P0/P1 已稳定后接入两个内置模板，验证不会自动运行、覆盖目标或绕过确认。完整回归主题、语言、窗口大小及快捷键。
- [ ] 更新已有中英文说明和现状不一致的旧 PRD 段落。保留其他改动，不修改本交接包。输出独立验收记录，建议 `docs/acceptance/cli-deck-workbench.md`。
- [ ] 所有协作者停止编辑后，Lead 对照 M0 现场核查最终增量和新增文件，独立重跑测试、语法、双语、真实 Electron 与目录构建。若验证后再改代码，重跑受影响项。按 [验收格式](ACCEPTANCE.md) 报告。未通过项不得改报完成。

## 2. 可复现命令与边界

PowerShell 下在项目根执行。开发前后均执行前三类验证，最终增加目录构建。原测试在临时目录使用模拟 CLI 和真实 Git，不会证明已登录外部 AI。

```powershell
git status --short --branch
git rev-parse HEAD
git diff --stat
git diff --cached --stat
git ls-files --others --exclude-standard -- src scripts
node -v
git --version
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw 'smoke tests failed' }
node scripts/check-i18n.js
if ($LASTEXITCODE -ne 0) { throw 'i18n check failed' }
Get-ChildItem src,scripts -Recurse -File -Filter *.js | ForEach-Object {
  node --check $_.FullName
  if ($LASTEXITCODE -ne 0) { throw $_.FullName }
}
git diff --check
```

构建优先使用全新临时输出，避免 electron-builder 清空用户现有 dist/win-unpacked。标准配置为 `npm.cmd run build:dir`，下例只覆盖输出位置，在验收中如实登记。

```powershell
$buildOut = Join-Path ([IO.Path]::GetTempPath()) ("cli-deck-build-" + [guid]::NewGuid().ToString('N'))
npm.cmd run build:dir -- "--config.directories.output=$buildOut"
if ($LASTEXITCODE -ne 0) { throw 'directory build failed' }
```

真实 Electron 验收建议通过独立测试入口在初始化 electron-store 前将 userData 指向测试临时目录，或在隔离的应用副本启用便携模式。当前 CLI_DECK_PORTABLE_DATA=1 指向仓库已有 .localappdata，不能直接视为空白测试环境。使用本地可控 CLI 夹具、临时 Git 和无副作用的 Node 回显进程。无需连接真实付费服务。不得用个人账号发起真实推理、改动真实项目、对外发布或自行安装全局工具。
