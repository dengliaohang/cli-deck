(() => {
  const api = window.cliDeck;
  const i18n = window.i18n;
  const tr = (key, vars) => i18n.t(key, vars);

  const AGENT_LABELS = {
    claude: 'Claude Code',
    codex: 'Codex',
    kimi: 'Kimi Code',
    opencode: 'OpenCode'
  };
  const AGENT_SHORT = {
    claude: 'Claude',
    codex: 'Codex',
    kimi: 'Kimi',
    opencode: 'OpenCode'
  };
  const STATUS_KEYS = {
    running: 'workflow.status.running',
    completed: 'workflow.status.completed',
    needs_review: 'workflow.status.needs_review',
    failed: 'workflow.status.failed',
    cancelled: 'workflow.status.cancelled',
    pending: 'workflow.status.pending',
    skipped: 'workflow.status.skipped'
  };
  const KIND_KEYS = {
    plan: 'workflow.kind.plan',
    implement: 'workflow.kind.implement',
    review: 'workflow.kind.review',
    fix: 'workflow.kind.fix',
    test: 'workflow.kind.test',
    shell: 'workflow.kind.shell',
    workspace: 'workflow.kind.workspace',
    diff: 'workflow.kind.diff',
    apply: 'workflow.kind.apply'
  };
  const TOOL_STATUS_KEYS = {
    pending: 'workflow.events.toolPending',
    in_progress: 'workflow.events.toolRunning',
    running: 'workflow.events.toolRunning',
    completed: 'workflow.events.toolDone',
    failed: 'workflow.events.toolFailed'
  };
  const PLAN_STATUS_KEYS = {
    pending: 'workflow.events.planStatusPending',
    in_progress: 'workflow.events.planStatusInProgress',
    completed: 'workflow.events.planStatusCompleted'
  };
  const TAB_NAMES = ['events', 'output', 'diff', 'test'];
  const MAX_FEED_EVENTS = 800;
  const MAX_DIFF_LINES = 6000;

  const wf = {
    initialized: false,
    agents: [],
    agentsError: '',
    probing: true,
    starting: false,
    runs: new Map(),
    selectedRunId: null,
    selectedStageId: null,
    activeTab: 'events',
    events: new Map(),
    diff: new Map(),
    diffPending: new Set(),
    renderScheduled: false,
    eventTimer: null,
    lastFeedRunId: null,
    cwdDirty: false,
    formError: null,
    refs: {}
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = text;
    }
    return node;
  }

  function svgIcon(name, className = 'icon') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#i-${name}`);
    svg.append(use);
    return svg;
  }

  function rawError(error) {
    return i18n.stripErrorPrefixes(error);
  }

  function cleanError(error) {
    return i18n.translateError(error);
  }

  function setStatus(message) {
    if (typeof window.setStatus === 'function') {
      window.setStatus(message);
    }
  }

  function formatClock(timestamp) {
    if (!timestamp) {
      return '';
    }
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return date.toLocaleTimeString(i18n.locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function formatShortTime(timestamp) {
    if (!timestamp) {
      return '';
    }
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return date.toLocaleString(i18n.locale(), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatDuration(start, end) {
    if (!start) {
      return '';
    }
    const finish = end || Date.now();
    const ms = Math.max(0, finish - start);
    if (ms < 1000) {
      return `${ms}ms`;
    }
    if (ms < 60000) {
      return tr('duration.seconds', { value: (ms / 1000).toFixed(1) });
    }
    const minutes = Math.floor(ms / 60000);
    const seconds = Math.round((ms % 60000) / 1000);
    return tr('duration.minutesSeconds', { minutes, seconds });
  }

  function agentLabel(id) {
    return AGENT_LABELS[id] || id || tr('common.unknown');
  }

  function agentShort(id) {
    return AGENT_SHORT[id] || id || tr('common.unknown');
  }

  function kindLabel(kind) {
    if (!kind) {
      return tr('workflow.kind.stage');
    }
    const key = KIND_KEYS[kind];
    return key ? tr(key) : kind;
  }

  function statusLabel(status) {
    const key = STATUS_KEYS[status];
    return key ? tr(key) : status || tr('workflow.status.unknown');
  }

  function toolStatusLabel(status) {
    const key = TOOL_STATUS_KEYS[status];
    return key ? tr(key) : status || tr('workflow.events.toolPending');
  }

  function verdictLabel(verdict) {
    const value = String(verdict || 'missing').toLowerCase();
    if (value === 'pass') {
      return tr('workflow.verdict.pass');
    }
    if (value === 'fail') {
      return tr('workflow.verdict.fail');
    }
    return tr('workflow.verdict.missing');
  }

  function stageLabel(stage) {
    if (!stage) {
      return '';
    }
    const base = kindLabel(stage.kind);
    if (stage.kind === 'review') {
      return `${base} ${stage.attempt || 1}`;
    }
    if (stage.kind === 'fix') {
      return `${base} ${stage.round || 1}`;
    }
    return base;
  }

  function roleChain(run) {
    const roles = (run && run.roles) || {};
    const parts = [];
    if (roles.planner && roles.planner !== 'none') {
      parts.push(tr('workflow.roleChainItem', { role: tr('workflow.roleChainPlan'), agent: agentShort(roles.planner) }));
    }
    if (roles.implementer) {
      parts.push(tr('workflow.roleChainItem', { role: tr('workflow.roleChainImplement'), agent: agentShort(roles.implementer) }));
    }
    if (roles.reviewer && roles.reviewer !== 'none') {
      parts.push(tr('workflow.roleChainItem', { role: tr('workflow.roleChainReview'), agent: agentShort(roles.reviewer) }));
    }
    return parts.join(' → ');
  }

  function statusBadge(status) {
    const value = status || 'unknown';
    return el('span', `workflow-status-badge status-${value}`, statusLabel(value));
  }

  function shortVersion(value) {
    const text = String(value || '').trim();
    if (!text) {
      return '';
    }
    const match = text.match(/\d+\.\d+(?:\.\d+)?/);
    return match ? match[0] : text.slice(0, 18);
  }

  function cacheRefs() {
    const refs = wf.refs;
    refs.agents = document.querySelector('#workflow-agents');
    refs.form = document.querySelector('#workflow-form');
    refs.objective = document.querySelector('#wf-objective');
    refs.cwd = document.querySelector('#wf-cwd');
    refs.browse = document.querySelector('#wf-browse');
    refs.planner = document.querySelector('#wf-planner');
    refs.implementer = document.querySelector('#wf-implementer');
    refs.reviewer = document.querySelector('#wf-reviewer');
    refs.testCommand = document.querySelector('#wf-test-command');
    refs.worktree = document.querySelector('#wf-worktree');
    refs.worktreeHint = document.querySelector('#wf-worktree-hint');
    refs.maxFixRounds = document.querySelector('#wf-max-fix-rounds');
    refs.formError = document.querySelector('#wf-form-error');
    refs.start = document.querySelector('#wf-start');
    refs.startLabel = document.querySelector('#wf-start-label');
    refs.dialog = document.querySelector('#workflow-dialog');
    refs.openNew = document.querySelector('#wf-new-button');
    refs.emptyNew = document.querySelector('#wf-empty-new');
    refs.dialogClose = document.querySelector('#wf-dialog-close');
    refs.dialogCancel = document.querySelector('#wf-dialog-cancel');
    refs.runList = document.querySelector('#wf-run-list');
    refs.runCount = document.querySelector('#wf-run-count');
    refs.badge = document.querySelector('#workflow-tab-badge');
    refs.detailEmpty = document.querySelector('#wf-detail-empty');
    refs.detailBody = document.querySelector('#wf-detail-body');
    refs.detailStatus = document.querySelector('#wf-detail-status');
    refs.detailId = document.querySelector('#wf-detail-id');
    refs.detailObjective = document.querySelector('#wf-detail-objective');
    refs.detailMeta = document.querySelector('#wf-detail-meta');
    refs.detailError = document.querySelector('#wf-detail-error');
    refs.cancel = document.querySelector('#wf-cancel');
    refs.openWorkspace = document.querySelector('#wf-open-workspace');
    refs.openRepo = document.querySelector('#wf-open-repo');
    refs.apply = document.querySelector('#wf-apply');
    refs.applyLabel = document.querySelector('#wf-apply-label');
    refs.stages = document.querySelector('#wf-stages');
    refs.events = document.querySelector('#wf-events');
    refs.output = document.querySelector('#wf-output');
    refs.diff = document.querySelector('#wf-diff');
    refs.testOutput = document.querySelector('#wf-test-output');
    refs.tabButtons = Array.from(document.querySelectorAll('.workflow-tab'));
    refs.tabPanels = Array.from(document.querySelectorAll('.workflow-tab-panel'));
  }

  function fillSelect(select, options) {
    if (!select) {
      return;
    }
    select.replaceChildren();
    for (const option of options) {
      const node = document.createElement('option');
      node.value = option.value;
      node.textContent = option.label;
      select.append(node);
    }
  }

  function hasOption(select, value) {
    if (!select || value === undefined || value === null) {
      return false;
    }
    return Array.from(select.options).some((option) => option.value === value);
  }

  function populateRoleSelects() {
    const refs = wf.refs;
    const fallback = ['claude', 'codex', 'kimi', 'opencode'].map((id) => ({
      id,
      label: agentLabel(id),
      available: true
    }));
    const list = wf.agents.length ? wf.agents : fallback;
    const optionFor = (agent) => ({
      value: agent.id,
      label: agentLabel(agent.id)
    });

    const previousPlanner = refs.planner.value;
    const previousImplementer = refs.implementer.value;
    const previousReviewer = refs.reviewer.value;

    fillSelect(refs.planner, [{ value: 'none', label: tr('workflow.form.roleNone') }].concat(list.map(optionFor)));
    fillSelect(refs.implementer, list.map(optionFor));
    fillSelect(refs.reviewer, [{ value: 'none', label: tr('workflow.form.roleNone') }].concat(list.map(optionFor)));

    refs.planner.value = hasOption(refs.planner, previousPlanner) ? previousPlanner : 'none';
    const defaultImplementer =
      (list.find((agent) => agent.id === 'claude' && agent.available) || {}).id ||
      (list.find((agent) => agent.available) || {}).id ||
      (list[0] || {}).id ||
      '';
    refs.implementer.value = hasOption(refs.implementer, previousImplementer)
      ? previousImplementer
      : defaultImplementer;
    const codexAvailable = list.some((agent) => agent.id === 'codex' && agent.available);
    const defaultReviewer = codexAvailable && refs.implementer.value !== 'codex' ? 'codex' : 'none';
    refs.reviewer.value = hasOption(refs.reviewer, previousReviewer) ? previousReviewer : defaultReviewer;
  }

  function updateWorktreeHint() {
    if (!wf.refs.worktree || !wf.refs.worktreeHint) {
      return;
    }
    wf.refs.worktreeHint.textContent = wf.refs.worktree.checked
      ? tr('workflow.form.worktreeHint')
      : tr('workflow.form.directHint');
  }

  function renderAgents() {
    const host = wf.refs.agents;
    if (!host) {
      return;
    }
    host.replaceChildren();
    if (wf.agentsError) {
      host.append(
        el(
          'span',
          'agent-pill agent-pill-error',
          tr('workflow.agents.probeFailed', { error: cleanError(wf.agentsError) })
        )
      );
      return;
    }
    if (wf.probing || !wf.agents.length) {
      host.append(el('span', 'agent-pill is-loading', tr('workflow.agents.probing')));
      return;
    }
    for (const agent of wf.agents) {
      const pill = el('span', `agent-pill agent-${agent.id}${agent.available ? ' available' : ' missing'}`);
      pill.append(el('span', 'agent-dot'));
      pill.append(el('span', 'agent-name', agentLabel(agent.id)));
      pill.append(el('span', 'agent-version', agent.available ? shortVersion(agent.version) : tr('workflow.agents.notFound')));
      pill.title = [
        `${agentLabel(agent.id)} (${agent.id})`,
        tr('workflow.agents.tipProtocol', { protocol: agent.protocol || tr('common.unknown') }),
        agent.available
          ? tr('workflow.agents.tipCommand', { path: agent.path || agent.command || '' })
          : agent.error
            ? cleanError(agent.error)
            : tr('workflow.agents.tipNotInstalled'),
        agent.available && agent.version ? tr('workflow.agents.tipVersion', { version: agent.version }) : '',
        agent.available ? tr('workflow.agents.tipAvailable') : ''
      ]
        .filter(Boolean)
        .join('\n');
      host.append(pill);
    }
  }

  function sortedRuns() {
    return Array.from(wf.runs.values()).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  }

  function currentRun() {
    return wf.selectedRunId ? wf.runs.get(wf.selectedRunId) || null : null;
  }

  function mergeRun(run) {
    if (!run || !run.id) {
      return;
    }
    const previous = wf.runs.get(run.id);
    if (previous && run.id === wf.selectedRunId && run.status === 'running') {
      const previousIds = new Set((previous.stages || []).map((stage) => stage.id));
      const nextStage = (run.stages || []).find(
        (stage) => stage.status === 'running' && !previousIds.has(stage.id)
      );
      if (nextStage) {
        wf.selectedStageId = nextStage.id;
      }
    }
    wf.runs.set(run.id, run);
  }

  function pickStage(run) {
    const stages = (run && run.stages) || [];
    if (!stages.length) {
      return null;
    }
    return (
      stages.find((stage) => stage.status === 'running') ||
      stages.find((stage) => stage.status === 'failed') ||
      stages[stages.length - 1]
    );
  }

  function selectedStageFor(run) {
    const stages = (run && run.stages) || [];
    if (!stages.length) {
      return null;
    }
    return (
      stages.find((stage) => stage.id === wf.selectedStageId) ||
      stages.find((stage) => stage.status === 'running') ||
      stages[stages.length - 1]
    );
  }

  function selectRun(id, options = {}) {
    if (!wf.runs.has(id)) {
      return;
    }
    wf.selectedRunId = id;
    const run = wf.runs.get(id);
    const stage = pickStage(run);
    wf.selectedStageId = stage ? stage.id : null;
    if (!options.silent) {
      renderRunList();
    }
    renderDetail();
  }

  function scheduleRender() {
    if (wf.renderScheduled) {
      return;
    }
    wf.renderScheduled = true;
    window.requestAnimationFrame(() => {
      wf.renderScheduled = false;
      renderAll();
    });
  }

  function renderAll() {
    renderRunList();
    renderDetail();
  }

  function renderRunList() {
    const refs = wf.refs;
    if (!refs.runList) {
      return;
    }
    const runs = sortedRuns();
    if (refs.runCount) {
      refs.runCount.textContent = String(runs.length);
    }
    const running = runs.filter((run) => run.status === 'running').length;
    if (refs.badge) {
      refs.badge.hidden = running === 0;
      refs.badge.textContent = running ? String(running) : '';
    }
    refs.runList.replaceChildren();
    if (!runs.length) {
      const empty = el('div', 'run-empty');
      empty.append(el('p', 'workflow-run-empty', tr('workflow.runs.empty')));
      empty.append(el('p', 'workflow-run-empty-hint', tr('workflow.runs.emptyHint')));
      refs.runList.append(empty);
      return;
    }
    for (const run of runs) {
      const item = el('button', `workflow-run-item${run.id === wf.selectedRunId ? ' active' : ''}`);
      item.type = 'button';
      item.addEventListener('click', () => selectRun(run.id));

      const top = el('div', 'workflow-run-item-top');
      top.append(el('span', 'workflow-run-item-objective', run.objective || tr('workflow.run.noObjective')));
      top.append(statusBadge(run.status));
      item.append(top);

      const meta = el('div', 'workflow-run-item-meta');
      const mode = el(
        'span',
        'workflow-run-item-mode',
        run.isolation === 'worktree' ? tr('workflow.run.modeWorktree') : tr('workflow.run.modeDirect')
      );
      if (run.isolation === 'worktree' && run.branch) {
        mode.title = run.branch;
      }
      meta.append(mode);
      const chain = roleChain(run);
      if (chain) {
        meta.append(el('span', 'workflow-run-item-roles', chain));
      }
      if (run.startedAt) {
        meta.append(el('span', 'workflow-run-item-time', formatShortTime(run.startedAt)));
      }
      item.append(meta);
      refs.runList.append(item);
    }
  }

  function renderDetail() {
    const refs = wf.refs;
    const run = currentRun();
    if (!run) {
      if (refs.detailEmpty) {
        refs.detailEmpty.hidden = false;
      }
      if (refs.detailBody) {
        refs.detailBody.hidden = true;
      }
      return;
    }
    if (refs.detailEmpty) {
      refs.detailEmpty.hidden = true;
    }
    if (refs.detailBody) {
      refs.detailBody.hidden = false;
    }
    renderDetailHeader(run);
    renderStages(run);
    syncTabs();
    renderActivePanel(run);
  }

  function renderDetailHeader(run) {
    const refs = wf.refs;
    refs.detailStatus.textContent = statusLabel(run.status);
    refs.detailStatus.className = `workflow-status-badge status-${run.status || 'unknown'}`;
    refs.detailId.textContent = run.id;
    refs.detailObjective.textContent = run.objective || tr('workflow.detail.noObjective');

    const meta = refs.detailMeta;
    meta.replaceChildren();
    const workspace = run.workspaceDir || run.cwd || '';
    const pathChip = el('span', 'workflow-chip workflow-chip-path', workspace);
    pathChip.title = tr('workflow.detail.workspaceTip', { path: workspace });
    meta.append(pathChip);

    let isolationText = tr('workflow.detail.isolationDirect');
    if (run.isolation === 'worktree') {
      isolationText = run.branch
        ? tr('workflow.detail.isolationWorktree', { branch: run.branch })
        : tr('workflow.detail.isolationWorktreeNoBranch');
    } else if (run.repoRoot) {
      isolationText = tr('workflow.detail.isolationDirectRepo');
    }
    meta.append(el('span', 'workflow-chip', isolationText));

    const chain = roleChain(run);
    if (chain) {
      meta.append(el('span', 'workflow-chip', chain));
    }
    meta.append(el('span', 'workflow-chip', tr('workflow.detail.fixRounds', { count: run.maxFixRounds ?? 0 })));
    if (run.testCommand) {
      const testChip = el('span', 'workflow-chip workflow-chip-mono', tr('workflow.detail.testChip', { command: run.testCommand }));
      testChip.title = run.testCommand;
      meta.append(testChip);
    }
    if (run.startedAt) {
      const time = formatShortTime(run.startedAt);
      const text = run.endedAt
        ? tr('workflow.detail.startedDuration', { time, duration: formatDuration(run.startedAt, run.endedAt) })
        : tr('workflow.detail.started', { time });
      meta.append(el('span', 'workflow-chip', text));
    }
    if (run.diffStat) {
      const statChip = el('span', 'workflow-chip workflow-chip-diff', run.diffStat);
      statChip.title = run.diffStat;
      meta.append(statChip);
    }

    refs.detailError.hidden = !run.error;
    refs.detailError.textContent = run.error ? cleanError(run.error) : '';
    refs.detailError.className = `workflow-error-banner${run.status === 'needs_review' ? ' needs-review' : ''}`;

    refs.cancel.hidden = run.status !== 'running';
    refs.openWorkspace.disabled = !workspace;
    refs.openWorkspace.title = workspace ? tr('workflow.detail.openTip', { path: workspace }) : '';
    refs.openRepo.hidden = !(run.repoRoot && run.isolation === 'worktree');
    refs.openRepo.title = run.repoRoot ? tr('workflow.detail.openTip', { path: run.repoRoot }) : '';

    const canApply =
      run.isolation === 'worktree' &&
      Boolean(run.repoRoot) &&
      run.status !== 'running' &&
      Boolean(run.hasDiff) &&
      !run.appliedAt;
    refs.apply.disabled = !canApply;
    refs.apply.classList.toggle('is-applied', Boolean(run.appliedAt));
    if (refs.applyLabel) {
      refs.applyLabel.textContent = run.appliedAt ? tr('workflow.detail.applied') : tr('workflow.detail.apply');
    }
    if (run.appliedAt) {
      refs.apply.title = tr('workflow.detail.appliedAt', {
        time: new Date(run.appliedAt).toLocaleString(i18n.locale())
      });
    } else {
      refs.apply.title = canApply
        ? tr('workflow.detail.applyTip', { path: run.repoRoot })
        : run.status === 'running'
          ? tr('workflow.detail.applyDisabledRunning')
          : run.isolation !== 'worktree'
            ? tr('workflow.detail.applyDisabledDirect')
            : run.appliedAt
              ? tr('workflow.detail.applyDisabledApplied')
              : !run.hasDiff
                ? tr('workflow.detail.applyDisabledNoDiff')
                : '';
    }
  }

  function renderStages(run) {
    const host = wf.refs.stages;
    if (!host) {
      return;
    }
    host.replaceChildren();
    const stages = run.stages || [];
    if (!stages.length) {
      host.append(
        el(
          'p',
          'workflow-placeholder',
          run.status === 'running' ? tr('workflow.stage.preparing') : tr('workflow.stage.noneRecorded')
        )
      );
      return;
    }
    const selected = selectedStageFor(run);
    const selectedId = selected ? selected.id : null;
    for (const stage of stages) {
      const card = el('button', `workflow-stage status-${stage.status}${stage.id === selectedId ? ' active' : ''}`);
      card.type = 'button';
      card.title = tr('workflow.stage.openTip');
      card.addEventListener('click', () => {
        wf.selectedStageId = stage.id;
        renderStages(run);
        setActiveTab('output');
      });

      const head = el('div', 'workflow-stage-head');
      head.append(el('span', 'workflow-stage-dot'));
      head.append(el('span', 'workflow-stage-title', stageLabel(stage)));
      head.append(
        el(
          'span',
          `workflow-agent-tag agent-${stage.agent || 'shell'}`,
          stage.agent === 'shell' ? 'shell' : agentShort(stage.agent)
        )
      );
      head.append(statusBadge(stage.status));
      card.append(head);

      const sub = el('div', 'workflow-stage-sub');
      if (stage.verdict) {
        const verdict = String(stage.verdict).toLowerCase();
        const verdictNode = el('span', `workflow-verdict verdict-${verdict}`, verdictLabel(verdict));
        verdictNode.title = tr('workflow.verdict.tip', { verdict: String(stage.verdict).toUpperCase() });
        sub.append(verdictNode);
      }
      const duration = formatDuration(stage.startedAt, stage.endedAt);
      if (duration) {
        sub.append(el('span', 'workflow-stage-duration', duration));
      }
      if (stage.artifact) {
        sub.append(el('span', 'workflow-stage-artifact', stage.artifact));
      }
      if (sub.childNodes.length) {
        card.append(sub);
      }

      const summary = stage.error
        ? cleanError(stage.error)
        : stage.summary || (stage.kind === 'test' ? stage.prompt : '') || '';
      if (summary) {
        card.append(el('p', `workflow-stage-summary${stage.error ? ' is-error' : ''}`, summary));
      }
      host.append(card);
    }
  }

  function syncTabs() {
    for (const button of wf.refs.tabButtons) {
      const active = button.dataset.wtab === wf.activeTab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    }
    for (const panel of wf.refs.tabPanels) {
      panel.classList.toggle('active', panel.dataset.wtab === wf.activeTab);
    }
  }

  function setActiveTab(tab) {
    if (!TAB_NAMES.includes(tab)) {
      return;
    }
    wf.activeTab = tab;
    syncTabs();
    const run = currentRun();
    if (run) {
      renderActivePanel(run);
    }
  }

  function renderActivePanel(run) {
    if (wf.activeTab === 'events') {
      renderEvents(run);
    } else if (wf.activeTab === 'output') {
      renderOutputPanel(run);
    } else if (wf.activeTab === 'diff') {
      renderDiffPanel(run);
    } else if (wf.activeTab === 'test') {
      renderTestPanel(run);
    }
  }

  function pushEvent(payload) {
    const runId = payload.runId;
    if (!runId) {
      return;
    }
    let list = wf.events.get(runId);
    if (!list) {
      list = [];
      wf.events.set(runId, list);
    }
    list.push({ ...payload, receivedAt: payload.receivedAt || Date.now() });
    if (list.length > MAX_FEED_EVENTS) {
      list.splice(0, list.length - MAX_FEED_EVENTS);
    }
    const event = payload.event || {};
    if (event.type === 'diff_updated') {
      wf.diff.delete(runId);
    }
    if (runId === wf.selectedRunId) {
      scheduleEventRender();
    }
  }

  function scheduleEventRender() {
    if (wf.eventTimer) {
      return;
    }
    wf.eventTimer = window.setTimeout(() => {
      wf.eventTimer = null;
      const run = currentRun();
      if (run && wf.activeTab === 'events') {
        renderEvents(run);
      }
    }, 60);
  }

  function buildFeedEntries(events) {
    const entries = [];
    const tools = new Map();
    for (const payload of events) {
      const event = payload && payload.event ? payload.event : {};
      const base = {
        stageId: payload.stageId || null,
        stageKind: payload.stageKind || null,
        agent: payload.agent || null,
        time: payload.receivedAt || null
      };
      const type = event.type || '';

      if (type === 'message_delta') {
        const text = event.text || '';
        if (!text) {
          continue;
        }
        const last = entries[entries.length - 1];
        if (last && last.type === 'message' && last.stageId === base.stageId) {
          last.text += text;
        } else {
          entries.push({ ...base, type: 'message', text });
        }
      } else if (type === 'thought_delta') {
        const text = event.text || '';
        if (!text) {
          continue;
        }
        const last = entries[entries.length - 1];
        if (last && last.type === 'thought' && last.stageId === base.stageId) {
          last.text += text;
        } else {
          entries.push({ ...base, type: 'thought', text });
        }
      } else if (type === 'tool_call') {
        const entry = {
          ...base,
          type: 'tool',
          toolCallId: event.toolCallId || '',
          title: event.title || tr('workflow.events.toolCall'),
          toolKind: event.kind || '',
          status: event.status || 'pending',
          locations: Array.isArray(event.locations) ? event.locations : [],
          rawInputPreview: event.rawInputPreview || '',
          contentText: ''
        };
        if (entry.toolCallId) {
          tools.set(entry.toolCallId, entry);
        }
        entries.push(entry);
      } else if (type === 'tool_call_update') {
        const id = event.toolCallId || '';
        let entry = id ? tools.get(id) : null;
        if (!entry) {
          entry = {
            ...base,
            type: 'tool',
            toolCallId: id,
            title: event.title || tr('workflow.events.toolCall'),
            toolKind: event.kind || '',
            status: event.status || 'pending',
            locations: [],
            rawInputPreview: '',
            contentText: ''
          };
          if (id) {
            tools.set(id, entry);
          }
          entries.push(entry);
        }
        if (event.title) entry.title = event.title;
        if (event.kind) entry.toolKind = event.kind;
        if (event.status) entry.status = event.status;
        if (Array.isArray(event.locations) && event.locations.length) entry.locations = event.locations;
        if (event.rawInputPreview) entry.rawInputPreview = event.rawInputPreview;
        if (event.contentText) entry.contentText = event.contentText;
      } else if (type === 'permission') {
        entries.push({
          ...base,
          type: 'permission',
          decision: event.decision || 'allow',
          title: event.title || '',
          optionKind: event.optionKind || ''
        });
      } else if (type === 'plan') {
        entries.push({
          ...base,
          type: 'plan',
          planEntries: Array.isArray(event.entries) ? event.entries : []
        });
      } else if (type === 'error') {
        entries.push({ ...base, type: 'error', text: cleanError(event.message || '') || tr('workflow.events.unknownError') });
      } else if (type === 'stage_started') {
        const rawStage = event.stage || {};
        const stage = {
          kind: rawStage.kind || base.stageKind,
          attempt: rawStage.attempt,
          round: rawStage.round,
          id: rawStage.id || base.stageId,
          agent: rawStage.agent || base.agent
        };
        entries.push({
          ...base,
          type: 'stage',
          status: 'running',
          text: tr('workflow.events.stageStarted', { stage: stageLabel(stage) }),
          stageId: stage.id,
          stageKind: stage.kind || base.stageKind,
          agent: stage.agent || base.agent
        });
      } else if (type === 'stage_completed') {
        const rawStage = event.stage || {};
        const stage = {
          kind: rawStage.kind || base.stageKind,
          attempt: rawStage.attempt,
          round: rawStage.round,
          id: rawStage.id || base.stageId,
          agent: rawStage.agent || base.agent
        };
        entries.push({
          ...base,
          type: 'stage',
          status: 'completed',
          text: tr('workflow.events.stageCompleted', { stage: stageLabel(stage) }),
          stageId: stage.id,
          stageKind: stage.kind || base.stageKind,
          agent: stage.agent || base.agent
        });
      } else if (type === 'stage_failed') {
        const rawStage = event.stage || {};
        const stage = {
          kind: rawStage.kind || base.stageKind,
          attempt: rawStage.attempt,
          round: rawStage.round,
          id: rawStage.id || base.stageId,
          agent: rawStage.agent || base.agent
        };
        entries.push({
          ...base,
          type: 'stage',
          status: 'failed',
          text: tr('workflow.events.stageFailed', { stage: stageLabel(stage) }),
          stageId: stage.id,
          stageKind: stage.kind || base.stageKind,
          agent: stage.agent || base.agent
        });
      } else if (type === 'stage_cancelled') {
        const rawStage = event.stage || {};
        const stage = {
          kind: rawStage.kind || base.stageKind,
          attempt: rawStage.attempt,
          round: rawStage.round,
          id: rawStage.id || base.stageId,
          agent: rawStage.agent || base.agent
        };
        entries.push({
          ...base,
          type: 'stage',
          status: 'cancelled',
          text: tr('workflow.events.stageCancelled', { stage: stageLabel(stage) }),
          stageId: stage.id,
          stageKind: stage.kind || base.stageKind,
          agent: stage.agent || base.agent
        });
      } else if (type === 'workspace_ready') {
        const text =
          event.isolation === 'worktree'
            ? tr('workflow.events.workspaceReadyWorktree', {
                branch: event.branch || '—',
                dir: event.workspaceDir || ''
              })
            : tr('workflow.events.workspaceReadyDirect', { dir: event.workspaceDir || '' });
        entries.push({
          ...base,
          type: 'stage',
          status: 'completed',
          text,
          stageKind: 'workspace',
          agent: null,
          time: base.time
        });
      } else if (type === 'diff_updated') {
        const text = event.hasDiff
          ? event.stat
            ? tr('workflow.events.diffCapturedStat', { stat: event.stat })
            : tr('workflow.events.diffCaptured')
          : tr('workflow.events.noGitChanges');
        entries.push({
          ...base,
          type: 'stage',
          status: event.hasDiff ? 'completed' : 'skipped',
          text,
          stageKind: 'diff',
          agent: null
        });
      } else if (type === 'run_completed') {
        const status = event.status || 'completed';
        const label = statusLabel(status);
        const text = event.error
          ? tr('workflow.events.workflowStatusWithError', { status: label, error: cleanError(event.error) })
          : tr('workflow.events.workflowStatus', { status: label });
        entries.push({
          ...base,
          type: 'run',
          status,
          text,
          stageKind: null,
          agent: null
        });
      } else if (type === 'run_applied') {
        entries.push({
          ...base,
          type: 'stage',
          status: 'completed',
          text: tr('workflow.events.patchApplied'),
          stageKind: 'apply',
          agent: null
        });
      } else if (type === 'log') {
        entries.push({
          ...base,
          type: 'meta',
          text: event.message ? cleanError(event.message) : '',
          level: event.level || ''
        });
      } else if (type === 'turn_completed' && event.cancelled) {
        entries.push({ ...base, type: 'meta', text: tr('workflow.events.turnCancelled'), level: 'warn' });
      }
    }
    return entries;
  }

  function renderFeedEntry(entry) {
    const row = el('div', `wf-entry wf-entry-${entry.type}`);
    const head = el('div', 'wf-entry-head');
    if (entry.stageKind) {
      const special = ['workspace', 'diff', 'apply'].includes(entry.stageKind);
      head.append(
        el(
          'span',
          special ? 'wf-entry-tag' : `wf-entry-tag kind-${entry.stageKind}`,
          kindLabel(entry.stageKind)
        )
      );
    }
    if (entry.agent) {
      head.append(
        el('span', `workflow-agent-tag agent-${entry.agent}`, entry.agent === 'shell' ? 'shell' : agentShort(entry.agent))
      );
    }
    if (entry.time) {
      head.append(el('span', 'wf-entry-time', formatClock(entry.time)));
    }
    if (head.childNodes.length) {
      row.append(head);
    }

    switch (entry.type) {
      case 'message':
        row.append(el('div', 'wf-bubble', entry.text));
        break;
      case 'thought': {
        const box = el('div', 'wf-thought');
        box.append(el('span', 'wf-thought-label', tr('workflow.events.thinking')));
        box.append(el('div', 'wf-thought-text', entry.text));
        row.append(box);
        break;
      }
      case 'tool': {
        const card = el('div', 'wf-tool');
        const toolHead = el('div', 'wf-tool-head');
        if (entry.toolKind) {
          toolHead.append(el('span', 'wf-tool-kind', entry.toolKind));
        }
        toolHead.append(el('span', 'wf-tool-title', entry.title || tr('workflow.events.toolCall')));
        toolHead.append(
          el('span', `wf-tool-status status-${entry.status || 'pending'}`, toolStatusLabel(entry.status))
        );
        card.append(toolHead);
        if (entry.locations && entry.locations.length) {
          const locations = el('div', 'wf-tool-locations');
          for (const location of entry.locations) {
            locations.append(el('span', 'wf-location', String(location)));
          }
          card.append(locations);
        }
        if (entry.rawInputPreview && entry.rawInputPreview !== entry.title) {
          card.append(el('pre', 'wf-tool-input', entry.rawInputPreview));
        }
        if (entry.contentText) {
          card.append(el('pre', 'wf-tool-output', entry.contentText));
        }
        row.append(card);
        break;
      }
      case 'permission': {
        const title = entry.title || tr('workflow.events.toolCall');
        let text;
        if (entry.decision === 'deny') {
          text = tr('workflow.events.permissionDenied', { title });
        } else if (entry.optionKind) {
          text = tr('workflow.events.permissionAllowedOption', { option: entry.optionKind, title });
        } else {
          text = tr('workflow.events.permissionAllowed', { title });
        }
        row.append(el('div', 'wf-permission', text));
        break;
      }
      case 'plan': {
        const plan = el('div', 'wf-plan');
        plan.append(el('div', 'wf-plan-title', tr('workflow.events.planTitle')));
        const list = document.createElement('ul');
        list.className = 'wf-plan-list';
        for (const item of entry.planEntries) {
          const li = el('li', `plan-${item.status || 'pending'}`);
          const statusKey = PLAN_STATUS_KEYS[item.status];
          li.append(el('span', 'wf-plan-status', statusKey ? tr(statusKey) : item.status || ''));
          li.append(el('span', null, item.content || ''));
          list.append(li);
        }
        plan.append(list);
        row.append(plan);
        break;
      }
      case 'error':
        row.append(el('div', 'wf-error', entry.text));
        break;
      case 'stage':
      case 'run': {
        const line = el('div', `wf-stage-event wf-${entry.type}-event status-${entry.status || 'running'}`);
        line.append(el('span', 'wf-stage-event-dot'));
        line.append(el('span', 'wf-stage-event-text', entry.text));
        row.append(line);
        break;
      }
      case 'meta':
        row.append(el('div', `wf-meta${entry.level === 'warn' ? ' is-warn' : ''}`, entry.text));
        break;
      default:
        break;
    }
    return row;
  }

  function renderEvents(run) {
    const feed = wf.refs.events;
    if (!feed) {
      return;
    }
    const events = wf.events.get(run.id) || [];
    const previousTop = feed.scrollTop;
    const atBottom =
      wf.lastFeedRunId !== run.id || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
    feed.replaceChildren();
    const entries = buildFeedEntries(events);
    if (!entries.length) {
      const message =
        run.status === 'running'
          ? tr('workflow.events.waiting')
          : events.length
            ? tr('workflow.events.noneRenderable')
            : tr('workflow.events.historical');
      feed.append(el('p', 'workflow-placeholder', message));
      wf.lastFeedRunId = run.id;
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const entry of entries) {
      fragment.append(renderFeedEntry(entry));
    }
    feed.append(fragment);
    feed.scrollTop = atBottom ? feed.scrollHeight : previousTop;
    wf.lastFeedRunId = run.id;
  }

  function liveStageText(run, stage) {
    if (stage.status !== 'running') {
      return '';
    }
    const events = wf.events.get(run.id) || [];
    let text = '';
    for (const payload of events) {
      const event = payload.event || {};
      if (payload.stageId === stage.id && event.type === 'message_delta') {
        text += event.text || '';
      }
    }
    return text;
  }

  function renderOutputPanel(run) {
    const host = wf.refs.output;
    if (!host) {
      return;
    }
    host.replaceChildren();
    const stage = selectedStageFor(run);
    if (!stage) {
      host.append(
        el(
          'p',
          'workflow-placeholder',
          run.status === 'running' ? tr('workflow.output.preparing') : tr('workflow.output.noStage')
        )
      );
      return;
    }
    const head = el('div', 'workflow-output-head');
    head.append(el('span', 'workflow-output-title', stageLabel(stage)));
    if (stage.agent) {
      head.append(
        el(
          'span',
          `workflow-agent-tag agent-${stage.agent}`,
          stage.agent === 'shell' ? 'shell' : agentLabel(stage.agent)
        )
      );
    }
    head.append(statusBadge(stage.status));
    if (stage.verdict) {
      const verdict = String(stage.verdict).toLowerCase();
      const verdictNode = el('span', `workflow-verdict verdict-${verdict}`, verdictLabel(verdict));
      verdictNode.title = tr('workflow.verdict.tip', { verdict: String(stage.verdict).toUpperCase() });
      head.append(verdictNode);
    }
    const duration = formatDuration(stage.startedAt, stage.endedAt);
    if (duration) {
      head.append(el('span', 'workflow-output-duration', duration));
    }
    host.append(head);

    if (stage.error) {
      host.append(el('div', 'workflow-error-banner', cleanError(stage.error)));
    }
    if (stage.prompt) {
      const details = document.createElement('details');
      details.className = 'workflow-prompt';
      const summary = document.createElement('summary');
      summary.textContent = stage.kind === 'test' ? tr('workflow.output.command') : tr('workflow.output.prompt');
      details.append(summary);
      details.append(el('pre', 'workflow-code', stage.prompt));
      host.append(details);
    }
    const output = stage.output || liveStageText(run, stage);
    if (output) {
      host.append(el('div', 'workflow-output-label', tr('workflow.output.output')));
      host.append(el('pre', 'workflow-code workflow-stage-output-text', output));
    } else if (stage.kind === 'test' && stage.status === 'completed') {
      host.append(el('div', 'workflow-output-label', tr('workflow.output.output')));
      host.append(el('pre', 'workflow-code workflow-stage-output-text', tr('workflow.output.noOutput')));
    } else {
      host.append(
        el(
          'p',
          'workflow-placeholder',
          stage.status === 'running' ? tr('workflow.output.waitingLive') : tr('workflow.output.noOutputCaptured')
        )
      );
    }
    if (stage.artifact) {
      host.append(el('p', 'workflow-artifact-note', tr('workflow.output.artifact', { name: stage.artifact })));
    }
  }

  function diffKey(run) {
    return `${(run.stages && run.stages.length) || 0}|${run.endedAt || 0}|${run.diffStat || ''}|${run.hasDiff ? 1 : 0}`;
  }

  function ensureDiff(run) {
    const key = diffKey(run);
    const cached = wf.diff.get(run.id);
    if (cached && cached.key === key) {
      return;
    }
    if (wf.diffPending.has(run.id)) {
      return;
    }
    wf.diffPending.add(run.id);
    api
      .getWorkflowDiff(run.id)
      .then((text) => {
        wf.diffPending.delete(run.id);
        wf.diff.set(run.id, { key, text: String(text || '') });
        const current = currentRun();
        if (current && current.id === run.id && wf.activeTab === 'diff') {
          renderDiffPanel(current);
        }
      })
      .catch((error) => {
        wf.diffPending.delete(run.id);
        wf.diff.set(run.id, { key, error: rawError(error) });
        const current = currentRun();
        if (current && current.id === run.id && wf.activeTab === 'diff') {
          renderDiffPanel(current);
        }
      });
  }

  function parseDiff(text) {
    const lines = String(text || '').split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === '') {
      lines.pop();
    }
    const files = [];
    let current = null;

    const startFile = (path) => {
      current = { path: path || '', adds: 0, dels: 0, lines: [] };
      files.push(current);
    };

    for (const line of lines) {
      if (line.startsWith('diff --git ')) {
        const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
        startFile(match ? match[2] : '');
        current.lines.push({ kind: 'meta', text: line });
        continue;
      }
      if (!current) {
        startFile('');
      }
      if (line.startsWith('+++ ')) {
        const target = line.slice(4).trim();
        if (target !== '/dev/null' && !current.path) {
          current.path = target.replace(/^b\//, '');
        }
        current.lines.push({ kind: 'meta', text: line });
        continue;
      }
      if (line.startsWith('--- ')) {
        current.lines.push({ kind: 'meta', text: line });
        continue;
      }
      if (line.startsWith('@@')) {
        current.lines.push({ kind: 'hunk', text: line });
        continue;
      }
      if (line.startsWith('+')) {
        current.adds += 1;
        current.lines.push({ kind: 'add', text: line });
        continue;
      }
      if (line.startsWith('-')) {
        current.dels += 1;
        current.lines.push({ kind: 'del', text: line });
        continue;
      }
      if (
        line.startsWith('index ') ||
        line.startsWith('new file') ||
        line.startsWith('deleted file') ||
        line.startsWith('similarity ') ||
        line.startsWith('rename ') ||
        line.startsWith('old mode') ||
        line.startsWith('new mode') ||
        line.startsWith('\\ No newline')
      ) {
        current.lines.push({ kind: 'meta', text: line });
        continue;
      }
      current.lines.push({ kind: 'ctx', text: line });
    }
    return files.filter((file) => file.lines.length > 0);
  }

  function lineClass(kind) {
    switch (kind) {
      case 'add':
        return 'workflow-diff-line diff-add';
      case 'del':
        return 'workflow-diff-line diff-del';
      case 'hunk':
        return 'workflow-diff-line diff-hunk';
      case 'meta':
        return 'workflow-diff-line diff-meta';
      default:
        return 'workflow-diff-line';
    }
  }

  function renderDiffPanel(run) {
    const host = wf.refs.diff;
    if (!host) {
      return;
    }
    host.replaceChildren();
    if (!run.hasDiff) {
      host.className = 'workflow-diff workflow-placeholder';
      host.textContent = tr('workflow.diff.noChanges');
      return;
    }
    host.className = 'workflow-diff';
    const key = diffKey(run);
    const cached = wf.diff.get(run.id);
    if (!cached || cached.key !== key) {
      host.className = 'workflow-diff workflow-placeholder';
      host.textContent = tr('workflow.diff.loading');
      ensureDiff(run);
      return;
    }
    if (cached.error) {
      host.className = 'workflow-diff workflow-placeholder';
      host.textContent = tr('workflow.diff.failed', { error: cleanError(cached.error) });
      return;
    }
    const text = String(cached.text || '');
    if (!text.trim()) {
      host.className = 'workflow-diff workflow-placeholder';
      host.textContent = tr('workflow.diff.empty');
      return;
    }
    host.className = 'workflow-diff';
    const files = parseDiff(text);
    if (!files.length) {
      host.className = 'workflow-diff workflow-placeholder';
      host.textContent = tr('workflow.diff.empty');
      return;
    }

    const totalAdds = files.reduce((sum, file) => sum + file.adds, 0);
    const totalDels = files.reduce((sum, file) => sum + file.dels, 0);
    const toolbar = el('div', 'diff-toolbar');
    const stats = el('div', 'diff-stats');
    stats.append(el('span', 'diff-plus', `+${totalAdds}`));
    stats.append(el('span', 'diff-minus', `-${totalDels}`));
    const copyButton = el('button', 'tiny-button diff-copy');
    copyButton.type = 'button';
    copyButton.append(svgIcon('copy'));
    copyButton.append(el('span', null, tr('workflow.diff.copyPatch')));
    copyButton.addEventListener('click', async () => {
      try {
        await api.writeClipboardText(text);
        setStatus(tr('workflow.diff.copied'));
      } catch (error) {
        setStatus(tr('workflow.toast.copyFailed', { error: cleanError(error) }));
      }
    });
    toolbar.append(stats, copyButton);
    host.append(toolbar);

    const totalLines = files.reduce((sum, file) => sum + file.lines.length, 0);
    let renderedLines = 0;
    const listHost = el('div', 'diff-files');
    for (const file of files) {
      const section = el('section', 'diff-file');
      const header = el('header', 'diff-file-head');
      header.append(el('span', 'diff-file-path', file.path || tr('workflow.diff.fileFallback')));
      if (file.adds || file.dels) {
        const fileStats = el('span', 'diff-file-stats');
        if (file.adds) {
          fileStats.append(el('span', 'diff-plus', `+${file.adds}`));
        }
        if (file.dels) {
          fileStats.append(el('span', 'diff-minus', `-${file.dels}`));
        }
        header.append(fileStats);
      }
      section.append(header);

      const linesHost = el('div', 'diff-lines');
      for (const line of file.lines) {
        if (renderedLines >= MAX_DIFF_LINES) {
          break;
        }
        linesHost.append(el('span', lineClass(line.kind), line.text || ' '));
        renderedLines += 1;
      }
      section.append(linesHost);
      listHost.append(section);
      if (renderedLines >= MAX_DIFF_LINES) {
        break;
      }
    }
    host.append(listHost);
    if (totalLines > renderedLines) {
      host.append(el('p', 'diff-more', tr('workflow.diff.moreLines', { count: totalLines - renderedLines })));
    }
  }

  function renderTestPanel(run) {
    const pre = wf.refs.testOutput;
    if (!pre) {
      return;
    }
    const testStage = (run.stages || []).find((stage) => stage.kind === 'test');
    if (!run.testCommand && !testStage) {
      pre.className = 'workflow-code workflow-placeholder';
      pre.textContent = tr('workflow.test.none');
      return;
    }
    pre.className = 'workflow-code';
    const lines = [];
    if (testStage) {
      const exitCode = testStage.exitCode === undefined || testStage.exitCode === null
        ? tr('workflow.test.exitCodeNA')
        : testStage.exitCode;
      lines.push(`$ ${run.testCommand || testStage.prompt || ''}`);
      lines.push(tr('workflow.test.exitCode', { code: exitCode, status: statusLabel(testStage.status) }));
      if (testStage.error) {
        lines.push(cleanError(testStage.error));
      }
      lines.push('');
    } else {
      lines.push(`$ ${run.testCommand}`, tr('workflow.test.notRunYet'), '');
    }
    const body = run.testOutput || (testStage && testStage.output) || '';
    pre.textContent = lines.join('\n') + (body || (testStage ? tr('workflow.test.noOutput') : ''));
  }

  function renderFormError() {
    const box = wf.refs.formError;
    if (!box) {
      return;
    }
    if (!wf.formError) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    box.hidden = false;
    box.textContent =
      wf.formError.type === 'key' ? tr(wf.formError.key) : cleanError(wf.formError.raw);
  }

  function setFormErrorKey(key) {
    wf.formError = key ? { type: 'key', key } : null;
    renderFormError();
  }

  function setFormErrorRaw(raw) {
    wf.formError = raw ? { type: 'raw', raw } : null;
    renderFormError();
  }

  function clearFormError() {
    if (wf.formError) {
      wf.formError = null;
      renderFormError();
    }
  }

  function setStartBusy(busy) {
    if (!wf.refs.start) {
      return;
    }
    wf.refs.start.disabled = busy;
    if (wf.refs.startLabel) {
      wf.refs.startLabel.textContent = busy ? tr('workflow.form.starting') : tr('workflow.form.start');
    }
  }

  function openWorkflowDialog() {
    const dialog = wf.refs.dialog;
    if (!dialog) {
      return;
    }
    renderFormError();
    if (!dialog.open) {
      dialog.showModal();
    }
    window.setTimeout(() => {
      if (wf.refs.objective) {
        wf.refs.objective.focus();
      }
    }, 0);
  }

  function closeWorkflowDialog() {
    const dialog = wf.refs.dialog;
    if (dialog && dialog.open) {
      dialog.close();
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    clearFormError();
    const refs = wf.refs;
    const objective = refs.objective.value.trim();
    const cwd = refs.cwd.value.trim();
    const implementer = refs.implementer.value;
    if (!objective) {
      setFormErrorKey('workflow.form.errorObjective');
      refs.objective.focus();
      return;
    }
    if (!cwd) {
      setFormErrorKey('workflow.form.errorCwd');
      refs.cwd.focus();
      return;
    }
    if (!implementer || implementer === 'none') {
      setFormErrorKey('workflow.form.errorImplementer');
      refs.implementer.focus();
      return;
    }
    const rawRounds = Number(refs.maxFixRounds.value);
    const rounds = Number.isFinite(rawRounds) ? Math.max(0, Math.min(5, Math.trunc(rawRounds))) : 1;
    refs.maxFixRounds.value = String(rounds);
    const input = {
      objective,
      cwd,
      roles: {
        planner: refs.planner.value || 'none',
        implementer,
        reviewer: refs.reviewer.value || 'none'
      },
      testCommand: refs.testCommand.value.trim(),
      useWorktree: refs.worktree.checked,
      maxFixRounds: rounds
    };
    wf.starting = true;
    setStartBusy(true);
    try {
      const run = await api.startWorkflow(input);
      mergeRun(run);
      wf.selectedRunId = run.id;
      const stage = pickStage(run);
      wf.selectedStageId = stage ? stage.id : null;
      if (!wf.events.has(run.id)) {
        wf.events.set(run.id, []);
      }
      refs.objective.value = '';
      closeWorkflowDialog();
      setStatus(tr('workflow.toast.started'));
      renderAll();
    } catch (error) {
      setFormErrorRaw(rawError(error));
    } finally {
      wf.starting = false;
      setStartBusy(false);
    }
  }

  async function cancelSelected() {
    const run = currentRun();
    if (!run || run.status !== 'running') {
      return;
    }
    const refs = wf.refs;
    refs.cancel.disabled = true;
    try {
      const result = await api.cancelWorkflow(run.id);
      if (result && result.ok === false) {
        setStatus(result.error ? cleanError(result.error) : tr('workflow.toast.cancelFailed'));
      } else {
        setStatus(tr('workflow.toast.cancelRequested'));
      }
    } catch (error) {
      setStatus(tr('workflow.toast.cancelFailedDetail', { error: cleanError(error) }));
    } finally {
      refs.cancel.disabled = false;
    }
  }

  async function applySelected() {
    const run = currentRun();
    if (
      !run ||
      run.isolation !== 'worktree' ||
      !run.repoRoot ||
      run.status === 'running' ||
      !run.hasDiff ||
      run.appliedAt
    ) {
      return;
    }
    const confirmed = window.confirm(tr('workflow.detail.applyConfirm', { path: run.repoRoot }));
    if (!confirmed) {
      return;
    }
    const refs = wf.refs;
    refs.apply.disabled = true;
    if (refs.applyLabel) {
      refs.applyLabel.textContent = tr('workflow.detail.applying');
    }
    try {
      const result = await api.applyWorkflow(run.id);
      run.appliedAt = (result && result.appliedAt) || Date.now();
      mergeRun(run);
      renderDetail();
      setStatus(tr('workflow.toast.patchApplied', { path: run.repoRoot }));
    } catch (error) {
      setStatus(tr('workflow.toast.applyFailed', { error: cleanError(error) }));
      renderDetail();
    }
  }

  async function openPath(target) {
    if (!target) {
      return;
    }
    try {
      await api.openPath(target);
    } catch (error) {
      setStatus(tr('workflow.toast.openFailed', { error: cleanError(error) }));
    }
  }

  function bindEvents() {
    const refs = wf.refs;
    refs.form.addEventListener('submit', handleSubmit);
    refs.form.addEventListener('input', clearFormError);
    if (refs.openNew) {
      refs.openNew.addEventListener('click', openWorkflowDialog);
    }
    if (refs.emptyNew) {
      refs.emptyNew.addEventListener('click', openWorkflowDialog);
    }
    if (refs.dialogClose) {
      refs.dialogClose.addEventListener('click', closeWorkflowDialog);
    }
    if (refs.dialogCancel) {
      refs.dialogCancel.addEventListener('click', closeWorkflowDialog);
    }
    if (refs.dialog) {
      refs.dialog.addEventListener('click', (event) => {
        if (event.target === refs.dialog) {
          closeWorkflowDialog();
        }
      });
    }
    refs.worktree.addEventListener('change', updateWorktreeHint);
    refs.browse.addEventListener('click', async () => {
      try {
        const selected = await api.selectDirectory({ title: tr('dialog.selectDirectory') });
        if (selected) {
          refs.cwd.value = selected;
          wf.cwdDirty = true;
        }
      } catch (error) {
        setStatus(tr('workflow.toast.browseFailed', { error: cleanError(error) }));
      }
    });
    refs.cwd.addEventListener('input', () => {
      wf.cwdDirty = true;
    });
    for (const button of refs.tabButtons) {
      button.addEventListener('click', () => setActiveTab(button.dataset.wtab));
    }
    refs.cancel.addEventListener('click', cancelSelected);
    refs.apply.addEventListener('click', applySelected);
    refs.openWorkspace.addEventListener('click', () => {
      const run = currentRun();
      if (run) {
        openPath(run.workspaceDir || run.cwd);
      }
    });
    refs.openRepo.addEventListener('click', () => {
      const run = currentRun();
      if (run && run.repoRoot) {
        openPath(run.repoRoot);
      }
    });
    syncTabs();
  }

  function setDefaultCwd(cwd) {
    const input = wf.refs.cwd;
    if (!input || wf.cwdDirty) {
      return;
    }
    if (cwd) {
      input.value = cwd;
    }
  }

  async function refresh() {
    try {
      const [agentsResult, stateResult] = await Promise.all([
        api.probeAgents().catch((error) => {
          wf.agentsError = rawError(error);
          return null;
        }),
        api.getWorkflowState().catch((error) => {
          setStatus(tr('workflow.toast.stateFailed', { error: cleanError(error) }));
          return null;
        })
      ]);
      if (Array.isArray(agentsResult)) {
        wf.agents = agentsResult;
        wf.agentsError = '';
      } else if (!wf.agentsError) {
        wf.agentsError = 'Agent probe failed';
      }
      wf.probing = false;
      renderAgents();
      populateRoleSelects();
      if (stateResult && Array.isArray(stateResult.runs)) {
        for (const run of stateResult.runs) {
          mergeRun(run);
        }
      }
      if (!wf.selectedRunId) {
        const runs = sortedRuns();
        if (runs.length) {
          wf.selectedRunId = runs[0].id;
          const stage = pickStage(runs[0]);
          wf.selectedStageId = stage ? stage.id : null;
        }
      }
      renderAll();
    } catch (error) {
      setStatus(tr('workflow.toast.initFailed', { error: cleanError(error) }));
    }
  }

  function handleLanguageChange() {
    if (!wf.initialized) {
      return;
    }
    renderAgents();
    populateRoleSelects();
    updateWorktreeHint();
    renderFormError();
    setStartBusy(wf.starting);
    renderAll();
  }

  async function initWorkflowView(options = {}) {
    if (wf.initialized) {
      setDefaultCwd(options.defaultCwd);
      return;
    }
    if (!api || typeof api.probeAgents !== 'function') {
      return;
    }
    cacheRefs();
    if (!wf.refs.form) {
      return;
    }
    wf.initialized = true;
    setDefaultCwd(options.defaultCwd);
    bindEvents();
    updateWorktreeHint();
    i18n.onChange(handleLanguageChange);
    api.onWorkflowState((run) => {
      if (!run || !run.id) {
        return;
      }
      mergeRun(run);
      scheduleRender();
    });
    api.onWorkflowEvent((payload) => {
      if (payload && payload.runId) {
        pushEvent(payload);
      }
    });
    await refresh();
  }

  window.initWorkflowView = initWorkflowView;
  window.workflowView = {
    setDefaultCwd,
    refresh,
    onActivate() {
      const run = currentRun();
      if (run && wf.activeTab === 'diff') {
        renderActivePanel(run);
      }
    }
  };
})();