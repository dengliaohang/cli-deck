const Terminal = window.Terminal;
const FitAddon = window.FitAddon.FitAddon;
const i18n = window.i18n;
const tr = (key, vars) => i18n.t(key, vars);

const state = {
  presets: [],
  sessions: new Map(),
  activeId: null,
  defaultCwd: '',
  resizeTimer: null,
  memoryRequestId: 0,
  historyRequestId: 0,
  memoryMode: 'history',
  activeView: 'terminals',
  statusTimer: null,
  historySearchTimer: null,
  historySearchFocused: false,
  historyFilters: {
    query: '',
    tool: 'all',
    status: 'all',
    failureCategory: 'all'
  },
  historyProjects: [],
  selectedProjectKey: null,
  config: null,
  languagePref: 'auto',
  themePref: 'auto',
  resolvedTheme: 'dark',
  lastAgentId: null,
  dialogAgentId: null
};

const elements = {
  appShell: document.querySelector('.app-shell'),
  newButton: document.querySelector('#new-session-button'),
  settingsButton: document.querySelector('#settings-button'),
  closeButton: document.querySelector('#close-button'),
  restartButton: document.querySelector('#restart-button'),
  duplicateButton: document.querySelector('#duplicate-button'),
  openCwdButton: document.querySelector('#open-cwd-button'),
  closeStoppedButton: document.querySelector('#close-stopped-button'),
  sessionList: document.querySelector('#session-list'),
  sessionCount: document.querySelector('#session-count'),
  presetList: document.querySelector('#preset-list'),
  terminalStack: document.querySelector('#terminal-stack'),
  emptyState: document.querySelector('#empty-state'),
  workspace: document.querySelector('.workspace'),
  workspaceTitle: document.querySelector('#workspace-title'),
  statusText: document.querySelector('#status-text'),
  viewTabs: Array.from(document.querySelectorAll('.view-tab')),
  viewPanels: Array.from(document.querySelectorAll('.view-panel')),
  contextPanels: Array.from(document.querySelectorAll('.context-panel')),
  languageButtons: Array.from(document.querySelectorAll('.lang-button')),
  themeToggleButton: document.querySelector('#theme-toggle-button'),
  themeToggleIcon: document.querySelector('#theme-toggle-icon'),
  quickCards: Array.from(document.querySelectorAll('.quick-card')),
  dialog: document.querySelector('#session-dialog'),
  dialogCloseButton: document.querySelector('#dialog-close-button'),
  cancelButton: document.querySelector('#cancel-button'),
  form: document.querySelector('#session-form'),
  agentSelector: document.querySelector('#session-agent-selector'),
  agentOptions: Array.from(document.querySelectorAll('.agent-option')),
  sessionExtra: document.querySelector('#session-extra'),
  sessionError: document.querySelector('#session-error'),
  startLabel: document.querySelector('#session-start-label'),
  nameInput: document.querySelector('#session-name'),
  commandInput: document.querySelector('#session-command'),
  argsInput: document.querySelector('#session-args'),
  cwdInput: document.querySelector('#session-cwd'),
  memoryEnabledInput: document.querySelector('#session-memory-enabled'),
  browseCwdButton: document.querySelector('#browse-cwd-button'),
  memoryCurrentButton: document.querySelector('#memory-current-button'),
  memoryHistoryButton: document.querySelector('#memory-history-button'),
  memoryCard: document.querySelector('#memory-card'),
  settingsDialog: document.querySelector('#settings-dialog'),
  settingsForm: document.querySelector('#settings-form'),
  settingsCloseButton: document.querySelector('#settings-close-button'),
  settingsCancelButton: document.querySelector('#settings-cancel-button'),
  settingsLanguageInput: document.querySelector('#settings-language'),
  settingsThemeInput: document.querySelector('#settings-theme'),
  settingsDefaultCwdInput: document.querySelector('#settings-default-cwd'),
  settingsBrowseCwdButton: document.querySelector('#settings-browse-cwd-button'),
  settingsPresetsInput: document.querySelector('#settings-presets'),
  settingsRawLogsInput: document.querySelector('#settings-raw-logs'),
  settingsMaxLogMbInput: document.querySelector('#settings-max-log-mb'),
  settingsRetentionDaysInput: document.querySelector('#settings-retention-days'),
  settingsFailedRetentionDaysInput: document.querySelector('#settings-failed-retention-days')
};

const terminalThemes = {
  dark: {
    background: '#141414',
    foreground: '#ececec',
    cursor: '#ececec',
    cursorAccent: '#141414',
    selectionBackground: '#3d3d3d',
    black: '#1c1c1c',
    red: '#f07178',
    green: '#7ee787',
    yellow: '#e3b341',
    blue: '#79c0ff',
    magenta: '#d2a8ff',
    cyan: '#56d4dd',
    white: '#e6edf3',
    brightBlack: '#7d8590',
    brightRed: '#ffa198',
    brightGreen: '#aff5b4',
    brightYellow: '#f2cc60',
    brightBlue: '#a5d6ff',
    brightMagenta: '#e2c5ff',
    brightCyan: '#76e3ea',
    brightWhite: '#ffffff'
  },
  light: {
    background: '#ffffff',
    foreground: '#1f2328',
    cursor: '#1f2328',
    cursorAccent: '#ffffff',
    selectionBackground: '#c8d8ec',
    black: '#24292f',
    red: '#cf222e',
    green: '#116329',
    yellow: '#7d4e00',
    blue: '#0969da',
    magenta: '#8250df',
    cyan: '#1b7c83',
    white: '#6e7781',
    brightBlack: '#57606a',
    brightRed: '#a40e26',
    brightGreen: '#1a7f37',
    brightYellow: '#9a6700',
    brightBlue: '#218bff',
    brightMagenta: '#a475f9',
    brightCyan: '#3192aa',
    brightWhite: '#8c959f'
  }
};

const themeMedia = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function normalizeLanguagePref(value) {
  return value === 'zh' || value === 'en' || value === 'auto' ? value : 'auto';
}

function normalizeThemePref(value) {
  return value === 'light' || value === 'dark' || value === 'auto' ? value : 'auto';
}

function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') {
    return pref;
  }
  return !themeMedia || themeMedia.matches ? 'dark' : 'light';
}

function terminalThemeFor(theme) {
  return terminalThemes[theme === 'light' ? 'light' : 'dark'];
}

function updateThemeToggle() {
  if (!elements.themeToggleButton) {
    return;
  }
  const isDark = state.resolvedTheme === 'dark';
  const label = tr(isDark ? 'theme.switchLight' : 'theme.switchDark');
  if (elements.themeToggleIcon) {
    elements.themeToggleIcon.setAttribute('href', isDark ? '#i-sun' : '#i-moon');
  }
  elements.themeToggleButton.title = label;
  elements.themeToggleButton.setAttribute('aria-label', label);
}

function applyTheme(pref) {
  state.themePref = normalizeThemePref(pref);
  state.resolvedTheme = resolveTheme(state.themePref);
  document.documentElement.dataset.theme = state.resolvedTheme;
  document.documentElement.style.colorScheme = state.resolvedTheme;
  updateThemeToggle();
  const nextTheme = terminalThemeFor(state.resolvedTheme);
  for (const session of state.sessions.values()) {
    if (session.term && session.term.options) {
      session.term.options.theme = nextTheme;
    }
  }
}

