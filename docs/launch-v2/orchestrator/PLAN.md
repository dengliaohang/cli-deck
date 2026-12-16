# 编排入口实施计划 · 与终端第二轮一起开发

先读 [编排 PRD](PRD.md) 和 [父计划](../PLAN.md)。本文件是父计划的扩展。优先复用第一轮的创建、校验、启动和详情能力。无需新建执行引擎、第二条 IPC 启动链路或新的持久化表。

## F0 · 复现与红灯用例（随 M0）

- 阅读本目录 evidence 中 9 张实测截图。现有辅助脚本为 [scripts/e2e-tests.js](../../../scripts/e2e-tests.js#L897)。采用现有隔离环境、临时 userData、独立截图目录和测试假 CLI。新增单 Codex 夹具、全部缺失、目录非 Git 和延迟探测。保留原 C01–C06、C02b 的业务断言。
- 先测空页面是否能直接输入，Esc 返回、模板待确认、默认不可用角色、非仓库重复点击预览。验证真实请求次数、payload 与运行列表，避免仅判断控件颜色。记录调整前后关键操作数。

## F1 · 统一入口和草稿（与 M1 共享项目逻辑）

- [renderer.js](../../../src/renderer/renderer.js#L2763) 的 renderTopbar、renderFooterContext、openSessionMenu 和 setActiveView 共用 L02 的上下文解析；终端菜单只传被操作会话的 cwd。渲染层内部增加 enterComposer({source,cwd?,reuseFrom?})，沿用原 workflows 视图键。内部 openNewDialog 可过渡代理到新入口，迁移所有调用方。
- [workflow-view.js](../../../src/renderer/workflow-view.js#L2163) 当前 renderView 只在无 run 时调用 buildEmptyView，有运行时重建详情。新增显式 page=compose|detail，独立于 selectedRunId。首次状态加载完成前不要让迟到的历史抢走正在输入的编辑器。草稿选中时，计时、state、event 仅更新侧栏、角标与非编辑区，严禁反复 replaceChildren 销毁输入框。
- 独立保存窗口内单草稿。建议结构如下，不写入 localStorage、配置、项目记忆或 run.json。

```text
draft = {
  id, revision, source, objective, cwd,
  roles: {planner, implementer, reviewer},
  maxFixRounds, testCommand, useWorktree,
  mode, editedFields, dirty, undoAssignment
}
transient = {
  projectRequestSeq, agentRequestSeq, candidateTemplate,
  reviewSnapshot, previewId, directConfirmed, submitting, errors
}
```

- 已修改草稿被新任务或历史复用替换前确认。保留旧草稿直至明确同意。草稿切换、取消、离开核对层时销毁临时授权。输入框在查看详情前保存滚动和选区，返回后恢复。长文本输入、中文输入法 composition 期间禁止重挂载。工作流运行记录和未提交草稿的持久化边界保持分离。

## F2 · 任务编辑器（M3 共用可用性与样式）

1. 替换 [buildEmptyView](../../../src/renderer/workflow-view.js#L1096) 的教学卡和 [openNewDialog](../../../src/renderer/workflow-view.js#L5308) 的长表单入口。采用全页目标框、执行项目、可编辑分工带、固定底部操作。保留一个核对层。保留历史查看、创建新任务和复用按钮，不能使旧详情失去入口。
2. 合并 [defaultDraft 与 templateDefs](../../../src/renderer/workflow-view.js#L4094) 的角色选择算法。使用共享探测结果。候选集只含实际可用且受支持的 CLI。候选为空时显式返回未选定，不能返回一个缺失的 preferred[0]。保留四种 CLI、跳过规则、复用原值與不可用提示，不将检测成功当作认证成功。
3. 改造 [onTemplateClick](../../../src/renderer/workflow-view.js#L4560)。只修改规划、实现、评审与修复上限。预设之间允许撤销；手工设置或历史复用有差异才进入候选确认。确认时一次性应用，取消值不变；确认未决或更新过程中禁止进入核对。模板入口与单个节点编辑共用同一份有效配置。
4. 复用 scheduleInspect、runInspect、refreshProbes 和现有错误翻译。用户修改目录或模式先刷新检查序号，再调度探测。只有当前序号及规范目录匹配才接收结果。项目、角色异常原地显示并提供操作，加载、空闲、不可用、探测错误分开。
5. 保留 i18n、现有配色和图标。若新增 composer 模块，维护脚本加载顺序和 check-i18n.js 扫描清单。外部文字按文本节点呈现，不照搬设计稿中的内联 JS 或虚构数据。

## F3 · 预览和执行对齐（M4 前完成）

- 从 [onPreviewClick](../../../src/renderer/workflow-view.js#L4901) 到 [onStartClick](../../../src/renderer/workflow-view.js#L5239) 复用当前调用链。编辑中直接显示准备情况。核对前最终检查必填字段、模式与角色，然后请求有效 workspace 预检。拒绝时定位到可改的字段，不无响应地回到同一页面。
- 一次核对基于同一个不可变快照，包括 draftId、revision、cwd、模式、objective、roles、轮数、测试命令和当次 previewId。渲染确认摘要和实际构建请求使用相同字段。目录、内容、角色、模板、命令或有效可用性变化，丢弃旧授权与确认框。防连点与过期返回。不要把工作区 previewId 当作对所有字段都已签名的证明。
- 维持主进程 [inspectWorkspace](../../../src/main/workflow/engine.js#L509) 与 [start](../../../src/main/workflow/engine.js#L748) 对目录、HEAD、角色、预览票据与直接授权的最终校验。核对只读。确认才可创建任务；取消或 Esc 不启动，directConfirmed 默认 false 且仅本次有效。
- 成功后绑定真实 runId 并进入既有运行详情，阶段顺序继续由[现有引擎](../../../src/main/workflow/engine.js#L1360)负责。已收到有效 runId 但准备失败时展示真实失败详情，保留复用能力。启动请求异常且不知道是否创建时先刷新现有状态，不擅自重复发起。
- 不修改补丁资格、评审判定、测试通过条件、Git 隔离和应用服务。若发现确需变更，报告具体原因与最小范围，不得为 UI 可点放宽保护。

## F4 · 验收（并入 M4）

| ID | 操作 | 通过条件 |
| --- | --- | --- |
| OX01 | 全新隔离环境打开任务编排，在目标框直接输入 | 没有说明页和重复新建。默认可用时输入外仅核对、确认两步。核对前无运行、无工作树 |
| OX02 | 终端当前 A，从另一会话 B 菜单进入；终端空态选 C 进入；再复用历史 D | 草稿显示对应 B/C/D，显式切换才覆盖已编辑草稿。终端输入、历史和参数没有被自动带入。未记录来源提示工作流留痕 |
| OX03 | 非 Git、无 HEAD、失效路径、异步探测 A 晚于 B | 项目行解释原因与下一步，不出现点了无结果的按钮，不自动降级，不能用 A 的检查启动 B |
| OX04 | 仅 Codex、仅 Claude、没有可用 CLI、版本探测超时、用户指定的角色后来不可用 | 仅有一个可用时能同 CLI 分阶段执行。无可用时可编辑不可运行。已指定角色不被偷偷替换。覆盖 Kimi、OpenCode 可选 |
| OX05 | 默认切仅实现、撤销；手调后切模板，确认前尝试预览；取消和确认分别验证 | 预设直接生效或明确待确认，绝不预览旧分工。保留目标、路径、测试命令，界面、摘要和实际 roles 相同 |
| OX06 | 跳过规划、关闭评审、最大轮数 0/5、测试留空或输入命令 | 有效轮数正确。0 仍有初审，关闭评审无修复。未配置测试不产生测试阶段，未执行检查不显示通过 |
| OX07 | 编辑后 Esc、切换终端、看历史、切换主题和语言、后台事件推送、返回草稿 | 文本与配置不丢、焦点不被抢、草稿只在窗口内。新建/复用替换可取消，关闭重开不恢复草稿 |
| OX08 | 核对时返回、修改目标或分工、过期票据、直接模式勾选后 Esc 再打开、双击启动 | 旧确认失效，直接写入需重确认。无重复运行，预览和提交一致，错误保留草稿 |
| OX09 | 模拟 Codex 驱动真实临时 Git 子项目和本地测试命令，覆盖 PASS、FAIL→修复、测试失败、取消 | 确认后才运行，正确任务进入现有详情，原目录不因隔离流程被改写；失败无法应用，成功不自动应用 |
| OX10 | 900×560、1240×780、1440×900，深浅、中英、超长目标路径、键盘操作 | 记录实际内容尺寸、首屏与截图，底栏不遮挡，按 Tab 能触及全部可编辑项；正文换行不启动 |
| OX11 | 运行时新开草稿，另一任务完成，返回该详情再继续编辑 | 列表、角标、标签、滚动位置按任务隔离，旧快照不会覆盖编辑。创建成功只清理对应草稿 |
| OX12 | 复用已删除目录、失效 CLI、旧直接运行、含有长测试命令的历史 | 预填内容可核对，缺失项要求修正，恢复工作树隔离，无旧确认与旧运行 ID 复用 |

更新 [现有 E2E 辅助层](../../../scripts/e2e-tests.js#L749) 对 modal 和旧 selector 的假设，将「进入编辑」「填分工」「核对」「启动」「返回草稿」分开。C01 旧用例要求不可用角色也能进入预览，新体验在编辑页提前阻断，迁移断言并保留主进程拒绝测试。C05 对模板替换按是否手动修改区分。保留 C02/C02b/C03/C04/C06、D 组和 E 组回归。

证据与 U01–U11 合并到同一份第二轮报告。单独记录真实 Electron、临时 Git、模拟 CLI 和真实测试命令。页面效果必须来自产品运行截图，不能拿设计稿充当验收结果。
