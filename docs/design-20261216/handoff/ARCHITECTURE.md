# CLI Deck 目标架构与接口契约

本文件区分现有实现与拟新增设计。方法名可按现有规范微调，跨层行为、失败保护与调用方同步迁移是验收条件。应用仍为 CommonJS Electron，页面使用现有原生 HTML、CSS、JS 和 xterm。无需引入后端服务、数据库或新构建框架。

## 1. 组件职责

```mermaid
flowchart TB
  subgraph R["渲染进程 · 只负责展示和收集意图"]
    Shell["renderer.js · 导航、会话、记忆"]
    WF["workflow-view.js · 运行、阶段、差异"]
    State["UI 状态 · 焦点、筛选、面板、滚动位置"]
    Shell --- State
    WF --- State
  end
  Shell <--> Bridge["preload.js · window.cliDeck 白名单"]
  WF <--> Bridge
  Bridge <--> Main["main.js · 参数与发送者校验、事件转发"]
  Main --> Engine["workflow/engine.js · 生命周期、取消"]
  Engine --> Gate["gateway · 四种 CLI 会话"]
  Engine --> Policy["新增 decision · 资格判定"]
  Engine --> Apply["新增 apply-service · 预检、锁、确认"]
  Apply --> Policy
  Engine --> Git["workflow/git.js · 仓库探测与差异"]
  Apply --> Git
  Apply --> Store["workflow/store.js · 运行、产物、写入状态"]
  Engine --> Store
  Main --> PTY["pty-sessions.js · PTY"]
  PTY --> Memory["memory.js · 项目与会话摘要"]
  Main --> Memory
```