function cleanError(error) {
  return i18n.cleanError(error);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function splitArgs(value) {
  const result = [];
  const pattern = /"([^"]*)"|'([^']*)'|[^\s]+/g;
  let match;

  while ((match = pattern.exec(value.trim())) !== null) {
    result.push(match[1] ?? match[2] ?? match[0]);
  }

  return result;
}

function classifyCommand(command) {
  const value = String(command || '').toLowerCase();
  if (value.includes('opencode')) {
    return 'opencode';
  }
  if (value.includes('claude')) {
    return 'claude';
  }
  if (value.includes('codex')) {
    return 'codex';
  }
  if (value.includes('kimi')) {
    return 'kimi';
  }
  return 'custom';
}

function computeColumns(count) {
  if (count <= 1) {
    return 1;
  }
  if (count <= 4) {
    return 2;
  }
  return Math.ceil(Math.sqrt(count));
}

function formatDateTime(value) {
  if (!value) {
    return tr('memory.never');
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleString(i18n.locale());
}

function appendText(parent, tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) {
    element.className = className;
  }
  element.textContent = text;
  parent.append(element);
  return element;
}

function appendButton(parent, className, text, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = text;
  button.addEventListener('click', onClick);
  parent.append(button);
  return button;
}

function commandLineFromConfig(config) {
  return [config.command, ...(config.args || [])].filter(Boolean).join(' ');
}

function summarizeCwd(cwd) {
  const parts = String(cwd || '')
    .replace(/[\\/]+$/, '')
    .split(/[\\/]+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return String(cwd || '').trim() || 'cwd';
  }
  if (parts.length <= 2) {
    return parts.join('/');
  }
  return `${parts.at(-2)}/${parts.at(-1)}`;
}

function stripCwdSuffix(title) {
  return String(title || '').replace(/\s+[—-]\s+[^\\/—-]+[\\/][^\\/—-]+$/, '').trim();
}

function buildSessionTitle(config) {
  const cwd = config.cwd || state.defaultCwd;
  const baseTitle = stripCwdSuffix(config.name || config.command || 'Terminal') || 'Terminal';
  return `${baseTitle} — ${summarizeCwd(cwd)}`;
}

function parsePresetsText(value) {
  return String(value || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [namePart, commandPart] = line.includes('|') ? line.split('|', 2) : ['', line];
      const args = splitArgs(commandPart || '');
      const command = args.shift() || '';
      return {
        name: namePart.trim() || command,
        command,
        args
      };
    })
    .filter((preset) => preset.command);
}

function presetsToText(presets) {
  return (presets || [])
    .map((preset) => `${preset.name || preset.command} | ${commandLineFromConfig(preset)}`)
    .join('\n');
}

function setStatus(message) {
  const text = String(message || '');
  window.clearTimeout(state.statusTimer);
  if (!elements.statusText) {
    return;
  }
  elements.statusText.textContent = text;
  elements.statusText.classList.toggle('visible', Boolean(text));
  if (text) {
    state.statusTimer = window.setTimeout(() => {
      elements.statusText.textContent = '';
      elements.statusText.classList.remove('visible');
    }, 6000);
  }
}

function setActiveView(view) {
  const allowed = ['terminals', 'memory', 'workflows'];
  const next = allowed.includes(view) ? view : 'terminals';
  state.activeView = next;
  if (elements.workspace) {
    elements.workspace.dataset.view = next;
  }
  if (elements.appShell) {
    elements.appShell.dataset.view = next;
  }
  for (const tab of elements.viewTabs) {
    const isActive = tab.dataset.view === next;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  }
  for (const panel of elements.viewPanels) {
    panel.classList.toggle('active', panel.dataset.view === next);
  }
  for (const panel of elements.contextPanels) {
    panel.hidden = panel.dataset.context !== next;
  }
  if (next === 'terminals') {
    window.requestAnimationFrame(() => {
      syncLayout();
      const active = state.sessions.get(state.activeId);
      if (active && !active.exited) {
        active.term.focus();
      }
    });
  } else if (next === 'workflows') {
    if (window.workflowView && typeof window.workflowView.onActivate === 'function') {
      window.workflowView.onActivate();
    }
  }
}

function updateLanguageToggle() {
  const current = i18n.current();
  for (const button of elements.languageButtons) {
    const isActive = button.dataset.lang === current;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }
}

function memoryStatusLabel(status) {
  const keyMap = {
    succeeded: 'memory.statusSucceeded',
    failed: 'memory.statusFailed',
    stopped: 'memory.statusStopped',
    ended: 'memory.statusEnded'
  };
  const key = keyMap[status];
  return key ? tr(key) : status || tr('memory.statusEnded');
}

function failureLabel(category) {
  const normalized = String(category || 'general').toLowerCase();
  const keyMap = {
    general: 'memory.failureGeneral',
    build: 'memory.failureBuild',
    command: 'memory.failureCommand',
    exception: 'memory.failureException',
    network: 'memory.failureNetwork',
    permission: 'memory.failurePermission',
    timeout: 'memory.failureTimeout'
  };
  const key = keyMap[normalized];
  return key ? tr(key) : category || tr('memory.failureGeneral');
}

function memorySessionCount(count) {
  const value = Number(count || 0);
  return value === 1 ? tr('memory.sessionCountOne') : tr('memory.sessionCountMany', { count: value });
}

function memoryToolLabel(tool) {
  const map = {
    claude: 'Claude Code',
    codex: 'Codex',
    kimi: 'Kimi Code',
    opencode: 'OpenCode',
    custom: tr('memory.toolCustom')
  };
  return map[String(tool || '').toLowerCase()] || tool || '';
}

function localizedSessionSummary(summary, fallbackCwd) {
  if (!summary) {
    return tr('memory.summaryUnavailable');
  }
  if (summary.title && summary.status) {
    const status = memoryStatusLabel(summary.status);
    const parts = [
      tr('memory.summarySentence', {
        title: summary.title,
        status: i18n.current() === 'en' ? status.toLowerCase() : status,
        duration: summary.durationText || '—'
      }),
      tr('memory.summaryCommand', { command: summary.commandLine || '' }),
      tr('memory.summaryCwd', { cwd: summary.cwd || fallbackCwd || '' })
    ];
    if (Array.isArray(summary.userCommands) && summary.userCommands.length > 0) {
      parts.push(tr('memory.summaryRecentInput', { input: summary.userCommands.slice(0, 3).join(' | ') }));
    }
    if (summary.failureHint) {
      parts.push(tr('memory.summaryFailureHint', { hint: summary.failureHint }));
    }
    return parts.join(' ');
  }
  return summary.text || tr('memory.summaryUnavailable');
}

function updateMemoryTabs() {
  elements.memoryCurrentButton.classList.toggle('active', state.memoryMode === 'current');
  elements.memoryHistoryButton.classList.toggle('active', state.memoryMode === 'history');
}

function renderMemoryEmpty(message) {
  elements.memoryCard.replaceChildren();
  appendText(elements.memoryCard, 'p', 'memory-empty', message);
}

