(() => {
  const MESSAGES = {
    'app.tagline': ['AI CLI workspace', 'AI CLI 工作空间'],

    'common.unknown': ['Unknown', '未知'],
    'common.cancel': ['Cancel', '取消'],
    'common.save': ['Save', '保存'],
    'common.browse': ['Browse', '浏览'],
    'common.close': ['Close', '关闭'],
    'common.back': ['Back', '返回'],
    'common.optional': ['optional', '可选'],
    'common.required': ['required', '必选'],
    'common.language': ['Interface language', '界面语言'],

    'theme.toggleLabel': ['Switch appearance', '切换外观'],
    'theme.switchLight': ['Switch to light theme', '切换到浅色模式'],
    'theme.switchDark': ['Switch to dark theme', '切换到深色模式'],

    'nav.label': ['Workspace views', '工作区视图'],
    'nav.terminals': ['Terminals', '终端'],
    'nav.workflows': ['Workflows', '工作流'],
    'nav.memory': ['Memory', '记忆'],

    'sidebar.openSettings': ['Settings', '设置'],
    'sidebar.newSession': ['New Session', '新建会话'],
    'sidebar.sessions': ['Sessions', '会话'],
    'sidebar.presets': ['Presets', '预设'],
    'sidebar.noSessions': ['No sessions yet', '暂无会话'],
    'sidebar.noPresets': ['No presets yet', '暂无预设'],
    'sidebar.memoryCurrent': ['Current project', '当前项目'],
    'sidebar.memoryHistory': ['History', '历史记录'],
    'sidebar.memoryHint': ['Project memory is stored locally on this machine.', '项目记忆保存在本机，不会上传。'],

    'terminals.eyebrow': ['Tiled workspace', '平铺工作台'],
    'terminals.title': ['Terminals', '终端'],
    'terminals.noSessionsTitle': ['No sessions', '未打开会话'],
    'terminals.sessionCountOne': ['1 session', '1 个会话'],
    'terminals.sessionCountMany': ['{count} sessions', '{count} 个会话'],
    'terminals.duplicate': ['Duplicate', '复制会话'],
    'terminals.openCwd': ['Open folder', '打开目录'],
    'terminals.closeStopped': ['Close stopped', '清理已停止'],
    'terminals.restart': ['Restart', '重启'],
    'terminals.close': ['Close', '关闭'],
    'terminals.duplicateTitle': ['Duplicate active session', '复制当前会话'],
    'terminals.openCwdTitle': ['Open active working directory', '打开当前会话的工作目录'],
    'terminals.closeStoppedTitle': ['Close all exited sessions', '关闭所有已退出的会话'],
    'terminals.restartTitle': ['Restart active session', '重启当前会话'],
    'terminals.closeTitle': ['Close active session', '关闭当前会话'],
    'terminals.emptyTitle': ['Start a CLI session', '开始一个 CLI 会话'],
    'terminals.emptyText': [
      'Pick an agent below to get started, or create a custom session with your own command and arguments.',
      '从下方选择一个智能体快速启动，或使用自定义命令与参数创建会话。'
    ],
    'terminals.quickTitle': ['Quick start', '快速开始'],
    'terminals.quickClaudeDesc': ['Anthropic coding agent', 'Anthropic 编程智能体'],
    'terminals.quickCodexDesc': ['OpenAI coding agent', 'OpenAI 编程智能体'],
    'terminals.quickKimiDesc': ['Moonshot coding agent', 'Moonshot 编程智能体'],
    'terminals.quickOpenCodeDesc': ['Open-source coding agent', '开源编程智能体'],
    'terminals.quickCustom': ['Custom session', '自定义会话'],
    'terminals.quickCustomDesc': ['Any CLI command with custom arguments', '任意 CLI 命令与参数'],
    'terminals.tile.rename': ['Rename', '重命名'],
    'terminals.tile.copy': ['Copy', '复制'],
    'terminals.tile.running': ['Running', '运行中'],
    'terminals.tile.exited': ['Exited', '已退出'],
    'terminals.tile.memoryOff': ['Memory off', '未记录'],
    'terminals.tile.starting': ['Starting {title}…', '正在启动 {title}…'],
    'terminals.tile.failed': ['Failed to start "{command}": {error}', '启动 "{command}" 失败：{error}'],
    'terminals.tile.invalidCwd': ['Working directory does not exist: {cwd}', '工作目录不存在：{cwd}'],
    'terminals.tile.exitedCode': ['[process exited with code {code}]', '[进程已退出，退出码 {code}]'],
    'terminals.sessionCopyName': ['{name} copy', '{name} 副本'],
    'terminals.renamePrompt': ['Session name', '会话名称'],
    'terminals.status.copiedSelection': ['Copied selection', '已复制选中内容'],
    'terminals.status.copiedCommand': ['Copied command', '已复制命令'],
    'terminals.status.copied': ['Copied', '已复制'],
    'terminals.status.pasteFailed': ['Paste failed: {error}', '粘贴失败：{error}'],

    'dialog.newSession': ['New Session', '新建会话'],
    'dialog.subtitle': ['Choose an agent and a working directory to start.', '选择智能体与工作目录，快速开始一个会话。'],
    'dialog.agent': ['Agent', '智能体'],
    'dialog.customAgent': ['Custom', '自定义'],
    'dialog.advanced': ['Advanced: name & command', '高级选项：名称与命令'],
    'dialog.commandRequired': ['Enter a command to start.', '请输入要启动的命令。'],
    'dialog.startAgent': ['Start {agent}', '启动 {agent}'],
    'dialog.close': ['Close', '关闭'],
    'dialog.name': ['Name', '名称'],
    'dialog.namePlaceholder': ['Codex', '例如：Codex'],
    'dialog.command': ['Command', '命令'],
    'dialog.commandPlaceholder': ['codex', '例如：codex'],
    'dialog.args': ['Arguments', '参数'],
    'dialog.argsPlaceholder': ['--model gpt-5', '例如：--model gpt-5'],
    'dialog.cwd': ['Working directory', '工作目录'],
    'dialog.cwdPlaceholder': ['Path to project folder', '项目目录路径'],
    'dialog.memoryEnabled': ['Record this session in Memory', '将此会话记录到项目记忆'],
    'dialog.cancel': ['Cancel', '取消'],
    'dialog.start': ['Start', '启动'],
    'dialog.selectDirectory': ['Select working directory', '选择工作目录'],

    'settings.title': ['Settings', '设置'],
    'settings.language': ['Interface language', '界面语言'],
    'settings.languageAuto': ['Follow system', '跟随系统'],
    'settings.languageZh': ['中文', '中文'],
    'settings.languageEn': ['English', 'English'],
    'settings.appearance': ['Appearance', '外观'],
    'settings.appearanceAuto': ['Follow system', '跟随系统'],
    'settings.appearanceLight': ['Light', '浅色'],
    'settings.appearanceDark': ['Dark', '深色'],
    'settings.defaultCwd': ['Default working directory', '默认工作目录'],
    'settings.presets': ['Presets', '预设'],
    'settings.presetsHint': ['One per line — Name | command args', '每行一个：名称 | 命令 参数'],
    'settings.rawLogs': ['Record raw logs', '记录原始日志'],
    'settings.maxLogMb': ['Max log MB', '单个日志上限 (MB)'],
    'settings.retentionDays': ['Raw log retention (days)', '原始日志保留天数'],
    'settings.failedRetentionDays': ['Failed log retention (days)', '失败日志保留天数'],
    'settings.cancel': ['Cancel', '取消'],
    'settings.save': ['Save', '保存'],
    'settings.saved': ['Settings saved', '设置已保存'],
    'settings.failed': ['Settings failed: {error}', '保存设置失败：{error}'],

    'status.browseFailed': ['Browse failed: {error}', '选择目录失败：{error}'],
    'status.openFailed': ['Open failed: {error}', '打开失败：{error}'],
    'status.exported': ['Exported {path}', '已导出到 {path}'],
    'status.exportFailed': ['Export failed: {error}', '导出失败：{error}'],
    'status.deleteFailed': ['Delete failed: {error}', '删除失败：{error}'],
    'status.cleanedLogs': ['Cleaned {count} raw logs', '已清理 {count} 份原始日志'],
    'status.cleanupFailed': ['Cleanup failed: {error}', '清理失败：{error}'],
    'status.languageSaveFailed': ['Language preference could not be saved: {error}', '界面语言偏好保存失败：{error}'],
    'status.themeSaveFailed': ['Appearance preference could not be saved: {error}', '外观偏好保存失败：{error}'],
    'status.workflowInitFailed': ['Workflow init failed: {error}', '初始化工作流失败：{error}'],

    'memory.eyebrow': ['Local project memory', '本地项目记忆'],
    'memory.title': ['Memory', '记忆'],
    'memory.subtitle': [
      'Review saved sessions, frequent commands and known failures for each project.',
      '按项目回看会话记录、常用命令与已知失败。'
    ],
    'memory.emptyNoSession': ['Start or select a session to view project memory.', '启动或选择一个会话以查看项目记忆。'],
    'memory.emptyNoStored': ['No stored memory for this project yet.', '该项目还没有保存的记忆。'],
    'memory.emptyUnavailable': ['Project memory unavailable.', '项目记忆不可用。'],
    'memory.loadingProject': ['Loading project memory…', '正在加载项目记忆…'],
    'memory.loadingHistory': ['Loading history…', '正在加载历史记录…'],
    'memory.loadingDetail': ['Loading project detail…', '正在加载项目详情…'],
    'memory.unavailable': ['Memory unavailable: {error}', '记忆加载失败：{error}'],
    'memory.historyUnavailable': ['History unavailable: {error}', '历史记录加载失败：{error}'],
    'memory.projectUnavailable': ['Project unavailable: {error}', '项目加载失败：{error}'],
    'memory.history': ['History', '历史'],
    'memory.back': ['Back', '返回'],
    'memory.projectDetail': ['Project detail', '项目详情'],
    'memory.sessionCountOne': ['1 session', '1 次会话'],
    'memory.sessionCountMany': ['{count} sessions', '{count} 次会话'],
    'memory.lastSeen': ['Last {time}', '最近 {time}'],
    'memory.firstSeen': ['First {time}', '首次 {time}'],
    'memory.never': ['Never', '从未'],
    'memory.sessionLine': ['{title} — {status} · {duration}', '{title} — {status} · {duration}'],
    'memory.summarySentence': ['{title} {status} after {duration}.', '{title} {status}，用时 {duration}。'],
    'memory.summaryCommand': ['Command: {command}.', '命令：{command}。'],
    'memory.summaryCwd': ['Working directory: {cwd}.', '工作目录：{cwd}。'],
    'memory.summaryRecentInput': ['Recent input: {input}.', '最近输入：{input}。'],
    'memory.summaryFailureHint': ['Failure hint: {hint}.', '失败提示：{hint}。'],
    'memory.commonCommands': ['Common commands', '常用命令'],
    'memory.recentSummaries': ['Recent summaries', '最近摘要'],
    'memory.recentSessions': ['Recent sessions', '最近会话'],
    'memory.knownFailures': ['Known failures', '已知失败'],
    'memory.summaryUnavailable': ['Session summary unavailable.', '暂无会话摘要。'],
    'memory.openLog': ['Open log', '查看日志'],
    'memory.startHere': ['Start here', '在此启动'],
    'memory.openCwd': ['Open folder', '打开目录'],
    'memory.exportMd': ['Export MD', '导出 Markdown'],
    'memory.exportJson': ['Export JSON', '导出 JSON'],
    'memory.runAgain': ['Run again', '再次运行'],
    'memory.delete': ['Delete', '删除'],
    'memory.deleteConfirm': [
      'Delete this project memory? Raw session files are kept.',
      '删除该项目的记忆？原始会话文件会保留。'
    ],
    'memory.truncated': ['(truncated)', '（已截断）'],
    'memory.sessionFallback': ['Session', '会话'],
    'memory.statusSucceeded': ['Succeeded', '成功'],
    'memory.statusFailed': ['Failed', '失败'],
    'memory.statusStopped': ['Stopped', '已停止'],
    'memory.statusEnded': ['Ended', '已结束'],
    'memory.searchPlaceholder': ['Search folder, command or failure', '搜索目录、命令或失败'],
    'memory.filterAllTools': ['All tools', '全部工具'],
    'memory.filterAllStatus': ['All statuses', '全部状态'],
    'memory.filterAllFailures': ['All failures', '全部失败'],
    'memory.toolCustom': ['Custom', '自定义'],
    'memory.failureGeneral': ['General', '通用'],
    'memory.failureBuild': ['Build', '构建'],
    'memory.failureCommand': ['Command', '命令'],
    'memory.failureException': ['Exception', '异常'],
    'memory.failureNetwork': ['Network', '网络'],
    'memory.failurePermission': ['Permission', '权限'],
    'memory.failureTimeout': ['Timeout', '超时'],
    'memory.cleanupLogs': ['Cleanup logs', '清理日志'],
    'memory.historyProjects': ['Historical projects', '历史项目'],
    'memory.matchedCount': ['{count} matched', '匹配 {count} 个'],
    'memory.noHistory': ['No historical sessions yet.', '暂无历史会话。'],
    'memory.noMatches': ['No matching sessions.', '没有匹配的会话。'],

    'workflow.eyebrow': ['Agent gateway', '智能体网关'],
    'workflow.title': ['Workflows', '工作流'],
    'workflow.subtitle': [
      'Combine different CLI agents to plan, implement, review and fix in one guided run.',
      '组合不同 CLI 智能体，一次完成规划、实现、审查修复与验证。'
    ],
    'workflow.agents.probing': ['Probing agents…', '正在检测智能体…'],
    'workflow.agents.probeFailed': ['Agent check failed: {error}', '智能体检测失败：{error}'],
    'workflow.agents.notFound': ['not found', '未安装'],
    'workflow.agents.tipProtocol': ['Protocol: {protocol}', '协议：{protocol}'],
    'workflow.agents.tipCommand': ['Command: {path}', '命令：{path}'],
    'workflow.agents.tipVersion': ['Version: {version}', '版本：{version}'],
    'workflow.agents.tipNotInstalled': ['Not found in PATH', '未在 PATH 中找到'],
    'workflow.agents.tipAvailable': ['Available', '可用'],
    'workflow.form.title': ['New workflow', '新建工作流'],
    'workflow.form.subtitle': [
      'Describe the outcome once. Agents carry it through and leave the patch for your review.',
      '只需描述目标，智能体按流程完成，改动留待你审阅。'
    ],
    'workflow.form.objective': ['Objective', '任务目标'],
    'workflow.form.objectivePlaceholder': [
      'What should the agents build or fix? Describe the expected result and scope…',
      '要构建或修复什么？写清期望结果和范围…'
    ],
    'workflow.form.objectiveHint': [
      'Be specific about the expected result and constraints.',
      '写清期望结果和约束条件，智能体执行会更准确。'
    ],
    'workflow.form.cwd': ['Project directory', '项目目录'],
    'workflow.form.cwdPlaceholder': ['Path to a git repository', 'Git 仓库路径'],
    'workflow.form.rolesTitle': ['Agent roles', '智能体分工'],
    'workflow.form.rolesHint': [
      'Mix different CLIs, or set optional roles to None.',
      '可混用不同 CLI；可选角色设为“不使用”即可跳过。'
    ],
    'workflow.form.rolePlan': ['Plan', '规划'],
    'workflow.form.rolePlanHint': [
      'Break down the task and scope. Does not edit files.',
      '拆解任务与改动范围，不修改文件'
    ],
    'workflow.form.roleImplement': ['Implement', '实现'],
    'workflow.form.roleImplementHint': ['Writes and edits code in the workspace.', '在工作区中编写和修改代码'],
    'workflow.form.roleReview': ['Review & fix', '审查与修复'],
    'workflow.form.roleReviewHint': [
      'Reviews the diff and sends failures back to the implementer.',
      '检查改动差异，未通过时交由实现者修复'
    ],
    'workflow.form.roleNone': ['None', '不使用'],
    'workflow.form.roleOptional': ['optional', '可选'],
    'workflow.form.roleRequired': ['required', '必选'],
    'workflow.form.browse': ['Browse', '浏览'],
    'workflow.form.optionsTitle': ['Run options', '运行选项'],
    'workflow.form.testCommand': ['Test command', '测试命令'],
    'workflow.form.testCommandPlaceholder': ['e.g. npm test (leave empty to skip)', '例如 npm test（留空则跳过）'],
    'workflow.form.maxFixRounds': ['Max fix rounds', '最大修复轮数'],
    'workflow.form.worktree': ['Isolate in a git worktree', '在独立 Git worktree 中隔离运行'],
    'workflow.form.worktreeHint': [
      'Changes stay in a separate worktree. Review the diff and apply when ready.',
      '改动留在独立工作树中，不影响当前项目；审阅后再应用到原仓库。'
    ],
    'workflow.form.directHint': [
      'Runs directly in the project folder and modifies files in place.',
      '会直接在当前项目目录中运行并修改文件。'
    ],
    'workflow.form.newButton': ['New workflow', '新建工作流'],
    'workflow.form.start': ['Start workflow', '启动工作流'],
    'workflow.form.starting': ['Starting…', '正在启动…'],
    'workflow.form.errorObjective': ['Describe the objective first.', '请先填写任务目标。'],
    'workflow.form.errorCwd': ['Choose the project directory.', '请选择项目目录。'],
    'workflow.form.errorImplementer': ['Choose an implementer agent.', '请选择实现智能体。'],

    'workflow.runs.title': ['Runs', '运行记录'],
    'workflow.runs.empty': ['No runs yet', '暂无运行记录'],
    'workflow.runs.emptyHint': [
      'Click New workflow to describe an objective. Progress appears here.',
      '点击“新建工作流”填写目标，进度会显示在这里。'
    ],
    'workflow.run.noObjective': ['(no objective)', '（未填写目标）'],
    'workflow.run.modeWorktree': ['Worktree', '工作树'],
    'workflow.run.modeDirect': ['Direct', '直接'],
    'workflow.roleChainPlan': ['Plan', '规划'],
    'workflow.roleChainImplement': ['Implement', '实现'],
    'workflow.roleChainReview': ['Review', '审查'],
    'workflow.roleChainItem': ['{role}: {agent}', '{role}：{agent}'],

    'workflow.empty.title': ['What should the agents work on?', '想让智能体完成什么？'],
    'workflow.empty.lead': [
      'Describe one task. Different CLIs plan, implement, review and test it — then you decide whether to apply the patch.',
      '描述一个任务，不同 CLI 分工规划、实现、审查和测试，补丁是否应用由你决定。'
    ],
    'workflow.empty.step1Title': ['Describe the task and project', '填写目标与项目'],
    'workflow.empty.step1Text': ['State the expected outcome and choose the repository folder.', '写清期望结果，并选择项目目录。'],
    'workflow.empty.step2Title': ['Assign agent roles', '分配智能体'],
    'workflow.empty.step2Text': [
      'Use one CLI or mix Claude, Codex, Kimi and OpenCode across planning, coding and review.',
      '规划、实现、审查可分别指定不同 CLI，也可以只用一个。'
    ],
    'workflow.empty.step3Title': ['Review and apply', '审阅并应用'],
    'workflow.empty.step3Text': [
      'Follow progress live, inspect the diff and test log, then apply the patch with one click.',
      '实时查看进度、改动差异和测试日志，满意后一键应用补丁。'
    ],
    'workflow.empty.hint': [
      'Past runs are kept in the sidebar so you can revisit their output anytime.',
      '历史运行会保留在左侧“运行记录”中，随时可以回看结果。'
    ],

    'workflow.detail.noObjective': ['(no objective)', '（未填写目标）'],
    'workflow.detail.workspaceTip': ['Workspace: {path}', '工作区：{path}'],
    'workflow.detail.isolationWorktree': ['Worktree · {branch}', '独立工作树 · {branch}'],
    'workflow.detail.isolationWorktreeNoBranch': ['Worktree', '独立工作树'],
    'workflow.detail.isolationDirectRepo': ['Direct · git repo', '直接运行 · Git 仓库'],
    'workflow.detail.isolationDirect': ['Direct mode', '直接运行'],
    'workflow.detail.fixRounds': ['Max fix rounds: {count}', '最大修复轮数：{count}'],
    'workflow.detail.testChip': ['Test: {command}', '测试：{command}'],
    'workflow.detail.started': ['Started {time}', '开始于 {time}'],
    'workflow.detail.startedDuration': ['Started {time} · {duration}', '开始于 {time} · {duration}'],
    'workflow.detail.stop': ['Stop', '停止'],
    'workflow.detail.openWorkspace': ['Open workspace', '打开工作区'],
    'workflow.detail.openRepo': ['Open repo', '打开原仓库'],
    'workflow.detail.apply': ['Apply patch', '应用补丁'],
    'workflow.detail.applying': ['Applying…', '正在应用…'],
    'workflow.detail.applied': ['Applied', '已应用'],
    'workflow.detail.appliedAt': ['Applied at {time}', '应用于 {time}'],
    'workflow.detail.applyTip': ['Apply patch to {path}', '将补丁应用到 {path}'],
    'workflow.detail.applyDisabledRunning': [
      'Wait for the workflow to finish before applying.',
      '请等待工作流结束后再应用补丁。'
    ],
    'workflow.detail.applyDisabledDirect': [
      'This run modified the project directly; there is no patch to apply.',
      '本次运行直接修改了项目，没有可应用的补丁。'
    ],
    'workflow.detail.applyDisabledNoDiff': ['This run produced no changes.', '本次运行没有产生改动。'],
    'workflow.detail.applyDisabledApplied': ['This patch was already applied.', '补丁已经应用过了。'],
    'workflow.detail.openTip': ['Open {path}', '打开 {path}'],
    'workflow.detail.applyConfirm': [
      "Apply this run's patch to:\n{path}\n\nThis updates your working tree with git apply.",
      '将本次运行的补丁应用到：\n{path}\n\n这会通过 git apply 更新当前工作区。'
    ],
    'workflow.stage.openTip': ['Open stage output', '查看阶段输出'],
    'workflow.stage.preparing': ['Preparing workspace…', '正在准备工作区…'],
    'workflow.stage.noneRecorded': [
      'No stages were recorded. The run may have failed before starting.',
      '没有记录到阶段，运行可能在开始前就失败了。'
    ],

    'workflow.status.running': ['Running', '运行中'],
    'workflow.status.completed': ['Completed', '已完成'],
    'workflow.status.needs_review': ['Needs review', '待审阅'],
    'workflow.status.failed': ['Failed', '失败'],
    'workflow.status.cancelled': ['Cancelled', '已取消'],
    'workflow.status.pending': ['Pending', '等待中'],
    'workflow.status.skipped': ['Skipped', '已跳过'],
    'workflow.status.unknown': ['Unknown', '未知'],

    'workflow.kind.plan': ['Plan', '规划'],
    'workflow.kind.implement': ['Implement', '实现'],
    'workflow.kind.review': ['Review', '审查'],
    'workflow.kind.fix': ['Fix', '修复'],
    'workflow.kind.test': ['Test', '测试'],
    'workflow.kind.shell': ['Command', '命令'],
    'workflow.kind.workspace': ['Workspace', '工作区'],
    'workflow.kind.diff': ['Diff', '差异'],
    'workflow.kind.apply': ['Apply', '应用'],
    'workflow.kind.stage': ['Stage', '阶段'],

    'workflow.verdict.pass': ['PASS', '通过'],
    'workflow.verdict.fail': ['FAIL', '未通过'],
    'workflow.verdict.missing': ['NO VERDICT', '未给出结论'],
    'workflow.verdict.tip': ['Reviewer verdict: {verdict}', '审查结论：{verdict}'],

    'workflow.tabs.label': ['Run details', '运行详情'],
    'workflow.tabs.events': ['Activity', '实时动态'],
    'workflow.tabs.output': ['Stage output', '阶段输出'],
    'workflow.tabs.diff': ['Changes', '改动差异'],
    'workflow.tabs.test': ['Test log', '测试日志'],

    'workflow.output.prompt': ['Prompt', '提示词'],
    'workflow.output.command': ['Command', '命令'],
    'workflow.output.output': ['Output', '输出'],
    'workflow.output.noOutput': ['(no output)', '（无输出）'],
    'workflow.output.preparing': ['Preparing workspace…', '正在准备工作区…'],
    'workflow.output.noStage': ['No stage output recorded.', '没有记录到阶段输出。'],
    'workflow.output.waitingLive': [
      'Waiting for agent output… Live text streams in Activity and is saved here when the stage completes.',
      '等待智能体输出… 实时文本会显示在“实时动态”，阶段完成后汇总到这里。'
    ],
    'workflow.output.noOutputCaptured': ['No output was captured for this stage.', '该阶段没有捕获到输出。'],
    'workflow.output.artifact': ['Artifact: {name}', '产物：{name}'],

    'workflow.events.waiting': ['Waiting for agent output…', '等待智能体输出…'],
    'workflow.events.noneRenderable': ['No renderable events yet.', '暂无可显示的事件。'],
    'workflow.events.historical': [
      'No live events were recorded for this run in this app session. Historical runs keep their prompts and outputs under Stage output.',
      '本次运行在当前应用会话中没有记录实时事件。历史运行可在“阶段输出”查看提示词和结果。'
    ],
    'workflow.events.thinking': ['Thinking', '思考过程'],
    'workflow.events.toolCall': ['Tool call', '工具调用'],
    'workflow.events.planTitle': ['Plan', '执行计划'],
    'workflow.events.toolPending': ['pending', '等待'],
    'workflow.events.toolRunning': ['running', '运行中'],
    'workflow.events.toolDone': ['done', '完成'],
    'workflow.events.toolFailed': ['failed', '失败'],
    'workflow.events.stageStarted': ['{stage} started', '{stage} 开始'],
    'workflow.events.stageCompleted': ['{stage} completed', '{stage} 完成'],
    'workflow.events.stageFailed': ['{stage} failed', '{stage} 失败'],
    'workflow.events.stageCancelled': ['{stage} cancelled', '{stage} 已取消'],
    'workflow.events.workspaceReadyWorktree': [
      'Workspace ready · worktree {branch} at {dir}',
      '工作区就绪 · 独立工作树 {branch}，路径 {dir}'
    ],
    'workflow.events.workspaceReadyDirect': ['Workspace ready · direct at {dir}', '工作区就绪 · 直接运行，路径 {dir}'],
    'workflow.events.diffCaptured': ['Diff captured', '已捕获改动'],
    'workflow.events.diffCapturedStat': ['Diff captured: {stat}', '已捕获改动：{stat}'],
    'workflow.events.noGitChanges': ['No git changes detected', '未检测到 Git 改动'],
    'workflow.events.workflowStatus': ['Workflow: {status}', '工作流：{status}'],
    'workflow.events.workflowStatusWithError': ['Workflow: {status} — {error}', '工作流：{status} — {error}'],
    'workflow.events.patchApplied': ['Patch applied to repository', '补丁已应用到原仓库'],
    'workflow.events.turnCancelled': ['Turn cancelled', '本轮已取消'],
    'workflow.events.permissionAllowed': ['Permission allowed: {title}', '已自动授权：{title}'],
    'workflow.events.permissionAllowedOption': [
      'Permission allowed ({option}): {title}',
      '已自动授权（{option}）：{title}'
    ],
    'workflow.events.permissionDenied': ['Permission denied: {title}', '权限被拒绝：{title}'],
    'workflow.events.unknownError': ['Unknown error', '未知错误'],
    'workflow.events.planStatusPending': ['pending', '等待'],
    'workflow.events.planStatusInProgress': ['in progress', '进行中'],
    'workflow.events.planStatusCompleted': ['done', '完成'],

    'workflow.diff.noChanges': ['No git changes were captured for this run.', '本次运行没有捕获到 Git 改动。'],
    'workflow.diff.loading': ['Loading diff…', '正在加载差异…'],
    'workflow.diff.failed': ['Failed to load diff: {error}', '加载差异失败：{error}'],
    'workflow.diff.empty': ['Diff is empty.', '差异内容为空。'],
    'workflow.diff.moreLines': ['… {count} more lines not shown', '… 还有 {count} 行未显示'],
    'workflow.diff.fileFallback': ['Patch', '补丁'],
    'workflow.diff.copyPatch': ['Copy patch', '复制补丁'],
    'workflow.diff.copied': ['Patch copied', '已复制补丁'],

    'workflow.test.none': ['This run had no test command.', '本次运行未配置测试命令。'],
    'workflow.test.notRunYet': ['(not run yet)', '（尚未运行）'],
    'workflow.test.exitCode': ['Exit code: {code} · {status}', '退出码：{code} · {status}'],
    'workflow.test.exitCodeNA': ['none', '无'],
    'workflow.test.noOutput': ['(no output)', '（无输出）'],

    'workflow.toast.started': ['Workflow started', '工作流已启动'],
    'workflow.toast.cancelRequested': ['Cancellation requested', '已请求取消'],
    'workflow.toast.cancelFailed': ['Could not cancel run', '无法取消该运行'],
    'workflow.toast.cancelFailedDetail': ['Cancel failed: {error}', '取消失败：{error}'],
    'workflow.toast.patchApplied': ['Patch applied to {path}', '补丁已应用到 {path}'],
    'workflow.toast.applyFailed': ['Apply failed: {error}', '应用失败：{error}'],
    'workflow.toast.copyFailed': ['Copy failed: {error}', '复制失败：{error}'],
    'workflow.toast.browseFailed': ['Browse failed: {error}', '选择目录失败：{error}'],
    'workflow.toast.openFailed': ['Open failed: {error}', '打开失败：{error}'],
    'workflow.toast.stateFailed': ['Workflow state failed: {error}', '读取工作流状态失败：{error}'],
    'workflow.toast.initFailed': ['Workflow init failed: {error}', '初始化工作流失败：{error}'],

    'duration.seconds': ['{value}s', '{value} 秒'],
    'duration.minutesSeconds': ['{minutes}m {seconds}s', '{minutes} 分 {seconds} 秒'],

    'error.objectiveRequired': ['Objective is required.', '请填写任务目标。'],
    'error.cwdRequired': ['Project directory is required.', '请选择项目目录。'],
    'error.cwdMissing': ['Project directory does not exist.', '项目目录不存在。'],
    'error.implementerRequired': ['Implementer agent is required.', '请选择实现智能体。'],
    'error.runNotFound': ['Run not found.', '找不到该运行记录。'],
    'error.runNotActive': ['Run is not active.', '该运行已不在进行中。'],
    'error.applyRunning': ['Wait for the workflow to finish before applying.', '请等待工作流结束后再应用补丁。'],
    'error.alreadyApplied': ['This patch was already applied.', '补丁已经应用过了。'],
    'error.applyDirect': [
      'This run did not use git worktree isolation; there is no patch to apply.',
      '本次运行未使用独立 worktree，没有可应用的补丁。'
    ],
    'error.applyNoChanges': ['This run produced no changes to apply.', '本次运行没有可应用的改动。'],
    'error.interrupted': ['Interrupted by app restart.', '应用重启，运行已中断。'],
    'error.testTimeout': ['Test command timed out after 10 minutes.', '测试命令在 10 分钟后超时。'],
    'error.reviewNoVerdict': [
      'Reviewer did not end with VERDICT: PASS or VERDICT: FAIL.',
      '审查者未以 VERDICT: PASS 或 VERDICT: FAIL 结束回复。'
    ],
    'error.reviewRequestedChanges': [
      'Reviewer requested changes after {count} review round(s).',
      '审查者经过 {count} 轮审查后仍要求修改。'
    ],
    'error.testExit': ['Test command exited with code {code}.', '测试命令退出码为 {code}。'],
    'error.pathMissing': ['Path does not exist.', '路径不存在。'],
    'error.commandRequired': ['Command is required.', '请填写命令。'],
    'error.patchMissing': ['Patch file does not exist.', '补丁文件不存在。'],
    'error.workflowCancelled': ['Workflow cancelled.', '工作流已取消。'],
    'error.cancelled': ['Cancelled', '已取消'],
    'error.sessionClosed': ['Session closed.', '会话已关闭。'],
    'error.promptRunning': ['A prompt is already running for this session.', '该会话已有一轮任务在运行。'],
    'error.agentUnknown': ['Unknown agent: {agent}', '未知智能体：{agent}'],
    'error.agentMissing': [
      '{label} is not installed or not found in PATH ({command}).',
      '{label} 未安装或不在 PATH 中（{command}）。'
    ],
    'error.diffCapture': ['Failed to capture git diff: {detail}', '捕获 Git 差异失败：{detail}'],
    'error.worktreeExists': ['Worktree path already exists: {path}', '工作树路径已存在：{path}']
  };

  const BACKEND_ERROR_PATTERNS = [
    [/^Objective is required\.$/, () => 'error.objectiveRequired', {}],
    [/^Project directory is required\.$/, () => 'error.cwdRequired', {}],
    [/^Project directory does not exist\.$/, () => 'error.cwdMissing', {}],
    [/^Implementer agent is required\.$/, () => 'error.implementerRequired', {}],
    [/^Run not found\.$/, () => 'error.runNotFound', {}],
    [/^Run is not active\.$/, () => 'error.runNotActive', {}],
    [/^Wait for the workflow to finish before applying\.$/, () => 'error.applyRunning', {}],
    [/^This patch was already applied\.$/, () => 'error.alreadyApplied', {}],
    [
      /^This run did not use git worktree isolation; there is no patch to apply\.$/,
      () => 'error.applyDirect',
      {}
    ],
    [/^This run produced no changes to apply\.$/, () => 'error.applyNoChanges', {}],
    [/^Interrupted by app restart\.$/, () => 'error.interrupted', {}],
    [/^Test command timed out after 10 minutes\.$/, () => 'error.testTimeout', {}],
    [
      /^Reviewer did not end with VERDICT: PASS or VERDICT: FAIL\.$/,
      () => 'error.reviewNoVerdict',
      {}
    ],
    [
      /^Reviewer requested changes after (\d+) review round\(s\)\.$/,
      (m) => 'error.reviewRequestedChanges',
      (m) => ({ count: m[1] })
    ],
    [
      /^Test command exited with code (-?\d+)\.$/,
      () => 'error.testExit',
      (m) => ({ code: m[1] })
    ],
    [/^Path does not exist\.$/, () => 'error.pathMissing', {}],
    [/^Command is required\.$/, () => 'error.commandRequired', {}],
    [/^Patch file does not exist\.$/, () => 'error.patchMissing', {}],
    [/^Workflow cancelled\.$/, () => 'error.workflowCancelled', {}],
    [/^Cancelled$/, () => 'error.cancelled', {}],
    [/^Session closed\.$/, () => 'error.sessionClosed', {}],
    [/^A prompt is already running for this session\.$/, () => 'error.promptRunning', {}],
    [/^Unknown agent: (.+)$/, () => 'error.agentUnknown', (m) => ({ agent: m[1] })],
    [
      /^(.+?) is not installed or not found in PATH \((.+)\)\.$/,
      () => 'error.agentMissing',
      (m) => ({ label: m[1], command: m[2] })
    ],
    [
      /^Failed to capture git diff: ([\s\S]+)$/,
      () => 'error.diffCapture',
      (m) => ({ detail: m[1] })
    ],
    [
      /^Worktree path already exists: ([\s\S]+)$/,
      () => 'error.worktreeExists',
      (m) => ({ path: m[1] })
    ]
  ];

  const state = {
    lang: 'en',
    listeners: []
  };

  function detectLanguage() {
    const locale = (typeof navigator !== 'undefined' && (navigator.language || navigator.userLanguage)) || 'en';
    return /^zh/i.test(String(locale)) ? 'zh' : 'en';
  }

  function resolveLanguage(pref) {
    if (pref === 'zh' || pref === 'en') {
      return pref;
    }
    return detectLanguage();
  }

  function locale() {
    return state.lang === 'zh' ? 'zh-CN' : 'en-US';
  }

  function format(message, vars) {
    if (!vars) {
      return message;
    }
    return String(message).replace(/\{(\w+)\}/g, (match, name) =>
      vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : match
    );
  }

  function t(key, vars) {
    const entry = MESSAGES[key];
    if (!entry) {
      return key;
    }
    return format(state.lang === 'zh' ? entry[1] : entry[0], vars);
  }

  function has(key) {
    return Object.prototype.hasOwnProperty.call(MESSAGES, key);
  }

  function stripErrorPrefixes(error) {
    let raw = error && error.message ? error.message : String(error === undefined || error === null ? '' : error);
    raw = raw
      .replace(/^Error invoking remote method '[^']+':\s*/, '')
      .replace(/^Error:\s*/, '')
      .trim();
    return raw;
  }

  function translateError(error) {
    const raw = stripErrorPrefixes(error);
    if (!raw) {
      return '';
    }
    for (const [pattern, keyFn, varsFn] of BACKEND_ERROR_PATTERNS) {
      const match = raw.match(pattern);
      if (match) {
        const key = keyFn(match);
        const vars = typeof varsFn === 'function' ? varsFn(match) : varsFn || {};
        return t(key, vars);
      }
    }
    return raw;
  }

  function cleanError(error) {
    return translateError(error);
  }

  function applyStaticDom(root) {
    if (!root && typeof document === 'undefined') {
      return;
    }
    const doc = root || document;
    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return;
    }
    doc.querySelectorAll('[data-i18n]').forEach((node) => {
      node.textContent = t(node.dataset.i18n);
    });
    doc.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
      node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder));
    });
    doc.querySelectorAll('[data-i18n-title]').forEach((node) => {
      node.setAttribute('title', t(node.dataset.i18nTitle));
    });
    doc.querySelectorAll('[data-i18n-aria-label]').forEach((node) => {
      node.setAttribute('aria-label', t(node.dataset.i18nAriaLabel));
    });
    doc.querySelectorAll('[data-empty-key]').forEach((node) => {
      node.dataset.emptyText = t(node.dataset.emptyKey);
    });
    if (doc.documentElement) {
      doc.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
    }
  }

  function setLanguage(pref, options = {}) {
    const next = resolveLanguage(pref);
    state.lang = next;
    applyStaticDom();
    if (!options.silent) {
      for (const listener of state.listeners) {
        try {
          listener(next);
        } catch (error) {
          console.error('i18n listener failed', error);
        }
      }
    }
    return next;
  }

  function onChange(listener) {
    if (typeof listener === 'function') {
      state.listeners.push(listener);
    }
  }

  state.lang = detectLanguage();
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => applyStaticDom());
    } else {
      applyStaticDom();
    }
  }

  window.i18n = {
    t,
    has,
    keys: () => Object.keys(MESSAGES),
    current: () => state.lang,
    locale,
    resolveLanguage,
    detectLanguage,
    setLanguage,
    onChange,
    applyStaticDom,
    translateError,
    cleanError,
    stripErrorPrefixes
  };
})();