| 当前入口与现状 | 目标改造 |
| --- | --- |
| [main.js](../../../src/main.js#L284) 与 [preload.js](../../../src/preload.js) 透传工作流调用 | 保留 contextIsolation=true、nodeIntegration=false。新增窄接口，限制为本应用已加载主窗口及主 frame。预检不提供任意文件读取或任意 Git 参数 |
| [engine.js](../../../src/main/workflow/engine.js#L102) 已有可注入 gateway、git、store，状态与事件分发 | 沿用工厂和注入点。隔离、检查结果、应用判定放主进程。建议拆 decision.js 与 apply-service.js，业务条件只写一次 |
| [git.js](../../../src/main/workflow/git.js) 现有布尔 isGitRepo、worktree、captureDiff 和 applyPatch | 区分探测失败与非仓库，拆分检查和写入，显式区分执行目录与工作树根。直接模式不改原索引 |
| [store.js](../../../src/main/workflow/store.js) 保存 run.json 与产物。engine.persist 捕获后忽略保存异常 | 一般进度可降级。涉及写入授权、补丁与应用结果的持久化必须显式成功，否则阻断或报告结果待核对 |
| [workflow-view.js](../../../src/renderer/workflow-view.js) 维护 runs、events、选中阶段、差异缓存 | 保留增量事件合并和延迟渲染。新增按 runId 的界面状态，读取主进程给出的决策，不复制资格算法 |
| [renderer.js](../../../src/renderer/renderer.js)、[pty-sessions.js](../../../src/main/pty-sessions.js)、[memory.js](../../../src/main/memory.js) | 保留 PTY 与本地存储，拆分布局与会话生命周期。结构化重开配置按 ID 延迟获取，避免把完整参数复制到项目索引、日志或新导出字段 |

## 2. 状态与存储

持久化继续使用 userData/workflows/runs/<runId>/run.json、diff.patch、阶段文件、test.log 和 userData/workflows/worktrees/<runId>。用户配置仍在 electron-store。新增字段采用增量兼容，下面为设计契约，非当前现成属性。

```ts
type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'needs_review'
type Extension = {
  schemaVersion: 2
  revision: number
  source: { root: string | null, relativeCwd: string, head: string | null,
            ref: string | null, worktreeRoot: string | null }
  checks: { review: 'required' | 'skipped', test: 'required' | 'skipped' }
  patch?: { sha256: string, bytes: number, complete: boolean, baseHead: string }
  application?: { state: 'writing' | 'applied' | 'uncertain' | 'rejected',
                  attemptId: string, patchHash: string, targetHead: string,
                  targetRef: string | null, time: number, code?: string }
}
type StageExtra = { checkedPatchHash?: string, inputTruncated?: boolean, outputTruncated?: boolean }
type Decision = {
  kind: 'blocked' | 'manual' | 'ready' | 'writing' | 'applied' | 'uncertain'
  reasons: string[]
  skipped: ('review' | 'test')[]
  requiredAcks: ('REVIEW_SKIPPED' | 'TEST_SKIPPED' | 'REVIEW_INPUT_TRUNCATED')[]
}
```

- 不改变 run.id、cwd、workspaceDir、repoRoot、branch、useWorktree、isolation、roles、stages、artifacts、appliedAt 的原始含义。cwd 是所选目录，workspaceDir 是命令真实 cwd，branch 是 CLI Deck 创建的源分支，绝不能当作目标分支展示。主进程在 snapshot 中附加 decision，加载时忽略任何落盘的派生判断。
- 正常顺序为 prepare → 可选 plan → implement → 捕获差异 → review ↔ fix → 可选 test → 终态。初审 attempt=1，首次修复 round=1，之后 review.attempt=2。修复后重新捕获。取最后一次产出之后的检查。没有有效 verdict 或轮次耗尽进入 needs_review。停止请求与进程退出分离，取消发生在检查、创建工作树、创建会话或测试期间都不得再调度下一阶段。
- **补丁与检查绑定**。隔离模式对最终要应用的原始字节计算 SHA-256。评审、测试阶段记录所检查的 hash。最终化前核对工作树 HEAD 与差异，评审或测试意外改变相关内容时禁止把旧 PASS 套到新补丁。对照不一致时保留原产物，提示重跑。避免把测试生成的额外文件自动加入已评审批次。明确跳过或仅评审输入被截断时可进入 manual，前提是原始补丁完整可读且其余证据均满足。缺数据不能推断为跳过。requiredAcks 从实际原因生成，禁止客户端自定原因。
- **补丁完整性**。[process.js](../../../src/main/gateway/process.js#L206) 的通用捕获按字符串长度裁剪且当前未报告截断。Git 补丁应使用独立的字节捕获或具备等价保证的实现，等待流结束，明确超限、非零、信号和超时。禁止将截断、二进制占位文本或错误结果当成完整补丁。可使用 git diff --binary 并正确处理，无法支持时只读且说明原因。原始补丁和展示文本分开，界面切页或截断不改变补丁。统计按 Git 可解析结果展示，文件名含空格、中文、改名、删除和新增都要测试。
- **历史兼容**。旧记录可查看、复用配置与打开目录。已有 appliedAt 优先识别为已应用；若有未完成的写入记录，先判定是否存在可靠成功证据，否则显示待核对。旧记录缺乏可验证的补丁来源时只读。不得为历史伪造 hash 关联。保留原有「重启打断 running 标失败」处理，禁用自动续跑。损坏项隔离，不影响其他记录，无全量改写。
- 现有 parseVerdict 在正文匹配最后一次 PASS 或 FAIL。新运行按评审提示约定检查末尾非空行，正文引用不能当最终结论。保留已有「正文曾 FAIL，最后独立一行 PASS」用例。
- 状态以递增 revision 合并，同 ID 的迟到快照不覆盖较新结果。状态合并与瞬时增量事件独立，后者不改变业务终态。未持久化的事件不重建为真实消息。

## 3. IPC 边界

以下为本轮目标契约。所有改动同步更新 preload、main、调用处、fake 与测试。已有配置、会话、记忆和 Gateway 入口继续可用。新接口用可序列化对象，返回 `{ok:true,data} | {ok:false,error:{code,params?,detail?}}`。保留 getState、getDiff、start、cancel 的既有成功结构；存量 invoke 异常统一经单一适配器转为稳定错误码。

| channel / preload | 输入 | 行为与结果 |
| --- | --- | --- |
| 新 workflow:inspectWorkspace / inspectWorkspace | {cwd,useWorktree} | 只读探测，返回规范 cwd、root、relativeCwd、ref、head、dirty、可用模式、原因及短时 previewId。非 Git 直接模式仍可预览 |
| 变更 workflow:start / startWorkflow | 原字段 objective、cwd、roles、testCommand、maxFixRounds、useWorktree，新增 previewId，直接模式需 directConfirmed=true | 复核预览与角色，消费一次预览。成功仍返回 Run 快照。主进程拒绝过期预览或未明确确认的直接模式 |
| 保留 workflow:getState、workflow:state、workflow:event | 现有输入和推送 | 快照增加 revision 与 decision。事件带 runId、stageId。迟到结果只影响所属任务 |
| 保留 workflow:getDiff / getWorkflowDiff | runId | 按已登记运行获取展示内容。按 runId + patchHash 缓存。失败、空差异、无法展示必须可区分 |
| 新 workflow:prepareApply / prepareWorkflowApply | {runId} | 主进程校验资格、补丁与目标并只读预检。成功返回 ticket、有效期、源、目标、目标 HEAD、分支、已有改动提示、统计和 requiredAcks。失败不发 ticket |
| 变更 workflow:apply / applyWorkflow | {runId,ticket,acknowledged} | acknowledged 是本次确认的缺失项数组。校验与 requiredAcks 一致，消费一次 ticket，复核并写入。返回 appliedAt、目标和最新快照，或明确的失败状态。旧的仅传 ID 调用必须失效 |
| 新 memory:getLaunchConfig / getMemoryLaunchConfig | {projectKey,sessionId} | 验证项目、会话归属和目录。返回 {source:'structured', command,args,cwd,title} 或 {source:'legacy',commandLine,cwd,title,requiresReview:true}。不执行、不接受任意 metaPath |

previewId、ticket 使用内存随机标识，建议有效期 5 分钟与 2 分钟，绑定窗口实例、对应操作与输入。前者绑定目录、模式及探测快照，后者绑定 runId、补丁、检查结果与目标快照。新预检取代同一窗口同一运行的旧授权。关闭窗口、重启、超时后不可重用。时间阈值可调，UI 遇过期提供原地刷新。主进程绝不接受渲染层提供的仓库根、补丁路径、资格布尔值或命令片段来决定应用。

错误码最少覆盖 NOT_GIT、GIT_PROBE_FAILED、NO_HEAD、CWD_UNAVAILABLE、ISOLATION_FAILED、PREVIEW_STALE、DIRECT_CONFIRM_REQUIRED、AGENT_UNAVAILABLE、NOT_ELIGIBLE、CHECK_EVIDENCE_MISSING、PATCH_INCOMPLETE、PATCH_CHANGED、TARGET_CHANGED、PATCH_CONFLICT、ACK_REQUIRED、TICKET_INVALID、APPLY_BUSY、ALREADY_APPLIED、SAVE_FAILED、APPLY_UNCERTAIN、HISTORY_UNAVAILABLE。使用 i18n 键映射，Git 原始诊断可折叠，按文本渲染。

## 4. 两条关键时序

```mermaid
sequenceDiagram
  participant U as 用户
  participant V as 工作流视图
  participant E as 主进程
  participant G as Git
  U->>V: 选择目录和隔离模式
  V->>E: inspectWorkspace
  E->>G: 只读查询根、HEAD、分支与改动
  E-->>V: 预览或明确的阻断原因
  U->>V: 确认本次运行方式
  V->>E: startWorkflow(input + previewId)
  E->>E: 复核目录、模式、角色和取消状态
  alt 请求隔离
    E->>G: 从已确认提交创建工作树
    E->>E: 核对新根、真实子目录与 HEAD
  else 本次明确选择直接运行
    E->>E: 使用确认的原目录
  end
  E-->>V: workspace_ready 后才可启动任务阶段
```

探测建议使用 git -C 与参数数组，区分命令不可用、失败与非仓库。realpath 后用 path.relative 判断是否处于根下，处理 Windows 大小写、符号链接、盘符与跨卷。Git 根探测时禁用可选索引刷新。隔离模式工作树基于确认的提交创建，校验新路径未回指原根。直接模式差异仅作参考，至少标明可能包含原有改动及未纳入的新文件。现有 captureDiff 中 git add -A -N 仅可在受控独立工作树使用。

```mermaid
sequenceDiagram
  participant V as 详情页
  participant A as 应用服务
  participant S as 本地存储
  participant G as 目标仓库
  V->>A: prepareApply(runId)
  A->>S: 读取可信运行与完整补丁
  A->>G: 目标快照与 git apply --check
  A-->>V: 预检报告及一次性 ticket
  V->>A: 用户确认，携带 ticket 和缺失项确认
  A->>A: 获取锁、消费票据、重判资格
  A->>G: 重取目标快照并再次检查原补丁
  A->>S: 可靠写入 writing 意图
  A->>G: git apply 同一份已验证字节
  A->>S: 保存结果与 appliedAt
  A-->>V: 返回状态，释放锁，刷新详情
```

1. 锁按规范目标根和 runId 防并发。若允许多个 Electron 实例，需单实例约束或跨进程互斥。检测已有 writing 不得再次应用。任何拒绝分支均须释放内存锁，保留待核对标志。
2. 目标快照至少含真实根、ref、HEAD、补丁涉及的新旧路径及其文件内容或不存在标记、文件类型、受影响索引项标识。不能仅比对 git status 字母。同名文件在用户编辑后状态字母可能不变。已有未提交改动应展示，未涉及的文件保持不动。相对源起点发生分支或 HEAD 变化要醒目展示并要求用户核对，预检后再变则必须重新预检。
3. 第二次核验原补丁 SHA-256 后，用同一份内存字节输入 Git 的 --check 和 apply，或等价不可变机制。禁止重读未经校验的可变路径。保留 git apply 的整体失败语义，不使用 --reject、--index、自动暂存或提交。检查不能锁住外部编辑器，禁止宣称消除全部文件系统竞争。
4. 写入意图必须先持久化成功。建议采用独立的每次操作记录与原子替换，避开现有 persist 吞错。若 Git 明确未写入，记录 rejected 并允许新预检。执行中断、超时、结果持久化失败均不得自动重放。重启时从可靠记录恢复，无法确认就显示「请核对原仓库」。不要尝试用反向补丁自动回滚用户工作。

## 5. 终端、记忆和视图状态

- `Map<sessionId, session>` 是终端实例索引。单独维护 activeId、layout、菜单 targetId 和选择世代。切换聚焦时复用已挂载终端，只对可见且有实际尺寸的实例 fit、resize 和 focus。延后回调检查世代、当前视图、实例存在与退出态。onData 绑定自身 ID，切换时不叠加监听器。隐藏终端继续接收输出。菜单关闭后恢复正确焦点。
- [memory.js 的完整摘要](../../../src/main/memory.js#L257) 已存 command 和 args，[recentSessions](../../../src/main/memory.js#L562) 仅有拼接串。使用项目成员记录的 sessionId 与 UTC startTime 推算 sessions/YYYY-MM-DD/<id>.json，限制合法 ID、校验实际路径与项目归属。无可信元数据才进入旧格式人工核对。避免 args.join 后再次 split。终端启动辅助函数对零参数且含空格的 command 有旧式拆分逻辑，结构化启动必须区分整条旧命令和可执行文件路径。
- `memoryEnabled=false` 继续令 recorder 为空。全局 rawLogsEnabled=false 时现实现仍可能创建含元信息的日志并写摘要，文案不得承诺完全无记录。验证时等流关闭再检查实际文件，不依赖同步瞬时 existsSync。
- 工作流视图按 ID 保存 selectedStageId、tab、manualSelection、file、scrollTop、followTail。启动成功、刷新、历史切换走同一入口。目录探测、差异、历史、预检的异步结果都要带请求代号，丢弃晚到的旧结果。扩展脚本时同步 index.html 引用顺序与 scripts/check-i18n.js 扫描范围。
- 原型的内联事件、innerHTML 样例、固定路径、静态进程输出、原型按钮不得进入生产。终端文本走 xterm，差异、文件名、错误和模型输出按文本节点渲染。新增日志不记录完整会话输入、确认票据和不必要参数。

## 6. 回退与兼容

不全量迁移旧文件，不清空 userData。新界面如需回退，可独立回退视图并保留主进程的写入保护。旧客户端若不支持票据，拒绝应用并提示更新。禁止通过恢复旧的无条件 apply 接口解决兼容问题。任何发布前回退演练只在临时副本完成。