function renderProjectMemory(memory) {
  elements.memoryCard.replaceChildren();

  if (!memory || !memory.cwd) {
    renderMemoryEmpty(tr('memory.emptyNoSession'));
    return;
  }

  const sessionCount = Number(memory.sessionCount || 0);
  const header = document.createElement('div');
  header.className = 'memory-detail-header';
  appendText(header, 'p', 'memory-path', memory.cwd);
  if (memory.projectKey) {
    appendButton(header, 'tiny-button', tr('memory.history'), () => {
      state.selectedProjectKey = memory.projectKey;
      state.memoryMode = 'history';
      updateMemoryTabs();
      loadProjectDetail(memory.projectKey);
    });
  }
  elements.memoryCard.append(header);

  const stats = document.createElement('div');
  stats.className = 'memory-stats';
  appendText(stats, 'span', null, memorySessionCount(sessionCount));
  appendText(stats, 'span', null, tr('memory.lastSeen', { time: formatDateTime(memory.lastSeen) }));
  elements.memoryCard.append(stats);

  if (sessionCount === 0) {
    appendText(elements.memoryCard, 'p', 'memory-empty', tr('memory.emptyNoStored'));
    return;
  }

  const commands = Array.isArray(memory.frequentCommands) ? memory.frequentCommands.slice(0, 3) : [];
  if (commands.length > 0) {
    appendText(elements.memoryCard, 'h3', 'memory-heading', tr('memory.commonCommands'));
    const list = document.createElement('div');
    list.className = 'memory-list';
    for (const item of commands) {
      appendText(list, 'p', 'memory-command', `${item.command} (${item.count})`);
    }
    elements.memoryCard.append(list);
  }

  const summaries = Array.isArray(memory.recentSummaries) ? memory.recentSummaries.slice(0, 3) : [];
  if (summaries.length > 0) {
    appendText(elements.memoryCard, 'h3', 'memory-heading', tr('memory.recentSummaries'));
    const list = document.createElement('div');
    list.className = 'memory-list';
    for (const summary of summaries) {
      const item = document.createElement('article');
      item.className = `memory-summary memory-${summary.status || 'unknown'}`;
      appendText(item, 'p', 'memory-summary-text', localizedSessionSummary(summary, memory.cwd));
      const logPath = summary.rawLogTruncated
        ? `${summary.logPath || ''} ${tr('memory.truncated')}`
        : summary.logPath || '';
      appendText(item, 'p', 'memory-log-path', logPath);
      if (summary.logPath) {
        const row = document.createElement('div');
        row.className = 'memory-actions';
        appendButton(row, 'tiny-button', tr('memory.openLog'), () => openPathSafely(summary.logPath));
        item.append(row);
      }
      list.append(item);
    }
    elements.memoryCard.append(list);
  }

  const failures = Array.isArray(memory.knownFailures) ? memory.knownFailures.slice(0, 2) : [];
  if (failures.length > 0) {
    appendText(elements.memoryCard, 'h3', 'memory-heading', tr('memory.knownFailures'));
    const list = document.createElement('div');
    list.className = 'memory-list';
    for (const failure of failures) {
      appendText(list, 'p', 'memory-failure', `[${failureLabel(failure.category)}] ${failure.text}`);
    }
    elements.memoryCard.append(list);
  }
}

function createMemoryActions(memory) {
  const actions = document.createElement('div');
  actions.className = 'memory-actions';

  appendButton(actions, 'tiny-button', tr('memory.startHere'), () => {
    openDialog({
      name: pathName(memory.cwd),
      command: state.presets[0]?.command || 'codex',
      args: state.presets[0]?.args || [],
      cwd: memory.cwd
    });
  });
  appendButton(actions, 'tiny-button', tr('memory.openCwd'), () => openPathSafely(memory.cwd));
  appendButton(actions, 'tiny-button', tr('memory.exportMd'), () => exportMemory(memory.projectKey, 'markdown'));
  appendButton(actions, 'tiny-button', tr('memory.exportJson'), () => exportMemory(memory.projectKey, 'json'));
  appendButton(actions, 'tiny-button danger-text', tr('memory.delete'), () => deleteMemory(memory.projectKey));
  return actions;
}

function pathName(cwd) {
  const parts = String(cwd || '').split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] || tr('memory.sessionFallback');
}

function renderProjectDetail(memory) {
  elements.memoryCard.replaceChildren();

  if (!memory?.cwd) {
    renderMemoryEmpty(tr('memory.emptyUnavailable'));
    return;
  }

  const top = document.createElement('div');
  top.className = 'memory-detail-top';
  appendButton(top, 'tiny-button', tr('memory.back'), () => {
    state.selectedProjectKey = null;
    renderHistoryList(state.historyProjects);
  });
  appendText(top, 'p', 'history-title', tr('memory.projectDetail'));
  elements.memoryCard.append(top);

  appendText(elements.memoryCard, 'p', 'memory-path', memory.cwd);
  elements.memoryCard.append(createMemoryActions(memory));

  const stats = document.createElement('div');
  stats.className = 'memory-stats';
  appendText(stats, 'span', null, memorySessionCount(memory.sessionCount));
  appendText(stats, 'span', null, tr('memory.firstSeen', { time: formatDateTime(memory.firstSeen) }));
  appendText(stats, 'span', null, tr('memory.lastSeen', { time: formatDateTime(memory.lastSeen) }));
  elements.memoryCard.append(stats);

  const sessions = Array.isArray(memory.recentSessions) ? memory.recentSessions : [];
  if (sessions.length > 0) {
    appendText(elements.memoryCard, 'h3', 'memory-heading', tr('memory.recentSessions'));
    const list = document.createElement('div');
    list.className = 'memory-list';
    for (const session of sessions) {
      const item = document.createElement('article');
      item.className = `memory-summary memory-${session.status || 'unknown'}`;
      const title = session.title || session.commandLine || tr('memory.sessionFallback');
      appendText(
        item,
        'p',
        'memory-summary-text',
        tr('memory.sessionLine', {
          title,
          status: memoryStatusLabel(session.status),
          duration: session.durationText || '—'
        })
      );
      appendText(item, 'p', 'memory-command', session.commandLine || '');
      const row = document.createElement('div');
      row.className = 'memory-actions';
      if (session.logPath) {
        appendButton(row, 'tiny-button', tr('memory.openLog'), () => openPathSafely(session.logPath));
      }
      appendButton(row, 'tiny-button', tr('memory.runAgain'), () => {
        const args = splitArgs(session.commandLine || '');
        const command = args.shift() || '';
        openDialog({
          name: session.title || command,
          command,
          args,
          cwd: memory.cwd
        });
      });
      item.append(row);
      list.append(item);
    }
    elements.memoryCard.append(list);
  }

  const failures = Array.isArray(memory.knownFailures) ? memory.knownFailures : [];
  if (failures.length > 0) {
    appendText(elements.memoryCard, 'h3', 'memory-heading', tr('memory.knownFailures'));
    const list = document.createElement('div');
    list.className = 'memory-list';
    for (const failure of failures) {
      appendText(list, 'p', 'memory-failure', `[${failureLabel(failure.category)}] ${failure.text}`);
    }
    elements.memoryCard.append(list);
  }
}

