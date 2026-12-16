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
    'nav.workflows': ['Task orchestration', '任务编排'],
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
    'status.pasteFailed': ['Paste failed.', '粘贴失败。'],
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
    'workflow.form.parsedRoot': ['Git root: {root}', 'Git 根目录：{root}'],
    'workflow.form.parsedSubdir': ['Execution subfolder: {sub}', '执行子目录：{sub}'],
    'workflow.form.parsedBranch': ['Branch: {ref}', '分支：{ref}'],
    'workflow.form.parsedDetached': ['Detached HEAD: {head}', '游离 HEAD：{head}'],
    'workflow.form.parsedHead': ['Commit: {head}', '提交：{head}'],
    'workflow.form.parsedDirty': ['Local changes: {count} file(s)', '本地改动：{count} 个文件'],
    'workflow.form.parsedClean': ['No local changes', '无本地改动'],
    'workflow.form.parsedNotGit': ['Not a Git repository: {path}', '非 Git 目录：{path}'],
    'workflow.form.reuseNotice': [
      'Reusing config from {id} ({mode}). A new run will be created; history is kept.',
      '复用运行 {id} 的配置（{mode}）。将新建任务，保留历史记录。'
    ],
    'workflow.form.templateApply': ['Apply template', '应用模板'],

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
    'workflow.tabs.events': ['Events', '实时事件'],
    'workflow.tabs.output': ['Stage output', '阶段输出'],
    'workflow.tabs.diff': ['Diff', '代码差异'],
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
    ],
    [/^The workspace preview is missing or expired\. Inspect again\.$/, () => 'error.previewStale', {}],
    [/^The selected run mode changed\. Inspect again\.$/, () => 'error.previewStale', {}],
    [/^The selected directory changed\. Inspect again\.$/, () => 'error.previewStale', {}],
    [/^The workspace preview was already used\. Inspect again\.$/, () => 'error.previewStale', {}],
    [/^The directory or repository baseline changed\. Review the preview again\.$/, () => 'error.previewStale', {}],
    [/^Worktree isolation requires a Git repository\.$/, () => 'error.notGit', {}],
    [/^Repository has no commits yet\.$/, () => 'error.noHead', {}],
    [/^Direct mode in the original directory must be explicitly confirmed\.$/, () => 'error.directConfirm', {}],
    [/^Test command failed to start: ([\s\S]+)$/, () => 'error.testSpawn', (m) => ({ detail: m[1] })],
    [/^Test command was terminated by signal (.+)\.$/, () => 'error.testSignal', (m) => ({ signal: m[1] })],
    [/^The worktree HEAD changed after completion\. Review and run again\.$/, () => 'error.worktreeHeadChanged', {}],
    [/^The worktree diff changed after review or tests\. Review and run again\.$/, () => 'error.worktreeDiffChanged', {}],
    [/^App closed before completion\.$/, () => 'error.closedBeforeCompletion', {}],
    [/^Unable to open the path\.$/, () => 'error.openPathFailed', {}],
    [/^Patch conflict\. No changes were applied\.$/, () => 'error.patchConflict', {}],
    [/^The target changed\. Review it again\.$/, () => 'error.targetChanged', {}],
    [/^The target repository changed\. Review it again\.$/, () => 'error.targetChanged', {}],
    [/^The captured patch changed after preflight\.$/, () => 'error.patchChanged', {}],
    [/^The captured patch no longer matches its recorded hash\.$/, () => 'error.patchChanged', {}],
    [/^The captured patch is incomplete\.$/, () => 'error.patchIncomplete', {}],
    [/^The captured patch file is missing\.$/, () => 'error.patchMissing', {}],
    [/^Required check evidence is missing\.$/, () => 'error.checkEvidenceMissing', {}],
    [/^This run is not eligible to apply\.$/, () => 'error.notEligible', {}],
    [/^The preflight ticket has expired\.$/, () => 'error.ticketInvalid', {}],
    [/^The preflight ticket is invalid for this run or window\.$/, () => 'error.ticketInvalid', {}],
    [/^The run eligibility changed\. Run preflight again\.$/, () => 'error.ticketInvalid', {}],
    [/^The run is no longer available\.$/, () => 'error.ticketInvalid', {}],
    [/^A preflight ticket and acknowledgement are required\.$/, () => 'error.ticketInvalid', {}],
    [/^A preflight ticket is required\.$/, () => 'error.ticketInvalid', {}],
    [/^A valid window context is required\.$/, () => 'error.ticketInvalid', {}],
    [/^Acknowledge every skipped or truncated check before applying\.$/, () => 'error.ackRequired', {}],
    [/^Acknowledgements must be an array\.$/, () => 'error.ackRequired', {}],
    [/^Another apply operation is writing to this target\.$/, () => 'error.applyBusy', {}],
    [/^An apply operation is already in progress for this run\.$/, () => 'error.applyBusy', {}],
    [/^Verify the previous apply attempt\.$/, () => 'error.applyUncertain', {}],
    [/^The patch was written but its result record could not be saved\. Verify the target\.$/, () => 'error.applyUncertain', {}],
    [/^Could not record the apply intent\. Nothing was written\.$/, () => 'error.saveFailed', {}],
    [/^Target repository directory is unavailable\.$/, () => 'error.cwdUnavailable', {}],
    [/^Target repository is unavailable\.$/, () => 'error.cwdUnavailable', {}],
    [/^This historical run has no verifiable patch evidence\.$/, () => 'error.historyUnavailable', {}],
    [/^Cancellation requested\.$/, () => 'workflow.events.stoppingEvent', {}],
    [/^Unable to probe agent availability\.$/, () => 'error.agentUnavailable', {}],
    [/^Agent unavailable: ([\s\S]+)$/, () => 'error.agentUnavailable', {}],
    [/^This request did not come from the CLI Deck main window\.$/, () => 'error.forbiddenSender', {}],
    [/^Project memory was not found\.$/, () => 'memory.restartUnavailable', {}],
    [/^Session was not found in this project\.$/, () => 'memory.restartUnavailable', {}],
    [/^projectKey and sessionId are required\.$/, () => 'memory.restartUnavailable', {}]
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

  Object.assign(MESSAGES, {
    'app.localBadge': ['Local', '本机'],

    'common.retry': ['Retry', '重试'],
    'common.refresh': ['Refresh', '刷新'],
    'common.copy': ['Copy', '复制'],
    'common.copied': ['Copied', '已复制'],
    'common.yesterday': ['Yesterday', '昨天'],
    'common.open': ['Open', '打开'],
    'common.delete': ['Delete', '删除'],
    'common.edit': ['Edit', '编辑'],
    'common.resetFilters': ['Reset filters', '重置筛选'],
    'common.all': ['All', '全部'],
    'common.loading': ['Loading…', '加载中…'],
    'common.actions': ['Actions', '操作'],
    'common.more': ['More', '更多'],

    'nav.badgeRunning': ['Run {count}', '运行 {count}'],
    'nav.badgePending': ['Todo {count}', '待办 {count}'],

    'sidebar.recentRuns': ['Recent runs', '最近运行'],
    'sidebar.sortByTime': ['By start time', '按时间排序'],
    'sidebar.noRuns': ['No runs yet', '暂无运行'],
    'sidebar.workdir': ['Working folders', '工作目录'],
    'sidebar.currentProject': ['Current project', '当前项目'],
    'sidebar.allProjects': ['All projects', '全部项目'],
    'sidebar.recordsCount': ['{count} records', '{count} 条记录'],
    'sidebar.memoryLocalTitle': ['Stored only on this device', '仅保存在本机'],
    'sidebar.memoryLocalHint': [
      'Sessions with memory turned off are not added to project memory.',
      '关闭记录的会话不会出现在项目记忆中。'
    ],
    'sidebar.theme': ['Appearance', '切换外观'],
    'sidebar.themeLight': ['Light', '浅色'],
    'sidebar.themeDark': ['Dark', '深色'],
    'sidebar.themeAuto': ['System', '跟随系统'],
    'sidebar.language': ['Language', '语言'],
    'sidebar.settings': ['Settings', '设置'],
    'sidebar.langZh': ['中文', '中文'],
    'sidebar.langEn': ['EN', 'EN'],
    'sidebar.footerLocal': ['Local workspace', '本地工作区'],
    'sidebar.footerReady': ['Ready', '就绪'],

    'terminals.workspaceTitle': ['Terminal workspace', '终端工作区'],
    'terminals.runningCount': ['{count} running', '{count} 运行中'],
    'terminals.inputTarget': ['Input target', '输入目标'],
    'terminals.currentTarget': ['Current session', '当前会话'],
    'terminals.layoutTile': ['Tile', '平铺'],
    'terminals.layoutFocus': ['Focus', '聚焦'],
    'terminals.newSession': ['New session', '新建会话'],
    'terminals.focusSession': ['Focus session', '聚焦会话'],
    'terminals.unfocusSession': ['Restore tiling', '恢复平铺'],
    'terminals.sessionActions': ['Session actions', '会话操作'],
    'terminals.menu.rename': ['Rename', '重命名'],
    'terminals.menu.duplicate': ['Duplicate session', '复制会话'],
    'terminals.menu.copyCommand': ['Copy command', '复制命令'],
    'terminals.menu.openCwd': ['Open folder', '打开目录'],
    'terminals.menu.restart': ['Restart', '重启'],
    'terminals.menu.close': ['Close session', '关闭会话'],
    'terminals.memoryOffShort': ['Not recorded', '未记录'],
    'terminals.exitCode': ['Exit code {code}', '退出码 {code}'],
    'terminals.exitSignal': ['Signal {signal}', '信号 {signal}'],
    'terminals.exitedInputDisabled': ['Input disabled', '已停止输入'],
    'terminals.exitLabel': ['Exited', '已退出'],
    'terminals.restartAction': ['Restart session', '重新启动'],
    'terminals.cleanExited': ['Clean exited', '清理已退出'],
    'terminals.cleanExitedCount': ['Clean exited ({count})', '清理已退出 ({count})'],
    'terminals.tile.startingText': ['Starting session…', '正在启动会话…'],
    'terminals.tile.failedText': ['Failed to start: {error}', '启动失败：{error}'],
    'terminals.renameTitle': ['Rename session', '重命名会话'],
    'terminals.renameLabel': ['Session name', '会话名称'],
    'terminals.renameSave': ['Save name', '保存名称'],
    'terminals.renameRequired': ['Enter a session name.', '请输入会话名称。'],
    'terminals.closeDialogTitle': ['Close session', '关闭会话'],
    'terminals.restartDialogTitle': ['Restart session', '重启会话'],
    'terminals.closeConfirm': ['Close "{name}"?', '确认关闭「{name}」？'],
    'terminals.closeConfirmRunning': [
      'This terminates the running process in {cwd}.',
      '将终止正在 {cwd} 中运行的进程。'
    ],
    'terminals.closeConfirmExited': ['The process has exited.', '该进程已退出。'],
    'terminals.restartConfirm': ['Restart "{name}"?', '确认重启「{name}」？'],
    'terminals.restartConfirmRunning': [
      'This terminates the current process in {cwd} and starts a new session.',
      '将终止当前在 {cwd} 中运行的进程，并启动一个新会话。'
    ],
    'terminals.restartConfirmExited': [
      'This starts a new session with the same command and directory.',
      '将使用相同命令和目录启动一个新会话。'
    ],
    'terminals.confirmClose': ['Close session', '确认关闭'],
    'terminals.confirmRestart': ['Restart', '确认重启'],
    'terminals.toastClosed': ['Session closed', '会话已关闭'],
    'terminals.toastCleaned': ['{count} exited session(s) closed', '已清理 {count} 个已退出会话'],
    'terminals.toastRenamed': ['Session renamed', '会话已重命名'],
    'terminals.toastCommandCopied': ['Command copied', '命令已复制'],
    'terminals.toastRestarted': ['New session started', '已启动新会话'],
    'terminals.toastStartFailed': ['Could not start session: {error}', '无法启动会话：{error}'],
    'terminals.statusTarget': ['Current session · {name}', '当前会话 · {name}'],
    'terminals.noTarget': ['No active session', '未选择会话'],
    'terminals.unknownSession': ['This session no longer exists.', '该会话已不存在。'],

    'dialog.newSession': ['New session', '新建会话'],
    'dialog.restartTitle': ['Start a new session', '按历史配置新建会话'],
    'dialog.cli': ['CLI', 'CLI'],
    'dialog.chooseCli': ['Choose CLI', '选择 CLI'],
    'dialog.customCli': ['Custom command', '自定义命令'],
    'dialog.argsHint': [
      'One argument per row. Empty rows are sent as empty arguments; spaces, quotes and Unicode are preserved.',
      '每行一个参数，空行表示空参数；空格、引号和 Unicode 均原样保留。'
    ],
    'dialog.addArg': ['Add argument', '添加参数'],
    'dialog.removeArg': ['Remove argument', '移除参数'],
    'dialog.argPlaceholder': ['Argument {index}', '参数 {index}'],
    'dialog.memoryOnHint': [
      'This session writes logs, summaries and project memory locally on this device.',
      '本次会话会将日志、摘要和项目记忆记录在本机。'
    ],
    'dialog.memoryOffHint': [
      'When off, CLI Deck does not write logs, summaries or project memory for this session. The CLI may still keep its own history.',
      '关闭后，CLI Deck 不为本次会话写入日志、摘要或项目记忆；第三方 CLI 自身仍可能保留历史记录。'
    ],
    'dialog.restartNote': [
      'This starts a new session without restoring the previous conversation.',
      '重新启动会新建会话，不恢复旧对话。'
    ],
    'dialog.legacyNotice': [
      'Argument boundaries cannot be confirmed from this old record. Review the command before starting.',
      '参数边界无法确认，请核对后启动。'
    ],
    'dialog.legacyLabel': ['Old command line', '旧命令'],
    'dialog.legacyConfirm': ['I reviewed the command and arguments', '我已核对命令与参数'],
    'dialog.legacyParseHint': [
      'Parsed command: {command} · arguments: {args}',
      '将拆分为命令：{command} · 参数：{args}'
    ],
    'dialog.legacyParseFailed': ['Enter a command to start.', '请输入要启动的命令。'],
    'dialog.cwdMissing': [
      'The original working directory no longer exists. Choose another directory.',
      '原工作目录已不存在，请重新选择目录。'
    ],
    'dialog.presets': ['Presets', '预设'],
    'dialog.starting': ['Starting…', '正在启动…'],
    'dialog.untitled': ['Session', '会话'],
    'dialog.argsEmpty': ['No arguments', '无参数'],

    'settings.rawLogsHint': [
      'When global raw logging is off, CLI Deck still keeps session summaries and project memory, but stops writing raw terminal input/output to log files. Turning off memory for a single session creates no log, summary, or project update. Third-party CLIs may keep their own history.',
      '全局关闭原始日志后，CLI Deck 仍保留会话摘要与项目记忆，但不再把原始输入/输出写入日志文件；单次会话关闭记忆则不创建日志、摘要，也不更新项目记忆。第三方 CLI 自身记录不受此设置控制。'
    ],
    'dialog.rawLogsOffNote': [
      'Global raw logging is off: this session keeps its summary and project memory, but raw terminal input/output is not written to the log file.',
      '全局原始日志已关闭：本次会话仍会记录摘要与项目记忆，但原始输入/输出不会写入日志文件。'
    ],

    'memory.pageTitle': ['Project memory', '项目记忆'],
    'memory.recentScope': ['Recent records from this project', '当前项目的最近记录'],
    'memory.searchLabel': ['Search session name or CLI', '搜索会话名称或 CLI'],
    'memory.allStatuses': ['All statuses', '全部状态'],
    'memory.recordsShown': ['{count} records', '{count} 条记录'],
    'memory.recentCount': ['Recent {recent} / total {total} sessions', '最近 {recent} 条 / 累计 {total} 次'],
    'memory.restart': ['Restart', '重新启动'],
    'memory.restartTitle': ['Restart session', '重新启动'],
    'memory.restartNote': [
      'Restarting opens a new session with the same directory and command. The previous conversation is not restored.',
      '重新启动会沿用目录和命令，打开一个新会话。历史对话不会自动恢复。'
    ],
    'memory.localBadge': ['Stored locally', '本机记录'],
    'memory.colTime': ['Time', '时间'],
    'memory.colSession': ['Session / command', '会话 / 命令'],
    'memory.colResult': ['Result', '结果'],
    'memory.colDuration': ['Duration', '耗时'],
    'memory.colActions': ['Actions', '操作'],
    'memory.statusAll': ['All statuses', '全部状态'],
    'memory.viewLog': ['View log', '查看日志'],
    'memory.logUnavailable': ['Log file is unavailable', '日志文件不存在'],
    'memory.noMatching': ['No matching records.', '没有匹配的记录。'],
    'memory.resetFilters': ['Reset filters', '重置筛选'],
    'memory.browseHistory': ['Browse history', '浏览历史'],
    'memory.projectHistory': ['Project history', '历史项目'],
    'memory.backToCurrent': ['Back to current project', '返回当前项目'],
    'memory.backToProjects': ['Back to projects', '返回项目列表'],
    'memory.projectDetailTitle': ['Project details', '项目详情'],
    'memory.exportTitle': ['Export & manage', '导出与管理'],
    'memory.deleteProjectTitle': ['Delete project memory', '删除项目记忆'],
    'memory.deleteProjectBody': ['Delete the project memory for {cwd}?', '删除项目「{cwd}」的记忆？'],
    'memory.deleteKeepSessionFiles': ['Keep raw session files and logs (default)', '保留原始会话文件与日志（默认）'],
    'memory.deleteWithSessionFiles': [
      "Also delete this project's session files and logs",
      '同时删除该项目的会话文件与日志'
    ],
    'memory.deleteWithSessionFilesWarn': [
      'This permanently removes recorded session files for this project. This cannot be undone.',
      '这会永久删除该项目已记录的会话文件，且无法恢复。'
    ],
    'memory.confirmDelete': ['Delete memory', '确认删除'],
    'memory.deleted': ['Project memory deleted', '项目记忆已删除'],
    'memory.cleanupHint': [
      'Remove expired raw session logs according to retention settings.',
      '按保留期限清理过期的原始会话日志。'
    ],
    'memory.searchProjectsPlaceholder': ['Search folders, commands or failures', '搜索目录、命令或失败'],
    'memory.projectCount': ['{count} projects', '{count} 个项目'],
    'memory.loading': ['Loading…', '加载中…'],
    'memory.noProjects': ['No project memory yet.', '暂无项目记忆。'],
    'memory.restartUnavailable': ['This session could not be found in project memory.', '项目记忆中找不到该会话。'],
    'memory.restartNoCommand': [
      'No original command was recorded. Fill in the command and review before starting.',
      '未记录原始命令，请填写并核对后再启动。'
    ],
    'memory.legacyReview': [
      'Argument boundaries cannot be confirmed from this old record. Review the command before starting.',
      '参数边界无法确认，请核对后启动。'
    ],
    'memory.logPath': ['Log: {path}', '日志：{path}'],
    'memory.openProject': ['Open project', '打开项目'],
    'memory.moreActions': ['More actions', '更多操作'],

    'workflow.form.templates': ['Templates', '模板'],
    'workflow.form.templateReview': ['Implement & review', '实现并评审'],
    'workflow.form.templateReviewDesc': ['Plan, implement, review, and 1 fix round', '规划、实现、评审与 1 轮修复'],
    'workflow.form.templateImplement': ['Implement only', '仅实现'],
    'workflow.form.templateImplementDesc': ['Skip planning and review', '跳过规划与评审'],
    'workflow.form.templateReplaceConfirm': [
      'Apply the "{name}" template? It will replace the current planner, implementer, reviewer, and round settings. Objective, folder, and test command are kept.',
      '应用「{name}」模板？将替换当前的规划、实现、评审和轮数设置，保留目标、目录和测试命令。'
    ],
    'workflow.form.templateApplied': [
      'Template applied to the form. Review and preview before starting.',
      '模板已填入表单，请核对后预览执行计划。'
    ],
    'workflow.form.roleSkip': ['Skip', '跳过'],
    'workflow.form.roleProbing': ['Checking…', '探测中…'],
    'workflow.form.roleNotInstalled': ['Not installed', '未安装'],
    'workflow.form.roleProbeError': ['Check failed', '探测异常'],
    'workflow.form.roleAvailable': ['Available', '可用'],
    'workflow.form.roleUnavailableOption': ['{agent} (unavailable)', '{agent}（不可用）'],
    'workflow.form.roleUnavailableHint': [
      '{role}: {agent} is unavailable. Choose another agent or retry.',
      '{role}：{agent} 不可用，请改选或重新探测。'
    ],
    'workflow.form.roleNoneOption': ['Skip', '不使用'],
    'workflow.form.reprobe': ['Check again', '重新探测'],
    'workflow.form.cwdChecking': ['Inspecting directory…', '正在检查目录…'],
    'workflow.form.cwdCheckFailed': ['Directory check failed', '目录检查失败'],
    'workflow.form.isolationOk': [
      'Creates an isolated worktree from the current HEAD without local uncommitted changes.',
      '将从当前 HEAD 创建独立工作树，不包含本地未提交改动。'
    ],
    'workflow.form.isolationBlocked': [
      'Isolation unavailable. Choose a Git repository, or explicitly uncheck isolation to run directly.',
      '隔离不可用。请选择 Git 仓库，或明确取消隔离后直接运行。'
    ],
    'workflow.form.isolationNotGit': [
      'Isolation unavailable: this folder is not a Git repository.',
      '隔离不可用：该目录不是 Git 仓库。'
    ],
    'workflow.form.isolationNoHead': [
      'Isolation unavailable: this repository has no commit yet.',
      '隔离不可用：该仓库还没有提交。'
    ],
    'workflow.form.isolationProbeFailed': [
      'Isolation unavailable: Git could not inspect this folder.',
      '隔离不可用：无法通过 Git 检查该目录。'
    ],
    'workflow.form.isolationCwdMissing': ['This folder does not exist.', '目录不存在。'],
    'workflow.form.directWarning': [
      'Direct mode writes into {path}. It may modify or conflict with existing changes.',
      '直接运行会写入 {path}，可能影响已有改动。'
    ],
    'workflow.form.directRisk': [
      'Direct mode runs in the original folder and may modify your existing uncommitted changes.',
      '直接运行会在原目录中执行，可能修改已有未提交改动。'
    ],
    'workflow.form.directSelected': [
      'Direct mode is selected. It will run in the original folder.',
      '已选择直接运行，将在原目录中执行。'
    ],
    'workflow.form.isolationPermission': [
      'Agents can execute commands. Worktree isolation only separates file changes; it does not restrict system access.',
      '智能体可自动执行命令。工作树隔离仅分离文件改动，不限制系统访问。'
    ],
    'workflow.form.previewButton': ['Preview plan', '预览执行计划'],
    'workflow.form.previewing': ['Checking directory…', '正在检查目录…'],
    'workflow.form.noTest': ['No tests configured', '不运行测试'],
    'workflow.form.requiredFields': [
      'Fill in the objective, folder, and implementer.',
      '请填写任务目标、目录和实现者。'
    ],
    'workflow.form.submitting': ['Starting…', '正在启动…'],
    'workflow.form.probingHint': ['Checking available agents…', '正在探测可用智能体…'],
    'workflow.form.probeFailedHint': ['Could not check agents: {error}', '智能体探测失败：{error}'],

    'workflow.preview.title': ['Execution plan', '执行计划'],
    'workflow.preview.subtitle': [
      'Review the effective configuration before starting. No files have been changed.',
      '启动前核对有效配置，目前不会写入任何文件。'
    ],
    'workflow.preview.objective': ['Objective', '任务目标'],
    'workflow.preview.cwd': ['Project folder', '项目目录'],
    'workflow.preview.execution': ['Execution location', '执行位置'],
    'workflow.preview.executionWorktree': [
      'Isolated worktree from {root} (HEAD {head})',
      '从 {root} 创建独立工作树（HEAD {head}）'
    ],
    'workflow.preview.executionWorktreeSubdir': [
      'Subfolder: {sub} · base HEAD {head}',
      '子目录：{sub} · 基线 HEAD {head}'
    ],
    'workflow.preview.executionDirect': ['Directly in {cwd}', '直接在 {cwd} 中运行'],
    'workflow.preview.roles': ['Roles', '角色分工'],
    'workflow.preview.tests': ['Tests', '测试'],
    'workflow.preview.testsNone': ['No tests will run', '不运行测试'],
    'workflow.preview.checksSkipped': ['Checks not run', '未执行的检查'],
    'workflow.preview.checksSkippedReview': [
      'Review is skipped. Applying later requires manual acknowledgement.',
      '已跳过评审。之后应用补丁需要人工确认。'
    ],
    'workflow.preview.checksSkippedTest': [
      'Tests are skipped. Applying later requires manual acknowledgement.',
      '未配置测试。之后应用补丁需要人工确认。'
    ],
    'workflow.preview.checksNone': ['Review and tests are enabled.', '评审与测试均已启用。'],
    'workflow.preview.modeWorktree': ['Isolation: separate Git worktree', '隔离方式：独立 Git 工作树'],
    'workflow.preview.modeDirect': ['Direct mode: writes into the original folder', '直接运行：写入原目录'],
    'workflow.preview.maxRounds': ['Max fix rounds: {count}', '最大修复轮数：{count}'],
    'workflow.preview.roleItem': ['{role}: {agent}', '{role}：{agent}'],
    'workflow.preview.roleSkipped': ['{role}: skipped', '{role}：跳过'],
    'workflow.preview.back': ['Back to edit', '返回编辑'],
    'workflow.preview.startWorktree': ['Start in isolated worktree', '在独立工作树启动'],
    'workflow.preview.startDirect': ['Run directly in this folder', '直接在此目录运行'],
    'workflow.preview.directConfirm': [
      'I understand this runs in the original folder and may modify existing files.',
      '我已知晓：这会直接修改原目录及已有文件。'
    ],
    'workflow.preview.directReview': ['Direct run in {cwd}', '直接运行目录：{cwd}'],
    'workflow.preview.expired': [
      'The preview expired or the workspace changed. Go back and preview again.',
      '预览已过期或工作区已变化，请返回并重新预览。'
    ],
    'workflow.preview.startBlocked': ['Resolve the folder or agent problem before starting.', '请先解决目录或角色问题再启动。'],
    'workflow.preview.start': ['Start workflow', '启动工作流'],
    'workflow.preview.starting': ['Starting…', '正在启动…'],
    'workflow.preview.roleMissing': ['{role}: {agent} (unavailable)', '{role}：{agent}（不可用）'],
    'workflow.preview.defaultTitle': ['Workflow', '工作流'],
    'workflow.preview.checkPreview': ['No execution has started.', '尚未开始执行。'],

    'workflow.status.stopping': ['Stopping…', '正在停止'],
    'workflow.status.ready': ['Ready to apply', '待应用'],
    'workflow.status.manual': ['Manual confirmation required', '待人工确认'],
    'workflow.status.testFailed': ['Tests failed', '测试失败'],
    'workflow.status.uncertain': ['Verify apply', '待核对'],
    'workflow.status.applied': ['Applied', '已应用'],
    'workflow.status.needsReview': ['Needs review', '需复核'],
    'workflow.status.failedShort': ['Failed', '失败'],
    'workflow.status.blocked': ['Completed', '已完成'],
    'workflow.state.uncertain': ['Verify the previous apply attempt', '上次写入结果待核对'],
    'workflow.state.applied': ['Applied to the working tree. Changes are uncommitted.', '已写入目标工作区，尚未提交'],
    'workflow.state.appliedAt': ['Applied at {time}', '应用于 {time}'],
    'workflow.badge.running': ['Run {count}', '运行 {count}'],
    'workflow.badge.pending': ['Todo {count}', '待办 {count}'],
    'workflow.runs.sortByTime': ['By start time', '按时间排序'],
    'workflow.runs.reuse': ['Reuse config', '复用配置新建'],
    'workflow.runs.reuseTip': [
      'Fill a new task from this run without overwriting history',
      '用此运行的配置新建任务，不覆盖旧历史'
    ],
    'workflow.detail.runId': ['Run ID', '运行 ID'],
    'workflow.detail.branch': ['Branch', '分支'],
    'workflow.detail.sourceHead': ['Base HEAD {head}', '基线 {head}'],
    'workflow.detail.copyRunId': ['Copy run ID', '复制运行 ID'],
    'workflow.detail.copyWorkspacePath': ['Copy workspace path', '复制工作区路径'],
    'workflow.detail.copyRepoPath': ['Copy repository path', '复制原仓库路径'],
    'workflow.detail.openMore': ['More actions', '更多操作'],
    'workflow.detail.directRepoShort': ['Direct · Git repo', '直接运行 · Git 仓库'],
    'workflow.detail.directShort': ['Direct mode', '直接运行'],
    'workflow.detail.worktreeBranch': ['Worktree · {branch}', '独立工作树 · {branch}'],
    'workflow.detail.worktreeShort': ['Isolated worktree', '独立工作树'],
    'workflow.detail.stopRequested': ['Stopping… waiting for the process to end', '正在停止…等待进程结束'],
    'workflow.detail.stopConfirmTitle': ['Stop workflow', '停止工作流'],
    'workflow.detail.stopConfirmBody': ['Stop "{objective}"?', '确认停止「{objective}」？'],
    'workflow.detail.stopConfirmTarget': ['Target: {target}', '目标：{target}'],
    'workflow.detail.stopConfirmImpact': [
      'The running agent or test process will be terminated. Changes already written inside the isolated worktree may remain on disk.',
      '正在运行的智能体或测试进程将被终止；已写入独立工作树中的文件可能保留。'
    ],
    'workflow.detail.stopConfirmImpactDirect': [
      'The running agent or test process will be terminated. Files already modified in the original folder are NOT rolled back.',
      '正在运行的智能体或测试进程将被终止；原目录中已修改的文件不会回滚。'
    ],
    'workflow.detail.stopConfirmAction': ['Stop workflow', '停止工作流'],
    'workflow.detail.stoppingButton': ['Stopping…', '正在停止…'],
    'workflow.detail.toastStopRequested': [
      'Stop requested. Waiting for the process to end.',
      '已请求停止，等待进程结束。'
    ],
    'workflow.detail.toastStopFailed': ['Could not stop: {error}', '停止失败：{error}'],
    'workflow.detail.workDir': ['Workspace', '工作区'],
    'workflow.detail.originalRepo': ['Original repo', '原仓库'],

    'workflow.stage.plan': ['Plan', '规划'],
    'workflow.stage.implement': ['Implement', '实现'],
    'workflow.stage.reviewFirst': ['Initial review', '初审'],
    'workflow.stage.reviewAgain': ['Re-review', '复审'],
    'workflow.stage.reviewN': ['Re-review {n}', '复审 {n}'],
    'workflow.stage.fix': ['Fix', '修复'],
    'workflow.stage.fixN': ['Fix {n}', '修复 {n}'],
    'workflow.stage.test': ['Test', '测试'],
    'workflow.stage.waiting': ['Waiting', '等待'],
    'workflow.stage.waitingFix': ['Waiting for fix', '等待修复'],
    'workflow.stage.waitingPass': ['Waiting for pass', '等待通过'],
    'workflow.stage.verdictFail': ['Needs changes', '需修改'],
    'workflow.stage.verdictMissing': ['No verdict', '缺少结论'],
    'workflow.stage.failed': ['Failed', '失败'],
    'workflow.stage.completed': ['Completed', '完成'],
    'workflow.stage.cancelled': ['Cancelled', '已取消'],
    'workflow.stage.running': ['Running', '进行中'],

    'workflow.tabs.summary': ['Summary', '统计'],
    'workflow.tabs.statsFiles': ['{count} files', '{count} 个文件'],
    'workflow.tabs.exitCode': ['Exit code {code}', '退出码 {code}'],
    'workflow.tabs.exitSignal': ['Signal {signal}', '信号 {signal}'],
    'workflow.tabs.timedOut': ['Timed out', '超时'],
    'workflow.tabs.testFailed': ['Test failed', '测试失败'],

    'workflow.diff.title': ['Changes', '代码差异'],
    'workflow.diff.files': ['Files', '变更文件'],
    'workflow.diff.unified': ['Unified view', '统一视图'],
    'workflow.diff.raw': ['Raw diff', '原始差异'],
    'workflow.diff.showRaw': ['Show raw diff', '查看原始差异'],
    'workflow.diff.showUnified': ['Back to unified view', '统一视图'],
    'workflow.diff.emptyTitle': ['No changes', '没有可显示的改动'],
    'workflow.diff.reasonEmpty': ['This run produced no changes.', '本次运行没有产生改动。'],
    'workflow.diff.reasonMissing': ['The captured diff file is missing.', '差异文件不存在或已被清理。'],
    'workflow.diff.reasonCorrupted': ['The diff file no longer matches the recorded hash.', '差异文件内容与记录不一致。'],
    'workflow.diff.reasonIncomplete': ['The diff was not captured completely.', '差异捕获不完整，不能作为完整结果。'],
    'workflow.diff.reasonLoadFailed': ['Could not load the diff.', '无法加载差异。'],
    'workflow.diff.reasonDirectReference': [
      'Direct mode reference only. This diff is read-only and cannot be applied.',
      '直接运行仅提供参考差异，只读显示，不提供应用。'
    ],
    'workflow.diff.reasonUnverified': [
      'This patch has no recorded hash. It is shown read-only and cannot be applied.',
      '此补丁没有可核对的哈希，仅只读展示，不可应用。'
    ],
    'workflow.diff.reasonLegacy': [
      'Historical run loaded as read-only. Its evidence cannot be verified for applying.',
      '历史记录以只读方式显示，缺少可核对的应用证据。'
    ],
    'workflow.diff.binary': ['Binary file. Textual diff is not available.', '二进制文件，无法以文本方式显示差异。'],
    'workflow.diff.noNewline': ['No newline at end of file', '文件末尾没有换行'],
    'workflow.diff.statusAdded': ['Added', '新增'],
    'workflow.diff.statusDeleted': ['Deleted', '删除'],
    'workflow.diff.statusRenamed': ['Renamed', '改名'],
    'workflow.diff.statusModified': ['Modified', '修改'],
    'workflow.diff.statusCopied': ['Copied', '复制'],
    'workflow.diff.modeChanged': ['Permissions changed', '权限变更'],
    'workflow.diff.copyPath': ['Copy path', '复制路径'],
    'workflow.diff.pathCopied': ['Path copied', '路径已复制'],
    'workflow.diff.rawFallback': [
      'Showing raw diff because this patch could not be parsed into files.',
      '无法解析为文件视图，已显示原始差异。'
    ],
    'workflow.diff.retry': ['Retry', '重试'],
    'workflow.diff.bytes': ['{bytes} bytes', '{bytes} 字节'],
    'workflow.diff.sizeWarning': [
      'This diff is large; only the first {count} lines are rendered. Use raw diff for the rest.',
      '差异较大，仅渲染前 {count} 行，其余请查看原始差异。'
    ],
    'workflow.output.stage': ['Stage', '阶段'],
    'workflow.output.stageMissing': ['Select a stage to see its output.', '选择阶段查看输出。'],
    'workflow.output.statusLabel': ['Status', '状态'],
    'workflow.output.duration': ['Duration', '耗时'],
    'workflow.output.promptCollapsed': ['Show prompt', '展开提示词'],
    'workflow.output.verdict': ['Verdict', '结论'],
    'workflow.output.noStages': ['No stages have been recorded for this run.', '本次运行还没有阶段记录。'],
    'workflow.output.artifactNote': ['Artifact: {name}', '产物：{name}'],
    'workflow.output.liveHint': [
      'Live text streams in Events and is saved here when the stage completes.',
      '实时文本显示在“事件”，阶段完成后会保存到这里。'
    ],
    'workflow.output.stageFailedTitle': ['Stage failed', '阶段失败'],
    'workflow.output.stageError': ['Error: {error}', '错误：{error}'],
    'workflow.output.promptLabel': ['Prompt', '提示词'],
    'workflow.output.commandLabel': ['Command', '命令'],

    'workflow.test.title': ['Test log', '测试日志'],
    'workflow.test.command': ['Command', '命令'],
    'workflow.test.noCommand': ['No test command was configured for this run.', '本次运行未配置测试命令。'],
    'workflow.test.notRun': ['The test stage has not run yet.', '测试阶段尚未运行。'],
    'workflow.test.exitCodeValue': ['Exit code', '退出码'],
    'workflow.test.signalValue': ['Signal', '信号'],
    'workflow.test.timedOut': ['Timed out after 10 minutes', '10 分钟后超时'],
    'workflow.test.spawnFailed': ['Failed to start', '启动失败'],
    'workflow.test.truncated': ['Output was truncated at the capture limit.', '输出超过上限，末尾已截断。'],
    'workflow.test.outputLabel': ['Output', '输出'],
    'workflow.test.summary': ['Test result', '测试结果'],
    'workflow.test.completedOk': ['Tests passed (exit code 0)', '测试通过（退出码 0）'],
    'workflow.test.completedFailed': ['Tests failed (exit code {code})', '测试失败（退出码 {code}）'],
    'workflow.test.completedSignal': ['Tests terminated by signal {signal}', '测试被信号 {signal} 终止'],
    'workflow.test.completedTimeout': ['Test command timed out', '测试命令超时'],
    'workflow.test.completedSpawn': ['Test command failed to start', '测试命令无法启动'],
    'workflow.test.running': ['Test command is running…', '测试命令运行中…'],
    'workflow.test.noTestCounts': [
      'Test case counts are not shown unless a trusted report is parsed.',
      '未解析到可信测试报告，不显示用例数量。'
    ],
    'workflow.test.notRunChecksSkipped': ['The test check is skipped in this run.', '本次运行已跳过测试。'],
    'workflow.test.notConfiguredChecksSkipped': ['No test command was configured.', '未配置测试命令。'],

    'workflow.events.title': ['Events', '实时事件'],
    'workflow.events.live': ['Live', '实时事件'],
    'workflow.events.recordsTitle': ['Recorded stages', '阶段记录'],
    'workflow.events.recordsHint': [
      'No live event stream is available for this run in this app session. Showing persisted stage records instead.',
      '本次运行在当前应用会话中没有实时事件流，以下显示持久化的阶段记录。'
    ],
    'workflow.events.returnLatest': ['Back to latest', '回到最新'],
    'workflow.events.following': ['Following latest', '跟随最新'],
    'workflow.events.paused': ['Auto-follow paused', '已暂停跟随'],
    'workflow.events.empty': ['No events yet.', '暂无事件。'],
    'workflow.events.noRecords': ['No persisted stage records for this run.', '本次运行没有持久化阶段记录。'],
    'workflow.events.failureTitle': ['Run failed', '运行失败'],
    'workflow.events.diffEvent': ['Diff captured', '已捕获改动'],
    'workflow.events.diffEventStat': ['Diff captured: {stat}', '已捕获改动：{stat}'],
    'workflow.events.noChangesEvent': ['No Git changes', '未检测到 Git 改动'],
    'workflow.events.workspaceEvent': ['Workspace ready', '工作区就绪'],
    'workflow.events.appliedEvent': ['Patch applied to target repository', '补丁已应用到原仓库'],
    'workflow.events.stoppingEvent': ['Stop requested', '已请求停止'],
    'workflow.events.assistant': ['Output', '输出'],
    'workflow.events.you': ['Input', '输入'],
    'workflow.events.agentActivity': ['Agent activity', '智能体动态'],

    'workflow.summary.title': ['Run summary', '运行摘要'],
    'workflow.summary.decision': ['Decision', '应用结论'],
    'workflow.summary.reasons': ['Reasons', '原因'],
    'workflow.summary.missing': ['Missing evidence', '缺少的证据'],
    'workflow.summary.skipped': ['Skipped checks', '已跳过的检查'],
    'workflow.summary.requiredAcks': ['Required confirmations', '需要确认项'],
    'workflow.summary.skippedReview': ['Review skipped', '跳过评审'],
    'workflow.summary.skippedTest': ['Tests skipped', '未配置测试'],
    'workflow.summary.truncatedReview': ['Review input was truncated', '评审输入被截断'],
    'workflow.summary.reasonReady': ['All required checks passed. The patch is ready to apply.', '检查齐全，补丁可以应用。'],
    'workflow.summary.reasonManual': [
      'Some checks were skipped or truncated. Manual acknowledgement is required before applying.',
      '存在跳过或截断的检查，应用前需要人工确认。'
    ],
    'workflow.summary.reasonApplied': [
      'This patch was applied to the target working tree. Changes are uncommitted.',
      '补丁已写入目标工作区，尚未提交。'
    ],
    'workflow.summary.reasonUncertain': [
      'The previous apply attempt has an uncertain result. Verify the target folder manually before retrying.',
      '上次写入结果待核对，请先人工检查目标目录，不要自动重试。'
    ],
    'workflow.summary.reasonRunning': ['The workflow is still running.', '工作流仍在运行中。'],
    'workflow.summary.reasonStopping': ['A stop has been requested; waiting for the real final state.', '已请求停止，正在等待真实终态。'],
    'workflow.summary.reasonFailed': ['The workflow failed before completion.', '工作流未能完成。'],
    'workflow.summary.reasonNeedsReview': ['The reviewer requested changes or gave no final verdict.', '评审要求修改或未给出明确结论。'],
    'workflow.summary.reasonCancelled': ['The workflow was cancelled.', '工作流已取消。'],
    'workflow.summary.reasonDirect': ['This run modified the project directly; there is no patch to apply.', '本次运行直接修改了项目，没有可应用的补丁。'],
    'workflow.summary.reasonNoPatch': ['No changes were captured.', '没有捕获到可应用的改动。'],
    'workflow.summary.reasonPatchMissing': ['The captured patch file is missing.', '补丁文件缺失。'],
    'workflow.summary.reasonPatchChanged': ['The captured patch file changed after it was recorded.', '补丁文件与记录不一致。'],
    'workflow.summary.reasonPatchIncomplete': ['The captured patch is incomplete.', '补丁捕获不完整。'],
    'workflow.summary.reasonHistory': ['This historical run has no verifiable evidence for applying.', '历史运行缺少可核对的应用证据。'],
    'workflow.summary.reasonEvidence': ['Required review or test evidence is missing.', '缺少必要的评审或测试证据。'],
    'workflow.summary.reasonUnknown': ['The run is not eligible to apply.', '当前状态不可应用。'],
    'workflow.summary.reasonAlreadyWriting': ['An apply operation is already in progress.', '已有写入操作正在进行。'],
    'workflow.summary.reasonDirectRun': ['Direct mode cannot be applied as a patch.', '直接运行不提供应用。'],
    'workflow.summary.reasonTestFailed': ['The test stage did not pass.', '测试阶段未通过。'],
    'workflow.summary.reasonReviewFailed': ['The final review did not pass.', '最后一次评审未通过。'],
    'workflow.summary.reasonReviewMissing': ['No final review result was recorded.', '缺少最终评审结论。'],
    'workflow.summary.reasonReviewNoVerdict': ['The final review did not end with an explicit verdict.', '最终评审未给出明确结论。'],
    'workflow.summary.reasonReviewMismatch': ['The final review did not check the final diff.', '最终评审检查的差异与最终补丁不一致。'],
    'workflow.summary.reasonTestMissing': ['No test result was recorded for this run.', '缺少测试结果。'],
    'workflow.summary.reasonTestMismatch': ['The test run is not tied to the final diff.', '测试结果与最终补丁不一致。'],
    'workflow.summary.reasonRunFailed': ['The workflow failed.', '工作流失败。'],
    'workflow.summary.reasonUnknownStatus': ['The run is in an unknown state.', '运行处于未知状态。'],
    'workflow.summary.reasonLegacy': ['Historical run loaded read-only.', '历史记录仅以只读方式显示。'],
    'workflow.summary.checks': ['Checks', '检查证据'],
    'workflow.summary.checkReview': ['Review', '评审'],
    'workflow.summary.checkTest': ['Tests', '测试'],
    'workflow.summary.checkPlan': ['Planning', '规划'],
    'workflow.summary.checkStateRequired': ['Required', '必选'],
    'workflow.summary.checkStateSkipped': ['Skipped', '跳过'],
    'workflow.summary.checkStatePassed': ['Passed', '通过'],
    'workflow.summary.checkStateFailed': ['Failed', '未通过'],
    'workflow.summary.checkStateMissing': ['Missing', '缺失'],
    'workflow.summary.checkStateNotConfigured': ['Not configured', '未配置'],
    'workflow.summary.verdictLine': ['Final verdict: {verdict}', '最终结论：{verdict}'],
    'workflow.summary.verdictNone': ['No verdict', '无结论'],
    'workflow.summary.reviewRounds': ['Review rounds', '评审轮数'],
    'workflow.summary.fixRounds': ['Fix rounds', '修复轮数'],
    'workflow.summary.testExit': ['Test exit', '测试退出'],
    'workflow.summary.notRun': ['Not run', '未运行'],
    'workflow.summary.diffStats': ['Changes', '改动统计'],
    'workflow.summary.filesChanged': ['{count} files', '{count} 个文件'],
    'workflow.summary.adds': ['+{count} added', '+{count} 新增'],
    'workflow.summary.dels': ['-{count} deleted', '-{count} 删除'],
    'workflow.summary.artifacts': ['Artifacts', '产物'],
    'workflow.summary.noArtifacts': ['No artifacts recorded.', '暂无产物。'],
    'workflow.summary.roles': ['Roles', '角色分工'],
    'workflow.summary.mode': ['Mode', '运行模式'],
    'workflow.summary.startedAt': ['Started', '开始时间'],
    'workflow.summary.endedAt': ['Ended', '结束时间'],
    'workflow.summary.error': ['Error', '错误'],
    'workflow.summary.paths': ['Modified files', '涉及文件'],
    'workflow.summary.noPaths': ['No file paths recorded.', '未记录文件路径。'],
    'workflow.summary.decisionReady': ['Ready to apply', '待应用'],
    'workflow.summary.decisionManual': ['Manual confirmation required', '待人工确认'],
    'workflow.summary.decisionBlocked': ['Not applicable', '不可应用'],
    'workflow.summary.decisionApplied': ['Applied', '已应用'],
    'workflow.summary.decisionUncertain': ['Verify apply', '待核对'],
    'workflow.summary.decisionWriting': ['Applying…', '正在应用…'],
    'workflow.summary.generatedFrom': ['Derived from actual run state and Git output.', '来自实际运行状态与 Git 输出。'],

    'workflow.apply.button': ['Apply to original repo', '应用到原仓库'],
    'workflow.apply.dialogTitle': ['Apply to original repository', '确认应用到原仓库'],
    'workflow.apply.dialogTitleManual': ['Some checks were not run. Confirm manually.', '检查未全部执行，请人工核对'],
    'workflow.apply.checkingTitle': ['Checking target repository…', '正在检查目标仓库'],
    'workflow.apply.checking': [
      'Checking target repository and patch before writing. Confirmation is disabled until the check completes.',
      '正在检查目标仓库与补丁，检查完成前不能确认写入。'
    ],
    'workflow.apply.source': ['Source', '来源'],
    'workflow.apply.sourceBranch': ['Source branch', '来源分支'],
    'workflow.apply.targetDir': ['Target folder', '写入目录'],
    'workflow.apply.targetBranch': ['Target branch', '目标分支'],
    'workflow.apply.targetHead': ['Target HEAD', '目标 HEAD'],
    'workflow.apply.scope': ['Scope', '变更范围'],
    'workflow.apply.scopeValue': ['{files} file(s)  +{adds}  -{dels}', '{files} 个文件  +{adds}  -{dels}'],
    'workflow.apply.existingChanges': ['Existing changes', '已有改动'],
    'workflow.apply.existingClean': ['The target working tree has no uncommitted changes.', '目标工作区没有未提交改动。'],
    'workflow.apply.existingDirty': [
      'Unrelated existing changes will be preserved: {staged} staged, {unstaged} unstaged, {untracked} untracked.',
      '无关的已有改动会保留：已暂存 {staged}、未暂存 {unstaged}、未跟踪 {untracked}。'
    ],
    'workflow.apply.dirtySample': ['Examples: {list}', '例如：{list}'],
    'workflow.apply.checkReviewPassShort': ['Review passed', '评审通过'],
    'workflow.apply.checkTestPass': ['Tests passed', '测试通过'],
    'workflow.apply.checkPatchOk': ['Patch precheck passed', '补丁预检通过'],
    'workflow.apply.checkReviewSkipped': ['Review skipped', '跳过评审'],
    'workflow.apply.checkTestSkipped': ['No tests configured', '未配置测试'],
    'workflow.apply.checkReviewTruncated': ['Review input truncated', '评审输入已截断'],
    'workflow.apply.headChanged': ['Target HEAD differs from the workflow base. Review carefully.', '目标 HEAD 与工作流基线不一致，请仔细核对。'],
    'workflow.apply.branchChanged': ['Target branch differs from the recorded source branch.', '目标分支与记录的来源分支不一致。'],
    'workflow.apply.impact': [
      'The patch updates files in the target working tree and keeps uncommitted changes. It does not commit or push automatically.',
      '补丁会修改目标工作区的文件，保留未提交更改，不会自动提交或推送。'
    ],
    'workflow.apply.ackLabelReview': ['I reviewed the diff and understand review was skipped for this apply.', '我已人工核对差异，知悉本次未评审。'],
    'workflow.apply.ackLabelTest': ['I understand no tests were run for this apply.', '我已知悉本次未运行测试。'],
    'workflow.apply.ackLabelTruncated': ['I understand the reviewer only saw a truncated diff.', '我已知悉评审者看到的差异已被截断。'],
    'workflow.apply.ackRequired': ['Acknowledge every item before applying.', '请逐项勾选确认后再应用。'],
    'workflow.apply.confirm': ['Confirm apply', '确认应用'],
    'workflow.apply.applying': ['Applying…', '正在应用…'],
    'workflow.apply.cancel': ['Cancel', '取消'],
    'workflow.apply.footerPreview': ['Nothing has been written yet.', '尚未写入任何内容。'],
    'workflow.apply.footerManual': ['Confirm each acknowledgement to enable apply.', '请逐项确认后启用应用按钮。'],
    'workflow.apply.success': ['Applied to the working tree. Changes are uncommitted.', '已写入目标工作区，尚未提交'],
    'workflow.apply.successTitle': ['Applied to the working tree', '已写入目标工作区'],
    'workflow.apply.successBody': ['Applied to the working tree. Changes are uncommitted.', '已写入目标工作区，尚未提交'],
    'workflow.apply.openTarget': ['Open target folder', '打开目标目录'],
    'workflow.apply.viewDiff': ['View diff', '查看差异'],
    'workflow.apply.retryCheck': ['Check again', '重新检查'],
    'workflow.apply.refreshTicket': ['Refresh check', '重新预检'],
    'workflow.apply.ticketExpired': ['The preflight expired. Run the check again before applying.', '预检已过期，请重新检查后再应用。'],
    'workflow.apply.targetChangedTitle': ['The target changed. Review it again.', '目标已变化，请重新核对'],
    'workflow.apply.targetChangedBody': [
      'Files, index, HEAD, or branch changed after preflight. The old confirmation is no longer valid.',
      '预检后目标文件、暂存区、HEAD 或分支发生变化，旧确认已失效。'
    ],
    'workflow.apply.patchChangedTitle': ['The patch changed', '补丁已变化'],
    'workflow.apply.patchChangedBody': [
      'The captured patch no longer matches what was checked. Run preflight again.',
      '补丁与预检时不一致，请重新预检。'
    ],
    'workflow.apply.conflictTitle': ['Patch cannot be applied', '补丁暂时无法应用'],
    'workflow.apply.conflictBody': ['Patch conflict. No changes were applied.', '目标文件已有冲突，本次未写入。'],
    'workflow.apply.conflictHeading': ['Git precheck result', 'Git 预检结果'],
    'workflow.apply.conflictFiles': ['Conflicting files', '冲突文件'],
    'workflow.apply.conflictFilesUnknown': [
      'No conflicting path was reported. See the Git output below.',
      '未报告具体冲突路径，请查看下方 Git 输出。'
    ],
    'workflow.apply.conflictHint': [
      'Review the changes in the original repository and check again. The isolated worktree and patch are preserved.',
      '请先核对原仓库中的改动，再重新检查。独立工作树与补丁已保留。'
    ],
    'workflow.apply.openRepo': ['Open original repo', '打开原仓库'],
    'workflow.apply.uncertainTitle': ['Verify the previous apply attempt', '上次写入结果待核对'],
    'workflow.apply.uncertainBody': [
      'The previous apply did not finish cleanly. It may or may not have written files. Automatic retry is disabled.',
      '上次写入没有正常结束，目标文件可能已写入也可能未写入；已禁止自动再次应用。'
    ],
    'workflow.apply.uncertainGuide': [
      'Check the target folder and Git status manually. Copy diagnostics if you need help.',
      '请人工检查目标目录与 Git 状态，必要时复制诊断信息。'
    ],
    'workflow.apply.copyDiagnostics': ['Copy diagnostics', '复制诊断'],
    'workflow.apply.diagnosticsCopied': ['Diagnostics copied', '诊断信息已复制'],
    'workflow.apply.busy': ['Another apply is writing to this target. Try again shortly.', '另一个任务正在写入该目标，请稍后再试。'],
    'workflow.apply.saveFailed': ['Could not record the apply intent. Nothing was written.', '无法记录写入意图，本次未写入。'],
    'workflow.apply.alreadyApplied': ['This patch was already applied.', '补丁已应用。'],
    'workflow.apply.notEligible': ['This run is not eligible to apply.', '当前运行不可应用。'],
    'workflow.apply.reasonCheckMissing': [
      'Required review or test evidence is missing. Fix or rerun instead of acknowledging.',
      '缺少必要的评审或测试证据，不能通过勾选绕过。'
    ],
    'workflow.apply.statusApplied': ['Already applied', '已应用'],
    'workflow.apply.statusConflict': ['Conflict', '冲突'],
    'workflow.apply.statusTargetChanged': ['Target changed', '目标已变化'],
    'workflow.apply.statusError': ['Check failed', '检查失败'],
    'workflow.apply.diagnosticsTitle': ['Diagnostics', '诊断信息'],
    'workflow.apply.errorDetail': ['Details', '详情'],
    'workflow.apply.confirmDialogTitle': ['Confirm apply', '确认应用'],
    'workflow.apply.manualDialogTitle': ['Manual confirmation', '人工确认'],
    'workflow.apply.checkPassed': ['Checks passed', '检查通过'],
    'workflow.apply.requiredAcksTitle': ['Required confirmations', '需要确认'],
    'workflow.apply.dirtyMoreItems': ['…and {count} more', '…另有 {count} 项'],

    'error.directConfirm': ['Direct mode requires explicit confirmation.', '直接运行需要明确确认。'],
    'error.previewStale': ['The preview expired or the workspace changed. Preview again.', '预览已过期或工作区已变化，请重新预览。'],
    'error.notGit': ['This folder is not a Git repository.', '该目录不是 Git 仓库。'],
    'error.noHead': ['This repository has no commits yet.', '该仓库还没有提交。'],
    'error.gitProbeFailed': ['Git could not inspect this folder.', 'Git 无法检查该目录。'],
    'error.cwdUnavailable': ['The project folder does not exist or is unavailable.', '项目目录不存在或不可用。'],
    'error.agentUnavailable': ['An agent is unavailable. Choose another or check again.', '有智能体不可用，请改选或重新探测。'],
    'error.isolationFailed': ['Worktree unavailable. Nothing was started.', '独立工作树不可用，本次未启动。'],
    'error.patchConflict': ['Patch conflict. No changes were applied.', '补丁冲突，本次未写入。'],
    'error.targetChanged': ['The target changed. Review it again.', '目标已变化，请重新核对。'],
    'error.patchChanged': ['The captured patch changed. Run preflight again.', '补丁已变化，请重新预检。'],
    'error.patchIncomplete': ['The captured patch is incomplete.', '差异捕获不完整。'],
    'error.noPatch': ['This run has no changes to apply.', '本次运行没有可应用的改动。'],
    'error.historyUnavailable': ['This historical run has no verifiable evidence for applying.', '历史运行缺少可核对的应用证据。'],
    'error.checkEvidenceMissing': ['Required review or test evidence is missing.', '缺少必要的评审或测试证据。'],
    'error.ticketInvalid': ['The preflight ticket is invalid or expired. Run the check again.', '预检票据无效或已过期，请重新检查。'],
    'error.ackRequired': ['Acknowledge every required item before applying.', '请逐项确认后再应用。'],
    'error.applyBusy': ['Another apply is writing to this target.', '另一个写入操作正在进行。'],
    'error.applyUncertain': ['The previous apply result needs manual verification.', '上次写入结果待核对。'],
    'error.saveFailed': ['Could not save the apply intent. Nothing was written.', '无法保存写入意图，本次未写入。'],
    'error.gitTimeout': ['Git timed out.', 'Git 执行超时。'],
    'error.gitSignal': ['Git was terminated by a signal.', 'Git 被信号终止。'],
    'error.gitSpawnFailed': ['Git could not start.', 'Git 无法启动。'],
    'error.validation': ['Please check the form fields.', '请检查表单字段。'],
    'error.closedBeforeCompletion': ['App closed before completion.', '应用已关闭，运行未完成。'],
    'error.testSpawn': ['Test command failed to start: {detail}', '测试命令无法启动：{detail}'],
    'error.testSignal': ['Test command was terminated by signal {signal}.', '测试命令被信号 {signal} 终止。'],
    'error.worktreeHeadChanged': ['The worktree HEAD changed after completion. Review and run again.', '完成后工作树 HEAD 发生变化，请复核并重新运行。'],
    'error.worktreeDiffChanged': ['The worktree diff changed after review or tests. Review and run again.', '评审或测试后工作树差异发生变化，请复核并重新运行。'],
    'error.pathNotFound': ['Path does not exist.', '路径不存在。'],
    'error.openPathFailed': ['Unable to open the path.', '无法打开该路径。'],
    'error.forbiddenSender': ['This request is not allowed.', '该请求不被允许。'],
    'error.patchApplyFailed': ['Git could not apply the patch.', 'Git 无法应用该补丁。'],
    'error.applyInterrupted': ['The apply was interrupted by app shutdown. Verify the target folder.', '应用关闭导致写入中断，请核对目标目录。'],
    'error.notEligible': ['This run is not eligible to apply.', '当前运行不可应用。'],

    'terminals.home.title': ['Start a terminal', '启动终端'],
    'terminals.home.subtitle': ['Choose a project, then start a CLI below.', '选择项目后，在下方启动 CLI'],
    'terminals.home.projectDefault': ['Default folder', '默认目录'],
    'terminals.home.projectSelected': ['Selected', '已选择'],
    'terminals.home.projectSession': ['Current session folder', '当前会话目录'],
    'terminals.home.projectMemory': ['From memory', '记忆项目'],
    'terminals.home.changeDir': ['Change folder', '更换目录'],
    'terminals.home.closeDir': ['Done', '收起'],
    'terminals.home.pathLabel': ['Project folder', '项目目录'],
    'terminals.home.pathPlaceholder': ['Paste an absolute path', '粘贴绝对路径'],
    'terminals.home.recentTitle': ['Recent projects', '最近项目'],
    'terminals.home.recentHint': ['Select a folder; nothing runs automatically', '选择目录，不会自动运行'],
    'terminals.home.chooseCli': ['Choose CLI', '选择 CLI'],
    'terminals.home.customCommand': ['Custom command', '自定义命令'],
    'terminals.home.nameAndArgs': ['Name & arguments', '名称与参数'],
    'terminals.home.collapseOptions': ['Hide options', '收起选项'],
    'terminals.home.optionsSummary': ['{name} · {count} argument(s)', '{name} · {count} 个参数'],
    'terminals.home.advancedTitle': ['Name, command & arguments', '名称、命令与参数'],
    'terminals.home.available': ['Available', '可用'],
    'terminals.home.missing': ['Command not found', '未找到命令'],
    'terminals.home.probing': ['Checking…', '检测中…'],
    'terminals.home.probeError': ['Check failed', '探测异常'],
    'terminals.home.probingHint': ['Still checking local commands. You can try starting, but the command may not be installed.', '仍在检测本机命令，可以尝试启动，但命令可能不存在。'],
    'terminals.home.probeErrorHint': ['Version check failed; this does not mean the command is missing. You can try starting or check again.', '版本检测异常，不代表未安装；可尝试启动或重新检测。'],
    'terminals.home.missingHint': ['{agent} was not found in this environment. Choose another CLI, check the installation path, or enter a custom command.', '当前环境未找到 {agent}。可换用其他 CLI、检查安装路径，或输入自定义命令。'],
    'terminals.home.reprobe': ['Check again', '重新检测'],
    'terminals.home.useCustomPath': ['Use custom command', '使用自定义命令'],
    'terminals.home.presetStatus': ['Custom preset · not probed', '自定义预设 · 未检测'],
    'terminals.home.missingStartBlocked': ['{agent} is unavailable. Pick another CLI or use a custom command path.', '未找到 {agent}，无法启动。请换用其他 CLI 或输入自定义命令路径。'],
    'terminals.home.orchestrate': ['Orchestrate task', '编排任务'],
    'terminals.home.deleteRecent': ['Delete', '删除'],
    'sidebar.launchFolder': ['Launch folder', '启动目录'],
    'sidebar.launchFolderReady': ['Launch folder selected', '启动目录已选定'],
    'sidebar.workflowDraft': ['Current draft', '当前草稿'],
    'sidebar.newTask': ['New task', '新任务'],
    'sidebar.draftUntitled': ['New task', '新任务'],
    'sidebar.draftEditing': ['Editing', '编辑中'],
    'terminals.menu.orchestrate': ['Orchestrate task in this folder', '在此项目编排任务'],
    'dialog.appendTitle': ['Add session', '追加会话'],
    'dialog.autoNameHint': ['Leave empty to follow the selected CLI', '留空则跟随当前选项'],
    'memory.newSession': ['New session', '新建会话'],
    'workflow.composer.heading': ['What needs to be done?', '这次要完成什么？'],
    'workflow.composer.draftHint': ['Draft kept until the window closes', '草稿保留至窗口关闭'],
    'workflow.composer.goalLabel': ['Task objective', '任务目标'],
    'workflow.composer.goalPlaceholder': ['Describe the problem, scope, and acceptance criteria…', '写下要解决的问题、范围和验收条件…'],
    'workflow.composer.examples': ['Examples', '示例'],
    'workflow.composer.exampleFix': ['Fix a bug', '修复问题'],
    'workflow.composer.exampleFeature': ['Build a feature', '开发功能'],
    'workflow.composer.exampleTest': ['Add tests', '补充测试'],
    'workflow.composer.exampleFixText': ['Fix the duplicate billing submission issue while keeping the current API compatible. Add regression tests proving that clicking twice creates only one invoice.', '修复账单重复提交问题，保持现有接口兼容。补充回归测试，验证连续点击两次只生成一笔账单。'],
    'workflow.composer.exampleFeatureText': ['Add customer-name filtering to the billing list; clearing the filter restores the original pagination.', '给账单列表增加按客户名称筛选，清空筛选后恢复原分页。'],
    'workflow.composer.exampleTestText': ['Add regression tests for billing export covering empty results, special characters, and duplicate submissions.', '为账单导出补充回归测试，覆盖空结果、特殊字符和重复提交。'],
    'workflow.composer.exampleAppendTitle': ['Insert example', '插入示例'],
    'workflow.composer.exampleAppendBody': ['Existing text will be kept; the example will be appended at the end.', '现有内容会保留，示例将追加到末尾。'],
    'workflow.composer.exampleAppend': ['Append example', '追加示例'],
    'workflow.composer.charCount': ['{count} chars', '{count} 字'],
    'workflow.composer.projectTitle': ['Execution project', '执行项目'],
    'workflow.composer.changeProject': ['Change project', '更换项目'],
    'workflow.composer.collapseAction': ['Done', '收起'],
    'workflow.composer.projectPlaceholder': ['Paste an absolute folder path', '粘贴项目绝对路径'],
    'workflow.composer.recentProjects': ['Recent projects', '最近项目'],
    'workflow.composer.noRecentProjects': ['No recent projects', '暂无最近项目'],
    'workflow.composer.projectNotGit': ['Not a Git folder', '非 Git 目录'],
    'workflow.composer.projectNoHead': ['No commits yet', '尚无提交'],
    'workflow.composer.projectMissing': ['Folder not found', '目录不存在'],
    'workflow.composer.projectProbeError': ['Git check failed', 'Git 检查失败'],
    'workflow.composer.projectCanIsolate': ['Worktree available', '可隔离'],
    'workflow.composer.projectChecking': ['Inspecting folder…', '正在检查目录…'],
    'workflow.composer.projectDetails': ['Details', '详情'],
    'workflow.composer.projectHideDetails': ['Hide details', '收起详情'],
    'workflow.composer.projectRoot': ['Git root: {root}', 'Git 根目录：{root}'],
    'workflow.composer.projectSubdir': ['Subfolder: {sub}', '执行子目录：{sub}'],
    'workflow.composer.projectBranch': ['Branch: {ref}', '分支：{ref}'],
    'workflow.composer.projectHead': ['HEAD: {head}', '提交：{head}'],
    'workflow.composer.projectDirty': ['{count} local change(s)', '本地改动：{count} 个文件'],
    'workflow.composer.projectClean': ['No local changes', '无本地改动'],
    'workflow.composer.projectNeedGit': ['Choose a Git project to start', '选择一个 Git 项目开始'],
    'workflow.composer.projectNeedGitHint': ['This folder cannot create an isolated worktree. Pick another project, or explicitly choose direct write in Run options.', '当前目录无法创建独立工作树。请更换项目，或在运行方式中明确选择直接写入原目录。'],
    'workflow.composer.projectChoose': ['Choose project', '选择项目'],
    'workflow.composer.copyPath': ['Copy path', '复制路径'],
    'workflow.composer.teamTitle': ['Who does what?', '谁来完成？'],
    'workflow.composer.modeFull': ['Implement & review', '开发并评审'],
    'workflow.composer.modeImplement': ['Implement only', '仅实现'],
    'workflow.composer.modeCustom': ['Custom', '自定义'],
    'workflow.composer.undo': ['Undo', '撤销'],
    'workflow.composer.rolePlan': ['Plan', '规划'],
    'workflow.composer.roleImplement': ['Implement', '实现'],
    'workflow.composer.roleReview': ['Review', '评审'],
    'workflow.composer.roleTest': ['Test', '测试'],
    'workflow.composer.roleSkipped': ['Skipped', '已跳过'],
    'workflow.composer.testPlaceholder': ['Optional, enter a command', '可选，输入命令'],
    'workflow.composer.testExpand': ['Expand editor', '展开编辑'],
    'workflow.composer.testCollapse': ['Collapse editor', '收起编辑'],
    'workflow.composer.noTestConfigured': ['No test configured', '未配置测试'],
    'workflow.composer.loopRounds': ['When review requests changes, {agent} fixes and review runs again, up to {rounds} round(s).', '评审未通过时，由 {agent} 修复后再评审，最多 {rounds} 轮。'],
    'workflow.composer.loopZero': ['When review does not pass, there is no automatic fix; you review manually.', '评审未通过时不自动修复，由你人工复核。'],
    'workflow.composer.loopSkipped': ['Review and automatic fixes are skipped. Tests can still be configured.', '已跳过评审与自动修复。测试命令仍可单独设置。'],
    'workflow.composer.roundsAria': ['Maximum fix rounds', '最大修复轮数'],
    'workflow.composer.templateConfirmDiff': ['Switching to "{name}" will replace:', '切换到「{name}」将替换：'],
    'workflow.composer.templateConfirmKeep': ['Objective, project and test command are kept.', '目标、项目和测试命令会保留。'],
    'workflow.composer.templateConfirmApply': ['Confirm switch', '确认更换'],
    'workflow.composer.templateConfirmCancel': ['Cancel', '取消'],
    'workflow.composer.templatePending': ['Confirm or cancel the role change before reviewing the plan.', '请先确认或取消分工更换，再核对执行计划。'],
    'workflow.composer.diffRole': ['{role}: {from} → {to}', '{role}：{from} → {to}'],
    'workflow.composer.diffRounds': ['Max fix rounds: {from} → {to}', '修复上限：{from} → {to}'],
    'workflow.composer.roleUnavailableAt': ['{role}: {agent} is unavailable', '{role}：{agent} 不可用'],
    'workflow.composer.replaceWith': ['Use {agent} for {role}', '将{role}改为 {agent}'],
    'workflow.composer.reuseUnavailableHint': ['This reused configuration contains an unavailable tool. Choose an explicit replacement or fix the installation.', '复用的配置中有不可用工具，请明确选择替代项或修复安装。'],
    'workflow.composer.singleAgentNote': ['Only {agent} is available; the same tool will handle these stages.', '当前只有 {agent} 可用，将由同一工具分阶段执行。'],
    'workflow.composer.noAgents': ['No supported CLI is available. Install one or check PATH, then retry.', '没有可用 CLI。请安装或检查本机 PATH 后重新检测。'],
    'workflow.composer.probing': ['Checking available tools…', '正在探测可用工具…'],
    'workflow.composer.probeFailed': ['Could not check tools: {error}', '工具探测失败：{error}'],
    'workflow.composer.isolationWorktree': ['Isolated worktree', '独立工作树'],
    'workflow.composer.isolationDirect': ['Write directly to original folder', '直接写入原目录'],
    'workflow.composer.isolationOpen': ['Where to run?', '在哪里执行？'],
    'workflow.composer.isolationWorktreeDesc': ['Creates a worktree from the current commit; you decide whether to apply when done.', '从当前提交创建，完成后再决定是否应用。'],
    'workflow.composer.isolationDirectDesc': ['May affect uncommitted changes; requires confirmation again before starting.', '可能影响未提交内容，启动前需再次确认。'],
    'workflow.composer.isolationWorktreeHint': ['Local uncommitted changes are not included; you confirm before applying.', '不包含本地未提交改动，应用前由你确认。'],
    'workflow.composer.isolationDirectHint': ['Runs directly in the project folder and modifies project files.', '运行时将直接修改项目文件。'],
    'workflow.composer.footerObjective': ['Write the task objective first.', '先写下任务目标。'],
    'workflow.composer.footerProjectMissing': ['Choose a valid project folder.', '请选择有效的项目目录。'],
    'workflow.composer.footerProjectGit': ['Choose a Git project with a commit.', '请选择有提交记录的 Git 项目。'],
    'workflow.composer.footerProjectChecking': ['Inspecting the project folder…', '正在检查项目目录…'],
    'workflow.composer.footerRoles': ['Fix the unavailable roles first.', '请先调整不可用的角色。'],
    'workflow.composer.footerImplementer': ['Choose an implementer.', '请选择实现者。'],
    'workflow.composer.footerProbing': ['Checking available tools…', '正在探测可用工具…'],
    'workflow.composer.footerProbeFailed': ['Tool check failed. Check again before reviewing.', '工具探测失败，请重新检测后再核对。'],
    'workflow.composer.footerPreviewing': ['Inspecting the workspace…', '正在检查工作区…'],
    'workflow.composer.footerReadyWorktree': ['Runs in an isolated worktree · {review} · {test} · Not started', '在独立工作树运行 · {review} · {test} · 尚未执行'],
    'workflow.composer.footerReadyDirect': ['Writes to the original folder · {review} · {test} · Not started', '直接修改原目录 · {review} · {test} · 尚未执行'],
    'workflow.composer.reviewIncluded': ['Review included', '包含评审'],
    'workflow.composer.reviewSkipped': ['Review skipped', '跳过评审'],
    'workflow.composer.testIncluded': ['Tests configured', '运行测试'],
    'workflow.composer.testEmpty': ['No test configured', '未配置测试'],
    'workflow.composer.reviewButton': ['Review execution plan', '核对执行计划'],
    'workflow.composer.reviewingButton': ['Checking…', '正在核对…'],
    'workflow.composer.confirmTitle': ['Confirm this task', '确认这次任务'],
    'workflow.composer.confirmCwd': ['Working folder', '工作目录'],
    'workflow.composer.confirmExecution': ['Execution mode', '执行方式'],
    'workflow.composer.confirmExecutionWorktree': ['Isolated worktree · {ref} @ {head}', '独立工作树 · {ref} @ {head}'],
    'workflow.composer.confirmExecutionDirect': ['Write directly to original folder', '直接写入原目录'],
    'workflow.composer.confirmRoles': ['Agent roles', '智能体分工'],
    'workflow.composer.confirmRoleChain': ['{planner} → {implementer} → {reviewer}', '{planner} → {implementer} → {reviewer}'],
    'workflow.composer.confirmRounds': ['Max fix rounds', '最多修复'],
    'workflow.composer.confirmRoundsValue': ['{count} round(s)', '{count} 轮'],
    'workflow.composer.confirmTest': ['Tests', '测试'],
    'workflow.composer.confirmTestNone': ['No tests will run', '不运行测试'],
    'workflow.composer.confirmWarningNoTest': ['No test configured.', '未配置测试。'],
    'workflow.composer.confirmWarningNoReview': ['Review is disabled.', '未启用评审。'],
    'workflow.composer.confirmWarningManualApply': ['Later apply requires manual confirmation.', '后续应用需要人工核对。'],
    'workflow.composer.confirmAgentNoteWorktree': ['Agents can execute commands. Worktree isolation does not include local uncommitted changes and does not restrict system access.', '智能体可执行命令。工作树不包含本地未提交改动，也不限制系统访问。'],
    'workflow.composer.confirmAgentNoteDirect': ['Agents can execute commands. This directly writes to the folder and has no later patch-apply step.', '智能体可执行命令。这是直接写入，运行后不会再有应用补丁步骤。'],
    'workflow.composer.confirmBack': ['Back to edit', '返回编辑'],
    'workflow.composer.confirmStartWorktree': ['Start in isolated worktree', '在独立工作树启动'],
    'workflow.composer.confirmStartDirect': ['Run directly in this folder', '直接在此目录运行'],
    'workflow.composer.confirmDirectCheck': ['I confirm this task may directly modify this folder', '我确认允许本次任务直接修改该目录'],
    'workflow.composer.confirmStale': ['The review expired because the task or tools changed. Go back and review again.', '任务或可用工具已变化，核对已过期。请返回编辑后重新核对。'],
    'workflow.composer.replaceDraftTitle': ['Replace the current draft?', '替换当前草稿？'],
    'workflow.composer.replaceDraftBody': ['The current draft has edits. Replacing it will discard those edits; you can keep editing the current draft instead.', '当前草稿已有修改，替换会丢弃这些修改；也可以保留并继续编辑旧草稿。'],
    'workflow.composer.replaceDraftContinue': ['Keep editing', '继续编辑'],
    'workflow.composer.replaceDraftConfirm': ['Replace draft', '替换草稿'],
    'workflow.composer.draftSourceTerminal': ['From terminal session folder · Workflow runs are saved after start.', '来自终端会话目录 · 开始执行后会保存工作流记录'],
    'workflow.composer.draftSourceTerminalEmpty': ['From terminal launch folder · Workflow runs are saved after start.', '来自终端启动目录 · 开始执行后会保存工作流记录'],
    'workflow.composer.draftSourceReuse': ['Reused from run {id} ({mode}). Isolation is restored; nothing starts automatically.', '复用运行 {id} 的配置（{mode}）。已恢复工作树隔离，不会自动启动。'],
    'workflow.composer.reuseMissingRoleTitle': ['Reused roles need attention', '复用配置中有不可用角色'],
    'workflow.composer.gotoIssue': ['Go to issue', '定位问题'],
    'workflow.composer.rolePlaceholder': ['Choose a tool', '选择工具'],
    'workflow.composer.loopRoundsPrefix': [
      'When review requests changes, {agent} fixes and review runs again, up to',
      '评审未通过时，由 {agent} 修复后再评审，最多'
    ],
    'workflow.composer.loopRoundsSuffix': ['round(s).', '轮。']
  });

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