function renderHistoryList(projects) {
  elements.memoryCard.replaceChildren();

  const filters = document.createElement('div');
  filters.className = 'history-filters';
  filters.innerHTML = `
    <input class="history-search" type="search" placeholder="${escapeHtml(tr('memory.searchPlaceholder'))}" />
    <div class="history-filter-row">
      <select class="history-tool">
        <option value="all">${escapeHtml(tr('memory.filterAllTools'))}</option>
        <option value="claude">Claude Code</option>
        <option value="codex">Codex</option>
        <option value="kimi">Kimi Code</option>
        <option value="opencode">OpenCode</option>
        <option value="custom">${escapeHtml(tr('memory.toolCustom'))}</option>
      </select>
      <select class="history-status">
        <option value="all">${escapeHtml(tr('memory.filterAllStatus'))}</option>
        <option value="succeeded">${escapeHtml(tr('memory.statusSucceeded'))}</option>
        <option value="failed">${escapeHtml(tr('memory.statusFailed'))}</option>
        <option value="stopped">${escapeHtml(tr('memory.statusStopped'))}</option>
      </select>
      <select class="history-category">
        <option value="all">${escapeHtml(tr('memory.filterAllFailures'))}</option>
        <option value="general">${escapeHtml(tr('memory.failureGeneral'))}</option>
        <option value="build">${escapeHtml(tr('memory.failureBuild'))}</option>
        <option value="command">${escapeHtml(tr('memory.failureCommand'))}</option>
        <option value="exception">${escapeHtml(tr('memory.failureException'))}</option>
        <option value="network">${escapeHtml(tr('memory.failureNetwork'))}</option>
        <option value="permission">${escapeHtml(tr('memory.failurePermission'))}</option>
        <option value="timeout">${escapeHtml(tr('memory.failureTimeout'))}</option>
      </select>
    </div>
  `;
  const search = filters.querySelector('.history-search');
  const tool = filters.querySelector('.history-tool');
  const status = filters.querySelector('.history-status');
  const category = filters.querySelector('.history-category');
  search.value = state.historyFilters.query;
  tool.value = state.historyFilters.tool;
  status.value = state.historyFilters.status;
  category.value = state.historyFilters.failureCategory;
  search.addEventListener('input', () => {
    state.historyFilters.query = search.value;
    state.historySearchFocused = true;
    window.clearTimeout(state.historySearchTimer);
    state.historySearchTimer = window.setTimeout(refreshHistoryPanel, 180);
  });
  tool.addEventListener('change', () => {
    state.historyFilters.tool = tool.value;
    refreshHistoryPanel();
  });
  status.addEventListener('change', () => {
    state.historyFilters.status = status.value;
    refreshHistoryPanel();
  });
  category.addEventListener('change', () => {
    state.historyFilters.failureCategory = category.value;
    refreshHistoryPanel();
  });
  elements.memoryCard.append(filters);
  if (state.historySearchFocused) {
    window.requestAnimationFrame(() => {
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    });
  }

  if (!Array.isArray(projects) || projects.length === 0) {
    const hasFilters =
      state.historyFilters.query.trim() ||
      state.historyFilters.tool !== 'all' ||
      state.historyFilters.status !== 'all' ||
      state.historyFilters.failureCategory !== 'all';
    appendText(
      elements.memoryCard,
      'p',
      'memory-empty',
      hasFilters ? tr('memory.noMatches') : tr('memory.noHistory')
    );
    return;
  }

  const header = document.createElement('div');
  header.className = 'history-header';
  appendText(header, 'p', 'history-title', tr('memory.historyProjects'));
  const headerRight = document.createElement('div');
  headerRight.className = 'history-header-actions';
  appendText(headerRight, 'p', 'history-subtitle', tr('memory.matchedCount', { count: projects.length }));
  appendButton(headerRight, 'tiny-button', tr('memory.cleanupLogs'), async () => {
    try {
      const result = await window.cliDeck.cleanupRawLogs();
      setStatus(tr('status.cleanedLogs', { count: result.deletedLogs || 0 }));
    } catch (error) {
      setStatus(tr('status.cleanupFailed', { error: cleanError(error) }));
    }
  });
  header.append(headerRight);
  elements.memoryCard.append(header);

  const list = document.createElement('div');
  list.className = 'history-list';

  for (const project of projects) {
    const item = document.createElement('article');
    item.className = 'history-item';
    item.tabIndex = 0;
    item.addEventListener('click', () => loadProjectDetail(project.projectKey));
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        loadProjectDetail(project.projectKey);
      }
    });

    const top = document.createElement('div');
    top.className = 'history-item-top';
    appendText(top, 'p', 'history-cwd', project.cwd);
    appendText(top, 'span', 'history-count', `${project.sessionCount || 0}`);
    item.append(top);

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    appendText(meta, 'span', null, formatDateTime(project.lastSeen));
    const tools = Object.entries(project.toolUsage || {})
      .filter(([, count]) => Number(count) > 0)
      .map(([toolName, count]) => `${memoryToolLabel(toolName)} ${count}`)
      .join(' / ');
    if (tools) {
      appendText(meta, 'span', null, tools);
    }
    item.append(meta);

    const commands = Array.isArray(project.frequentCommands) ? project.frequentCommands.slice(0, 2) : [];
    if (commands.length > 0) {
      const commandRow = document.createElement('div');
      commandRow.className = 'history-command-row';
      for (const command of commands) {
        appendText(commandRow, 'span', null, command.command);
      }
      item.append(commandRow);
    }

    const latest = Array.isArray(project.recentSummaries) ? project.recentSummaries[0] : null;
    if (latest) {
      const summary = document.createElement('p');
      summary.className = `history-summary history-${latest.status || 'unknown'}`;
      summary.textContent = localizedSessionSummary(latest, project.cwd);
      item.append(summary);
    }

    list.append(item);
  }

  elements.memoryCard.append(list);
}

async function refreshHistoryPanel() {
  state.selectedProjectKey = null;
  const requestId = ++state.historyRequestId;
  renderMemoryEmpty(tr('memory.loadingHistory'));

  try {
    const projects = await window.cliDeck.searchProjectMemories({
      ...state.historyFilters,
      limit: 100
    });
    if (requestId === state.historyRequestId && state.memoryMode === 'history') {
      state.historyProjects = projects;
      renderHistoryList(projects);
    }
  } catch (error) {
    if (requestId === state.historyRequestId && state.memoryMode === 'history') {
      renderMemoryEmpty(tr('memory.historyUnavailable', { error: cleanError(error) }));
    }
  }
}

async function loadProjectDetail(projectKey) {
  if (!projectKey) {
    return;
  }
  state.selectedProjectKey = projectKey;
  state.historyRequestId += 1;
  renderMemoryEmpty(tr('memory.loadingDetail'));
  try {
    const memory = await window.cliDeck.getProjectMemoryByKey(projectKey);
    renderProjectDetail(memory);
  } catch (error) {
    renderMemoryEmpty(tr('memory.projectUnavailable', { error: cleanError(error) }));
  }
}

async function openPathSafely(targetPath) {
  if (!targetPath) {
    return;
  }
  try {
    await window.cliDeck.openPath(targetPath);
  } catch (error) {
    setStatus(tr('status.openFailed', { error: cleanError(error) }));
  }
}

async function exportMemory(projectKey, format) {
  try {
    const result = await window.cliDeck.exportProjectMemory(projectKey, format);
    setStatus(tr('status.exported', { path: result.filePath }));
    await openPathSafely(result.filePath);
  } catch (error) {
    setStatus(tr('status.exportFailed', { error: cleanError(error) }));
  }
}

async function deleteMemory(projectKey) {
  if (!projectKey || !window.confirm(tr('memory.deleteConfirm'))) {
    return;
  }
  try {
    await window.cliDeck.deleteProjectMemory(projectKey, false);
    state.selectedProjectKey = null;
    await refreshHistoryPanel();
  } catch (error) {
    setStatus(tr('status.deleteFailed', { error: cleanError(error) }));
  }
}

async function refreshMemoryPanel() {
  const requestId = ++state.memoryRequestId;
  const active = state.sessions.get(state.activeId);

  if (!active?.cwd) {
    renderMemoryEmpty(tr('memory.emptyNoSession'));
    return;
  }

  renderMemoryEmpty(tr('memory.loadingProject'));

  try {
    const memory = await window.cliDeck.getProjectMemory(active.cwd);
    if (requestId === state.memoryRequestId) {
      renderProjectMemory(memory);
    }
  } catch (error) {
    if (requestId === state.memoryRequestId) {
      renderMemoryEmpty(tr('memory.unavailable', { error: cleanError(error) }));
    }
  }
}

function setMemoryMode(mode) {
  state.memoryMode = mode;
  updateMemoryTabs();

  if (mode === 'history') {
    refreshHistoryPanel();
    return;
  }

  refreshMemoryPanel();
}

function updateWorkspaceTitle() {
  const active = state.sessions.get(state.activeId);
  const count = state.sessions.size;
  if (elements.sessionCount) {
    elements.sessionCount.textContent = String(count);
  }
  if (elements.emptyState) {
    elements.emptyState.classList.toggle('hidden', count > 0);
  }
  if (!elements.workspaceTitle) {
    return;
  }
  if (active) {
    elements.workspaceTitle.textContent = active.title;
  } else if (count === 0) {
    elements.workspaceTitle.textContent = tr('terminals.noSessionsTitle');
  } else if (count === 1) {
    elements.workspaceTitle.textContent = tr('terminals.sessionCountOne');
  } else {
    elements.workspaceTitle.textContent = tr('terminals.sessionCountMany', { count });
  }
}

function setActiveSession(id) {
  state.activeId = id;
  if (state.activeView !== 'terminals') {
    setActiveView('terminals');
  }

  for (const [sessionId, session] of state.sessions) {
    const isActive = sessionId === id;
    session.tile.classList.toggle('active', isActive);
    session.listItem.classList.toggle('active', isActive);

    if (isActive) {
      session.fit.fit();
      window.cliDeck.resizeTerminal(sessionId, session.term.cols, session.term.rows);
      session.term.focus();
    }
  }

  updateWorkspaceTitle();
  updateToolbarState();
  syncLayout();
  const active = state.sessions.get(id);
  if (!active && state.memoryMode === 'current') {
    setMemoryMode('history');
    return;
  }
  if (state.memoryMode === 'current') {
    refreshMemoryPanel();
  }
}

function updateToolbarState() {
  const active = state.sessions.get(state.activeId);
  elements.closeButton.disabled = !active || active.exited;
  elements.restartButton.disabled = !active;
  elements.duplicateButton.disabled = !active;
  elements.openCwdButton.disabled = !active?.cwd;
  elements.closeStoppedButton.disabled = !Array.from(state.sessions.values()).some((session) => session.exited);
}

function syncLayout() {
  const count = state.sessions.size;
  elements.terminalStack.style.setProperty('--tile-columns', String(computeColumns(count)));
  updateWorkspaceTitle();

  window.clearTimeout(state.resizeTimer);
  state.resizeTimer = window.setTimeout(() => {
    if (state.activeView !== 'terminals') {
      return;
    }
    for (const session of state.sessions.values()) {
      session.fit.fit();
      window.cliDeck.resizeTerminal(session.id, session.term.cols, session.term.rows);
    }
  }, 60);
}

function renderPresets() {
  elements.presetList.replaceChildren();

  for (const preset of state.presets) {
    const item = document.createElement('button');
    item.className = `preset-item preset-${classifyCommand(preset.command)}`;
    item.type = 'button';
    item.innerHTML = `
      <span>
        <span class="preset-name"></span>
        <span class="preset-command"></span>
      </span>
      <span aria-hidden="true">+</span>
    `;
    item.querySelector('.preset-name').textContent = preset.name;
    item.querySelector('.preset-command').textContent = [preset.command, ...(preset.args || [])].join(' ');
    item.addEventListener('click', () => startSession(preset));
    elements.presetList.append(item);
  }
}

function updateSessionListItem(session) {
  session.listItem.querySelector('.session-name').textContent = session.title;
  session.listItem.querySelector('.session-command').textContent = commandLineFromConfig(session);
  const memoryLabel = session.listItem.querySelector('.session-memory');
  const isOff = session.memoryEnabled === false;
  memoryLabel.textContent = isOff ? tr('terminals.tile.memoryOff') : '';
  memoryLabel.hidden = !isOff;
}

function updateSessionTileTexts(session) {
  const title = session.tile.querySelector('.tile-title');
  if (title) {
    title.textContent = session.title;
  }
  const rename = session.tile.querySelector('.tile-rename');
  if (rename) {
    rename.textContent = tr('terminals.tile.rename');
  }
  const copy = session.tile.querySelector('.tile-copy');
  if (copy) {
    copy.textContent = tr('terminals.tile.copy');
  }
  const kind = session.tile.querySelector('.tile-kind');
  if (kind) {
    kind.textContent = session.exited ? tr('terminals.tile.exited') : tr('terminals.tile.running');
  }
  session.tile.classList.toggle('is-exited', Boolean(session.exited));
  const memoryBadge = session.tile.querySelector('.tile-memory');
  if (memoryBadge) {
    const isOff = session.memoryEnabled === false;
    memoryBadge.textContent = isOff ? tr('terminals.tile.memoryOff') : '';
    memoryBadge.hidden = !isOff;
  }
}

function createSessionListItem(session) {
  const item = document.createElement('button');
  item.className = 'session-item';
  item.type = 'button';
  item.innerHTML = `
    <span class="session-item-copy">
      <span class="session-name"></span>
      <span class="session-command"></span>
      <span class="session-memory" hidden></span>
    </span>
    <span class="status-dot" aria-hidden="true"></span>
  `;
  item.addEventListener('click', () => {
    setActiveSession(session.id);
    setMemoryMode('current');
  });
  elements.sessionList.append(item);
  session.listItem = item;
  updateSessionListItem(session);
  return item;
}

function createTile(session) {
  const tile = document.createElement('section');
  tile.dataset.sessionId = session.id;
  tile.className = `terminal-pane terminal-${classifyCommand(session.command)}`;
  tile.innerHTML = `
    <header class="tile-header">
      <span class="tile-title"></span>
      <span class="tile-header-actions">
        <span class="tile-memory" hidden></span>
        <button class="tile-button tile-rename" type="button"></button>
        <button class="tile-button tile-copy" type="button"></button>
        <span class="tile-kind"></span>
      </span>
    </header>
    <div class="tile-body"></div>
  `;
  tile.querySelector('.tile-title').textContent = session.title;
  tile.querySelector('.tile-rename').textContent = tr('terminals.tile.rename');
  tile.querySelector('.tile-copy').textContent = tr('terminals.tile.copy');
  tile.querySelector('.tile-kind').textContent = tr('terminals.tile.running');
  const memoryBadge = tile.querySelector('.tile-memory');
  const isOff = session.memoryEnabled === false;
  memoryBadge.textContent = isOff ? tr('terminals.tile.memoryOff') : '';
  memoryBadge.hidden = !isOff;
  tile.querySelector('.tile-rename').addEventListener('click', (event) => {
    event.stopPropagation();
    renameSession(tile.dataset.sessionId);
  });
  tile.querySelector('.tile-copy').addEventListener('click', (event) => {
    event.stopPropagation();
    copySessionCommand(tile.dataset.sessionId);
  });
  tile.addEventListener('pointerdown', () => {
    setActiveSession(tile.dataset.sessionId);
    setMemoryMode('current');
  });
  elements.terminalStack.append(tile);
  return {
    tile,
    body: tile.querySelector('.tile-body')
  };
}

function createTerminal() {
  const term = new Terminal({
    cursorBlink: true,
    convertEol: true,
    scrollback: 10000,
    fontFamily: '"Cascadia Mono", Consolas, "Courier New", monospace',
    fontSize: 13,
    lineHeight: 1.18,
    theme: terminalThemeFor(state.resolvedTheme)
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  return { term, fit };
}

function isTextPasteShortcut(event) {
  if (!event || String(event.key || '').toLowerCase() !== 'v') {
    return false;
  }

  if (event.metaKey) {
    return true;
  }

  return event.ctrlKey && !event.altKey;
}

function writePastedText(session, text) {
  if (!session || session.exited || !text) {
    return false;
  }
  window.cliDeck.writeTerminal(session.id, text);
  session.term.focus();
  return true;
}

async function pasteClipboardText(session) {
  try {
    const text = await window.cliDeck.readClipboardText();
    writePastedText(session, text);
  } catch (error) {
    setStatus(tr('terminals.status.pasteFailed', { error: cleanError(error) }));
  }
}

async function copyText(value, status = tr('terminals.status.copied')) {
  try {
    await window.cliDeck.writeClipboardText(value);
    setStatus(status);
    return true;
  } catch {
    setStatus(value);
    return false;
  }
}

async function copyTerminalSelection(session) {
  const selection = session.term.getSelection();
  if (!selection) {
    return false;
  }

  const copied = await copyText(selection, tr('terminals.status.copiedSelection'));
  if (copied) {
    session.term.clearSelection();
    session.term.focus();
  }
  return copied;
}

function attachTextPasteHandlers(session) {
  session.term.attachCustomKeyEventHandler((event) => {
    if (event.type === 'keydown' && isTextPasteShortcut(event)) {
      event.preventDefault();
      pasteClipboardText(session);
      return false;
    }
    return true;
  });

  session.body.addEventListener('paste', (event) => {
    const text =
      event.clipboardData?.getData('text/plain') ||
      event.clipboardData?.getData('text') ||
      '';

    if (writePastedText(session, text)) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  session.body.addEventListener('contextmenu', (event) => {
    if (!session.term.hasSelection()) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    copyTerminalSelection(session);
  });
}

async function startSession(config) {
  if (state.activeView !== 'terminals') {
    setActiveView('terminals');
  }
  const { term, fit } = createTerminal();
  const launchConfig = {
    ...config,
    cwd: config.cwd || state.defaultCwd
  };
  const pendingSession = {
    id: `pending-${crypto.randomUUID()}`,
    title: buildSessionTitle(launchConfig),
    command: launchConfig.command,
    args: launchConfig.args || [],
    memoryEnabled: launchConfig.memoryEnabled !== false,
    term,
    fit
  };
  const { tile, body } = createTile(pendingSession);
  elements.emptyState.classList.add('hidden');

  term.open(body);
  fit.fit();
  term.writeln(tr('terminals.tile.starting', { title: pendingSession.title }));

  let created;
  try {
    created = await window.cliDeck.createTerminal({
      ...launchConfig,
      cols: term.cols,
      rows: term.rows
    });
  } catch (error) {
    const rawError = cleanError(error);
    const missingCwd = /^cwd_not_found:(.+)$/.exec(rawError);
    const displayError = missingCwd ? tr('terminals.tile.invalidCwd', { cwd: missingCwd[1] }) : rawError;
    term.writeln('');
    term.writeln(tr('terminals.tile.failed', { command: config.command, error: displayError }));
    window.setTimeout(() => {
      term.dispose();
      tile.remove();
      syncLayout();
    }, 4000);
    return;
  }

  const session = {
    ...created,
    term,
    fit,
    tile,
    body,
    listItem: null,
    sourceConfig: launchConfig,
    exited: false
  };
  tile.dataset.sessionId = session.id;
  updateSessionTileTexts(session);
  createSessionListItem(session);
  state.sessions.set(session.id, session);

  term.clear();
  attachTextPasteHandlers(session);
  term.onData((data) => window.cliDeck.writeTerminal(session.id, data));
  setActiveSession(session.id);
  setMemoryMode('current');
  syncLayout();
  return session;
}

function dialogAgentOptions() {
  return elements.agentOptions.map((button) => ({
    id: button.dataset.agentCustom === 'true' ? 'custom' : button.dataset.agentCommand || 'custom',
    custom: button.dataset.agentCustom === 'true',
    command: button.dataset.agentCommand || '',
    name: button.dataset.agentName || '',
    button
  }));
}

function currentDialogAgent() {
  const options = dialogAgentOptions();
  return (
    options.find((option) => option.id === state.dialogAgentId) ||
    options.find((option) => option.custom) ||
    options[0] ||
    null
  );
}

function agentForCommand(command) {
  const value = String(command || '').trim();
  if (!value) {
    return null;
  }
  const options = dialogAgentOptions().filter((option) => !option.custom);
  const exact = options.find((option) => option.command.toLowerCase() === value.toLowerCase());
  if (exact) {
    return exact;
  }
  const kind = classifyCommand(value);
  return options.find((option) => option.id === kind) || null;
}

function updateDialogStartLabel() {
  if (!elements.startLabel) {
    return;
  }
  const agent = currentDialogAgent();
  elements.startLabel.textContent =
    agent && !agent.custom && agent.name
      ? tr('dialog.startAgent', { agent: agent.name })
      : tr('dialog.start');
}

function clearDialogError() {
  if (!elements.sessionError) {
    return;
  }
  elements.sessionError.hidden = true;
  elements.sessionError.textContent = '';
}

function showDialogError(message) {
  if (!elements.sessionError) {
    return;
  }
  elements.sessionError.textContent = message;
  elements.sessionError.hidden = false;
}

function applyDialogAgent(agentId, { syncFields = false, focusCommand = false } = {}) {
  const options = dialogAgentOptions();
  if (options.length === 0) {
    return;
  }
  const previous = currentDialogAgent();
  const agent = options.find((option) => option.id === agentId) || options[0];
  state.dialogAgentId = agent.id;

  for (const option of options) {
    const selected = option.id === agent.id;
    option.button.classList.toggle('is-selected', selected);
    option.button.setAttribute('aria-checked', selected ? 'true' : 'false');
    option.button.tabIndex = selected ? 0 : -1;
  }

  elements.dialog.classList.toggle('is-custom', agent.custom);
  if (elements.sessionExtra) {
    elements.sessionExtra.open = Boolean(agent.custom);
  }

  if (syncFields) {
    if (agent.custom) {
      if (previous && !previous.custom && elements.nameInput.value.trim() === previous.name) {
        elements.nameInput.value = '';
      }
    } else {
      elements.nameInput.value = agent.name;
      elements.commandInput.value = agent.command;
    }
  }

  if (focusCommand) {
    elements.commandInput.focus();
    elements.commandInput.select();
  }

  updateDialogStartLabel();
  clearDialogError();
}

function openDialog(config = {}) {
  const knownAgent = config.agent === 'custom' ? null : agentForCommand(config.command);
  const requestedCustom =
    config.agent === 'custom' || (!knownAgent && Boolean(String(config.command || '').trim()));
  clearDialogError();
  elements.argsInput.value = (config.args || []).join(' ');
  elements.cwdInput.value = config.cwd || state.defaultCwd;
  elements.memoryEnabledInput.checked = config.memoryEnabled !== false;

  if (knownAgent && !requestedCustom) {
    elements.nameInput.value = config.name || knownAgent.name;
    elements.commandInput.value = config.command || knownAgent.command;
    applyDialogAgent(knownAgent.id, { syncFields: false });
  } else if (requestedCustom) {
    elements.nameInput.value = config.name || '';
    elements.commandInput.value = config.command || '';
    applyDialogAgent('custom', { syncFields: false });
  } else {
    const preferred =
      dialogAgentOptions().find((option) => !option.custom && option.id === state.lastAgentId) ||
      agentForCommand(state.presets[0]?.command) ||
      dialogAgentOptions().find((option) => !option.custom);
    const chosen = preferred || dialogAgentOptions().find((option) => option.custom);
    elements.nameInput.value = config.name || chosen?.name || '';
    elements.commandInput.value = config.command || chosen?.command || '';
    applyDialogAgent(chosen ? chosen.id : 'custom', { syncFields: false });
  }

  elements.dialog.showModal();
  window.setTimeout(() => {
    const agent = currentDialogAgent();
    if (agent && agent.custom && !elements.commandInput.value.trim()) {
      elements.commandInput.focus();
    } else if (config.cwd) {
      elements.argsInput.focus();
    } else {
      elements.cwdInput.focus();
      elements.cwdInput.select();
    }
  }, 0);
}

function openSettingsDialog() {
  const config = state.config || {};
  const memory = config.memory || {};
  if (elements.settingsLanguageInput) {
    elements.settingsLanguageInput.value = normalizeLanguagePref(state.languagePref);
  }
  if (elements.settingsThemeInput) {
    elements.settingsThemeInput.value = normalizeThemePref(state.themePref);
  }
  elements.settingsDefaultCwdInput.value = config.defaultCwd || state.defaultCwd;
  elements.settingsPresetsInput.value = presetsToText(state.presets);
  elements.settingsRawLogsInput.checked = memory.rawLogsEnabled !== false;
  elements.settingsMaxLogMbInput.value = Math.max(1, Math.round(Number(memory.maxLogBytes || 0) / 1024 / 1024)) || 20;
  elements.settingsRetentionDaysInput.value = memory.rawLogRetentionDays || 30;
  elements.settingsFailedRetentionDaysInput.value = memory.failedRawLogRetentionDays || 60;
  elements.settingsDialog.showModal();
}

async function saveSettings() {
  const maxLogMb = Number(elements.settingsMaxLogMbInput.value) || 20;
  const nextConfig = {
    language: normalizeLanguagePref(elements.settingsLanguageInput ? elements.settingsLanguageInput.value : state.languagePref),
    theme: normalizeThemePref(elements.settingsThemeInput ? elements.settingsThemeInput.value : state.themePref),
    defaultCwd: elements.settingsDefaultCwdInput.value.trim() || state.defaultCwd,
    presets: parsePresetsText(elements.settingsPresetsInput.value),
    memory: {
      rawLogsEnabled: elements.settingsRawLogsInput.checked,
      maxLogBytes: maxLogMb * 1024 * 1024,
      rawLogRetentionDays: Number(elements.settingsRetentionDaysInput.value) || 30,
      failedRawLogRetentionDays: Number(elements.settingsFailedRetentionDaysInput.value) || 60
    }
  };
  const saved = await window.cliDeck.saveConfig(nextConfig);
  applyConfig(saved);
  i18n.setLanguage(state.languagePref);
  updateLanguageToggle();
  updateThemeToggle();
  elements.settingsDialog.close();
  setStatus(tr('settings.saved'));
}

function applyConfig(config) {
  state.config = config || {};
  if (state.config.language !== undefined) {
    state.languagePref = normalizeLanguagePref(state.config.language);
  }
  if (state.config.theme !== undefined) {
    state.themePref = normalizeThemePref(state.config.theme);
  }
  applyTheme(state.themePref);
  state.presets = state.config.presets || [];
  state.defaultCwd = state.config.defaultCwd || '';
  elements.cwdInput.value = state.defaultCwd;
  if (window.workflowView && typeof window.workflowView.setDefaultCwd === 'function') {
    window.workflowView.setDefaultCwd(state.defaultCwd);
  }
  renderPresets();
  updateLanguageToggle();
}

function removeSession(id) {
  const session = state.sessions.get(id);
  if (!session) {
    return;
  }

  session.term.dispose();
  session.tile.remove();
  session.listItem.remove();
  state.sessions.delete(id);

  if (state.activeId === id) {
    const nextId = state.sessions.keys().next().value || null;
    setActiveSession(nextId);
  }
  syncLayout();
}

function closeActiveSession() {
  const active = state.sessions.get(state.activeId);
  if (!active) {
    return;
  }

  window.cliDeck.closeTerminal(active.id);
  removeSession(active.id);
}

function duplicateActiveSession() {
  const active = state.sessions.get(state.activeId);
  if (!active) {
    return;
  }
  startSession({
    ...active.sourceConfig,
    name: tr('terminals.sessionCopyName', { name: stripCwdSuffix(active.title) })
  });
}

function closeStoppedSessions() {
  for (const session of Array.from(state.sessions.values())) {
    if (session.exited) {
      removeSession(session.id);
    }
  }
  updateToolbarState();
}

function openActiveCwd() {
  const active = state.sessions.get(state.activeId);
  if (active?.cwd) {
    openPathSafely(active.cwd);
  }
}

function copySessionCommand(id) {
  const session = state.sessions.get(id);
  if (session) {
    copyText(commandLineFromConfig(session), tr('terminals.status.copiedCommand'));
  }
}

function renameSession(id) {
  const session = state.sessions.get(id);
  if (!session) {
    return;
  }
  const nextTitle = window.prompt(tr('terminals.renamePrompt'), session.title);
  if (!nextTitle || !nextTitle.trim()) {
    return;
  }
  session.title = nextTitle.trim();
  session.sourceConfig = { ...session.sourceConfig, name: stripCwdSuffix(session.title) };
  updateSessionTileTexts(session);
  updateSessionListItem(session);
  if (state.activeId === id) {
    updateWorkspaceTitle();
  }
}

function markExited(id, exitCode) {
  const session = state.sessions.get(id);
  if (!session) {
    return;
  }

  session.exited = true;
  updateSessionTileTexts(session);
  session.listItem.querySelector('.status-dot').classList.add('exited');
  session.term.writeln('');
  session.term.writeln(tr('terminals.tile.exitedCode', { code: exitCode }));

  if (state.activeId === id) {
    elements.closeButton.disabled = true;
  }
  elements.closeStoppedButton.disabled = false;
}

function restartActiveSession() {
  const active = state.sessions.get(state.activeId);
  if (!active) {
    return;
  }

  const config = active.sourceConfig;
  removeSession(active.id);
  startSession(config);
}

function handleLanguageChange() {
  updateLanguageToggle();
  updateThemeToggle();
  updateDialogStartLabel();
  updateWorkspaceTitle();
  for (const session of state.sessions.values()) {
    updateSessionListItem(session);
    updateSessionTileTexts(session);
  }
  if (state.memoryMode === 'current') {
    if (state.sessions.get(state.activeId)?.cwd) {
      refreshMemoryPanel();
    }
  } else if (state.selectedProjectKey) {
    loadProjectDetail(state.selectedProjectKey);
  } else {
    refreshHistoryPanel();
  }
}

async function browseInto(input) {
  try {
    const selectedPath = await window.cliDeck.selectDirectory({ title: tr('dialog.selectDirectory') });
    if (selectedPath) {
      input.value = selectedPath;
    }
  } catch (error) {
    setStatus(tr('status.browseFailed', { error: cleanError(error) }));
  }
}

elements.newButton.addEventListener('click', () => openDialog());
elements.settingsButton.addEventListener('click', openSettingsDialog);
if (elements.themeToggleButton) {
  elements.themeToggleButton.addEventListener('click', async () => {
    const next = state.resolvedTheme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try {
      const saved = await window.cliDeck.saveConfig({ theme: next });
      if (saved) {
        state.config = saved;
        state.themePref = normalizeThemePref(saved.theme || next);
        applyTheme(state.themePref);
      }
    } catch (error) {
      setStatus(tr('status.themeSaveFailed', { error: cleanError(error) }));
    }
  });
}
if (themeMedia) {
  const handleSystemThemeChange = () => {
    if (state.themePref === 'auto') {
      applyTheme('auto');
    }
  };
  if (typeof themeMedia.addEventListener === 'function') {
    themeMedia.addEventListener('change', handleSystemThemeChange);
  } else if (typeof themeMedia.addListener === 'function') {
    themeMedia.addListener(handleSystemThemeChange);
  }
}
for (const tab of elements.viewTabs) {
  tab.addEventListener('click', () => setActiveView(tab.dataset.view));
}
for (const button of elements.languageButtons) {
  button.addEventListener('click', async () => {
    const lang = button.dataset.lang;
    if (lang !== 'zh' && lang !== 'en') {
      return;
    }
    if (state.languagePref === lang && i18n.current() === lang) {
      return;
    }
    state.languagePref = lang;
    i18n.setLanguage(lang);
    updateLanguageToggle();
    try {
      const saved = await window.cliDeck.saveConfig({ language: lang });
      if (saved) {
        state.config = saved;
        state.languagePref = normalizeLanguagePref(saved.language || lang);
        updateLanguageToggle();
      }
    } catch (error) {
      setStatus(tr('status.languageSaveFailed', { error: cleanError(error) }));
    }
  });
}
for (const card of elements.quickCards) {
  card.addEventListener('click', () => {
    if (card.dataset.custom === 'true') {
      openDialog({ agent: 'custom' });
      return;
    }
    openDialog({
      command: card.dataset.command || '',
      name: card.dataset.name || '',
      args: []
    });
  });
}
for (const option of elements.agentOptions) {
  option.addEventListener('click', () => {
    const selected = dialogAgentOptions().find((item) => item.button === option);
    if (!selected) {
      return;
    }
    if (selected.id === state.dialogAgentId) {
      if (selected.custom) {
        elements.commandInput.focus();
        elements.commandInput.select();
      }
      return;
    }
    applyDialogAgent(selected.id, { syncFields: true, focusCommand: selected.custom });
  });
}
if (elements.agentSelector) {
  elements.agentSelector.addEventListener('keydown', (event) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return;
    }
    const options = dialogAgentOptions();
    const index = options.findIndex((option) => option.button === document.activeElement);
    if (index === -1) {
      return;
    }
    event.preventDefault();
    let next = index;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = (index + 1) % options.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (index - 1 + options.length) % options.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = options.length - 1;
    }
    const target = options[next];
    target.button.focus();
    if (target.id !== state.dialogAgentId) {
      applyDialogAgent(target.id, { syncFields: true });
    }
  });
}
elements.commandInput.addEventListener('input', () => {
  const agent = currentDialogAgent();
  if (agent && !agent.custom) {
    const matched = agentForCommand(elements.commandInput.value);
    if (!matched || matched.id !== agent.id) {
      applyDialogAgent('custom', { syncFields: false });
    }
  }
  clearDialogError();
});
elements.dialog.addEventListener('close', clearDialogError);
elements.closeButton.addEventListener('click', closeActiveSession);
elements.restartButton.addEventListener('click', restartActiveSession);
elements.duplicateButton.addEventListener('click', duplicateActiveSession);
elements.openCwdButton.addEventListener('click', openActiveCwd);
elements.closeStoppedButton.addEventListener('click', closeStoppedSessions);
elements.memoryCurrentButton.addEventListener('click', () => setMemoryMode('current'));
elements.memoryHistoryButton.addEventListener('click', () => setMemoryMode('history'));
elements.dialogCloseButton.addEventListener('click', () => elements.dialog.close());
elements.cancelButton.addEventListener('click', () => elements.dialog.close());
elements.settingsCloseButton.addEventListener('click', () => elements.settingsDialog.close());
elements.settingsCancelButton.addEventListener('click', () => elements.settingsDialog.close());
elements.browseCwdButton.addEventListener('click', () => browseInto(elements.cwdInput));
elements.settingsBrowseCwdButton.addEventListener('click', () => browseInto(elements.settingsDefaultCwdInput));

elements.form.addEventListener('submit', (event) => {
  event.preventDefault();
  const agent = currentDialogAgent();
  const command = elements.commandInput.value.trim();
  if (!command) {
    if (agent && !agent.custom) {
      applyDialogAgent('custom', { syncFields: false });
    }
    showDialogError(tr('dialog.commandRequired'));
    elements.commandInput.focus();
    return;
  }

  clearDialogError();
  if (agent && !agent.custom) {
    state.lastAgentId = agent.id;
  }
  elements.dialog.close();
  startSession({
    name: elements.nameInput.value.trim() || command,
    command,
    args: splitArgs(elements.argsInput.value),
    cwd: elements.cwdInput.value.trim() || state.defaultCwd,
    memoryEnabled: elements.memoryEnabledInput.checked
  });
});

elements.settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  saveSettings().catch((error) => {
    setStatus(tr('settings.failed', { error: cleanError(error) }));
  });
});

window.addEventListener('resize', () => {
  window.requestAnimationFrame(syncLayout);
});

i18n.onChange(handleLanguageChange);

window.cliDeck.onTerminalData(({ id, data }) => {
  const session = state.sessions.get(id);
  if (session) {
    session.term.write(data);
  }
});

window.cliDeck.onTerminalExit(({ id, exitCode }) => {
  markExited(id, exitCode);
});

window.cliDeck.onMemoryUpdated(({ cwd, memory }) => {
  const active = state.sessions.get(state.activeId);
  if (state.memoryMode === 'current' && active?.cwd === cwd) {
    renderProjectMemory(memory);
    return;
  }
  if (state.memoryMode === 'history') {
    refreshHistoryPanel();
  }
});

window.cliDeck
  .getConfig()
  .then((config) => {
    state.languagePref = normalizeLanguagePref(config.language);
    i18n.setLanguage(state.languagePref, { silent: true });
    applyConfig(config);
    updateLanguageToggle();
    updateThemeToggle();
    updateWorkspaceTitle();
    setMemoryMode('history');
    if (typeof window.initWorkflowView === 'function') {
      window.initWorkflowView({ defaultCwd: state.defaultCwd }).catch((error) => {
        setStatus(tr('status.workflowInitFailed', { error: cleanError(error) }));
      });
    }
  })
  .catch((error) => {
    setStatus(cleanError(error));
  });